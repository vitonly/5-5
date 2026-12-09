import { after } from "next/server";
import { announceCardMvps } from "@/lib/match-mvp";
import { publicUserSelect } from "@/lib/public-user";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { lockSessionPower, refreshSessionPower } from "@/lib/match-power";
import { requireUser, requireAdmin } from "@/lib/session";
import { balanceTeams, rebalanceTeams, reshuffleForSecondGame } from "@/lib/team-balance";
import { displayName, parseAppDateTime, parseJsonArray, toJsonArray } from "@/lib/utils";
import {
  undoMatchGame,
  deleteMatchSession,
} from "@/lib/points";
import { parseSecondaryRoles } from "@/lib/secondary-roles";
import {
  buildAssignmentsFromLineups,
  validateLineups,
} from "@/lib/match-lineup";
import type { TeamAssignment } from "@/lib/match-lineup";
import {
  startMatchSession,
  confirmLineups,
  confirmLineupsGame2,
} from "@/lib/match-signup";
import { handleAuth } from "@/lib/api-auth";
import { getActiveSeries } from "@/lib/match-series";
import { lobbyAutomationEnabled, queueDotaLobby } from "@/lib/dota-lobby";
import { lockReplaySession } from "@/lib/card-mvp-award";
import { recordMatchResult } from "@/lib/match-result";

function parseAssignments(raw: string): TeamAssignment {
  try {
    return JSON.parse(raw) as TeamAssignment;
  } catch {
    return {};
  }
}

function buildAssignments(teams: ReturnType<typeof balanceTeams>): string {
  const map: TeamAssignment = {};
  for (const p of teams.radiant) {
    map[p.id] = { team: "RADIANT", position: p.position };
  }
  for (const p of teams.dire) {
    map[p.id] = { team: "DIRE", position: p.position };
  }
  return JSON.stringify(map);
}

async function getHandler() {
  const user = await requireUser();
  const sessions = await prisma.matchSession.findMany({
    include: {
      games: { include: { participants: { include: { user: { select: publicUserSelect } } } } },
    },
    orderBy: { date: "desc" },
  });

  return NextResponse.json({ sessions, userId: user.id });
}

async function postHandler(request: NextRequest) {
  await requireAdmin();
  const body = await request.json();
  const { date, playerIds } = body;

  if (!date || !playerIds?.length) {
    return NextResponse.json({ error: "Укажите дату и игроков" }, { status: 400 });
  }

  // Игра мини-сезона («Игры по сертификатам») — только пока он открыт
  let seriesId: string | null = null;
  if (body.seriesId) {
    const series = await getActiveSeries();
    if (!series || series.id !== body.seriesId) {
      return NextResponse.json({ error: "Мини-сезон не найден или уже закрыт" }, { status: 400 });
    }
    seriesId = series.id;
  }

  const session = await prisma.matchSession.create({
    data: {
      date: parseAppDateTime(date),
      status: "PLANNED",
      seriesId,
    },
  });

  if (playerIds.length === 10) {
    const profiles = await prisma.playerProfile.findMany({
      where: { userId: { in: playerIds } },
      include: { user: true },
    });
    // Составы собираются — с этого момента сила игроков заморожена до конца игр
    const power = await lockSessionPower(session.id, playerIds.map(String));

    const players = profiles.map((p) => ({
      id: p.userId,
      name: displayName(p.user),
      finalRating: power[p.userId] ?? p.finalRating,   // замороженная сила дня
      primaryRole: p.primaryRole,
      secondaryRoles: parseSecondaryRoles(p.secondaryRoles, p.secondaryRole),
    }));

    const onlyListedRoles = body.onlyListedRoles !== false;
    try {
      const teams = balanceTeams(players, onlyListedRoles);
      const updated = await prisma.matchSession.update({
        where: { id: session.id },
        data: {
          status: "TEAMS_SET",
          radiantPlayerIds: toJsonArray(teams.radiant.map((p) => p.id)),
          direPlayerIds: toJsonArray(teams.dire.map((p) => p.id)),
          teamAssignments: buildAssignments(teams),
        },
      });
      return NextResponse.json({ session: updated, teams });
    } catch (e) {
      if (onlyListedRoles) {
        await prisma.matchSession.delete({ where: { id: session.id } }).catch(() => {});
        return NextResponse.json(
          { error: e instanceof Error ? e.message : "Не удалось собрать состав по ролям" },
          { status: 400 }
        );
      }
      return NextResponse.json({ session });
    }
  }

  return NextResponse.json({ session });
}

async function patchHandler(request: NextRequest) {
  await requireAdmin();
  const body = await request.json();
  const { sessionId, winnerTeam, gameNumber, completeSession, undoGameId } = body;

  if (undoGameId) {
    try {
      const game = await undoMatchGame(undoGameId);
      return NextResponse.json({ undone: true, gameId: game.id });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Не удалось отменить" },
        { status: 400 }
      );
    }
  }

  const session = await prisma.matchSession.findUnique({
    where: { id: sessionId },
    include: { games: true },
  });
  if (!session) {
    return NextResponse.json({ error: "Сессия не найдена" }, { status: 404 });
  }

  if (completeSession) {
    if (session.status === "COMPLETED") {
      return NextResponse.json({ error: "Сессия уже завершена" }, { status: 400 });
    }
    await prisma.matchSession.update({
      where: { id: sessionId },
      data: { status: "COMPLETED" },
    });
    after(() => announceCardMvps(sessionId).catch(error => console.error("[card MVP] summary", error)));
    return NextResponse.json({ session: { id: sessionId, status: "COMPLETED" } });
  }

  if (body.action === "updateTeams") {
    const game = Number(body.game ?? 1) === 2 ? 2 : 1;
    if (session.status === "COMPLETED") {
      return NextResponse.json(
        { error: "Сессия завершена — состав нельзя менять" },
        { status: 400 }
      );
    }
    if (game === 1) {
      if (session.status === "IN_PROGRESS") {
        return NextResponse.json(
          { error: "Сессия начата — состав №1 нельзя менять" },
          { status: 400 }
        );
      }
    } else {
      const hasG2 =
        session.teamAssignmentsGame2 &&
        session.teamAssignmentsGame2 !== "{}";
      if (!hasG2) {
        return NextResponse.json(
          { error: "Сначала соберите состав на 2-ю игру" },
          { status: 400 }
        );
      }
      if (session.status === "IN_PROGRESS") {
        const played = await prisma.matchGame.count({
          where: { sessionId },
        });
        if (played >= 2) {
          return NextResponse.json(
            { error: "Игра №2 уже записана — состав нельзя менять" },
            { status: 400 }
          );
        }
      }
    }

    const radiant = Array.isArray(body.radiant) ? body.radiant : [];
    const dire = Array.isArray(body.dire) ? body.dire : [];
    const normalizedRadiant = radiant.map(
      (s: { userId: string; position: number }) => ({
        userId: String(s.userId),
        position: Number(s.position),
      })
    );
    const normalizedDire = dire.map((s: { userId: string; position: number }) => ({
      userId: String(s.userId),
      position: Number(s.position),
    }));

    const err = validateLineups(normalizedRadiant, normalizedDire);
    if (err) {
      return NextResponse.json({ error: err }, { status: 400 });
    }

    const built = buildAssignmentsFromLineups(normalizedRadiant, normalizedDire);
    // Новые в составе (если тренер кого-то добавил) — заморозить их силу
    await lockSessionPower(
      sessionId,
      [...normalizedRadiant, ...normalizedDire].map((s: { userId: string }) => s.userId)
    );

    if (game === 2) {
      const updated = await prisma.matchSession.update({
        where: { id: sessionId },
        data: {
          teamAssignmentsGame2: built.assignmentsJson,
          lineupsGame2Confirmed: false,
        },
      });
      return NextResponse.json({ session: updated });
    }

    // Любая правка состава №1 сбрасывает утверждение — снова TEAMS_SET
    const updated = await prisma.matchSession.update({
      where: { id: sessionId },
      data: {
        status: "TEAMS_SET",
        radiantPlayerIds: built.radiantPlayerIds,
        direPlayerIds: built.direPlayerIds,
        teamAssignments: built.assignmentsJson,
      },
    });
    return NextResponse.json({ session: updated });
  }

  if (body.action === "rebalanceGame1") {
    if (session.status !== "TEAMS_SET" && session.status !== "PLANNED") {
      return NextResponse.json(
        { error: "Пересобрать 1-й состав можно до утверждения" },
        { status: 400 }
      );
    }
    const allIds = [
      ...parseJsonArray(session.radiantPlayerIds),
      ...parseJsonArray(session.direPlayerIds),
    ];
    const fromRsvp =
      allIds.length !== 10
        ? (
            await prisma.matchRsvp.findMany({
              where: { sessionId, status: "JOINED" },
              orderBy: { respondedAt: "asc" },
              take: 10,
            })
          ).map((r) => r.userId)
        : allIds;
    if (fromRsvp.length !== 10) {
      return NextResponse.json(
        { error: "Нужно ровно 10 игроков для пересборки" },
        { status: 400 }
      );
    }
    const profiles = await prisma.playerProfile.findMany({
      where: { userId: { in: fromRsvp } },
      include: { user: true },
    });
    const power = await lockSessionPower(sessionId, fromRsvp);
    const players = profiles.map((p) => ({
      id: p.userId,
      name: displayName(p.user),
      finalRating: power[p.userId] ?? p.finalRating,   // замороженная сила дня
      primaryRole: p.primaryRole,
      secondaryRoles: parseSecondaryRoles(p.secondaryRoles, p.secondaryRole),
    }));
    if (players.length !== 10) {
      return NextResponse.json({ error: "Не у всех игроков есть профиль" }, { status: 400 });
    }
    const onlyListedRoles = body.onlyListedRoles !== false;
    const avoidRaw = parseAssignments(session.teamAssignments);
    const avoid =
      Object.keys(avoidRaw).length > 0
        ? (Object.fromEntries(
            Object.entries(avoidRaw).map(([id, a]) => [
              id,
              {
                team: a.team === "DIRE" ? ("DIRE" as const) : ("RADIANT" as const),
                position: a.position,
              },
            ])
          ) as Record<string, { team: "RADIANT" | "DIRE"; position: number }>)
        : null;
    try {
      const teams = rebalanceTeams(players, {
        onlyListedRoles,
        avoid,
        intensity: Number(body.intensity ?? 3),
      });
      const updated = await prisma.matchSession.update({
        where: { id: sessionId },
        data: {
          status: "TEAMS_SET",
          radiantPlayerIds: toJsonArray(teams.radiant.map((p) => p.id)),
          direPlayerIds: toJsonArray(teams.dire.map((p) => p.id)),
          teamAssignments: buildAssignments(teams),
          teamAssignmentsGame2: "{}",
          lineupsGame2Confirmed: false,
        },
      });
      return NextResponse.json({ session: updated, difference: teams.difference });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Не удалось собрать 1-й состав" },
        { status: 400 }
      );
    }
  }

  if (body.action === "generateGame2") {
    if (
      session.status !== "TEAMS_SET" &&
      session.status !== "LINEUPS_CONFIRMED" &&
      session.status !== "IN_PROGRESS"
    ) {
      return NextResponse.json(
        { error: "Сначала нужен состав на 1-ю игру" },
        { status: 400 }
      );
    }
    const assignments = parseAssignments(session.teamAssignments);
    let avoid: TeamAssignment | null = null;
    try {
      const prev = JSON.parse(session.teamAssignmentsGame2 || "{}") as TeamAssignment;
      if (Object.keys(prev).length) avoid = prev;
    } catch {
      avoid = null;
    }
    const allIds = [
      ...parseJsonArray(session.radiantPlayerIds),
      ...parseJsonArray(session.direPlayerIds),
    ];
    const profiles = await prisma.playerProfile.findMany({
      where: { userId: { in: allIds } },
      include: { user: true },
    });
    const power = await lockSessionPower(sessionId, allIds);
    const players = profiles.map((p) => ({
      id: p.userId,
      name: displayName(p.user),
      finalRating: power[p.userId] ?? p.finalRating,   // замороженная сила дня
      primaryRole: p.primaryRole,
      secondaryRoles: parseSecondaryRoles(p.secondaryRoles, p.secondaryRole),
    }));
    try {
      const teams = reshuffleForSecondGame(
        players,
        assignments as Parameters<typeof reshuffleForSecondGame>[1],
        avoid as Parameters<typeof reshuffleForSecondGame>[2],
        Number(body.intensity ?? 3),
        Boolean(body.onlyListedRoles)
      );
      const map: TeamAssignment = {};
      for (const p of teams.radiant) {
        map[p.id] = { team: "RADIANT", position: p.position };
      }
      for (const p of teams.dire) {
        map[p.id] = { team: "DIRE", position: p.position };
      }
      const updated = await prisma.matchSession.update({
        where: { id: sessionId },
        data: {
          teamAssignmentsGame2: JSON.stringify(map),
          lineupsGame2Confirmed: false,
        },
      });

      // TG не шлём здесь — одно сообщение при «Утвердить составы» (оба сразу)
      return NextResponse.json({
        session: updated,
        difference: teams.difference,
        game2Notified: false,
      });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Не удалось собрать 2-й состав" },
        { status: 400 }
      );
    }
  }

  if (body.action === "confirmLineupsGame2") {
    try {
      const updated = await confirmLineupsGame2(sessionId);
      return NextResponse.json({ session: updated });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Не удалось утвердить 2-й состав" },
        { status: 400 }
      );
    }
  }

  // Тренер: взять у игроков текущую силу из профилей (только до старта игр)
  if (body.action === "refreshPower") {
    try {
      const power = await refreshSessionPower(sessionId);
      return NextResponse.json({ ok: true, players: Object.keys(power).length });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Не удалось обновить силу" },
        { status: 400 }
      );
    }
  }

  if (body.action === "confirmLineups") {
    try {
      const updated = await confirmLineups(sessionId, { singleGame: body.singleGame === true });
      return NextResponse.json({ session: updated });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Не удалось утвердить" },
        { status: 400 }
      );
    }
  }

  if (body.action === "startSession") {
    try {
      const lobby = body.manual !== true && lobbyAutomationEnabled() ? await queueDotaLobby(sessionId, 1) : null;
      const updated = await startMatchSession(sessionId);
      return NextResponse.json({ session: updated, lobby });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Не удалось стартовать" },
        { status: 400 }
      );
    }
  }

  if (body.action === "queueDotaLobby") {
    try {
      const lobby = await queueDotaLobby(sessionId, Number(body.gameNumber));
      return NextResponse.json({ lobby });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось поставить лобби в очередь" }, { status: 400 });
    }
  }

  if (winnerTeam !== "RADIANT" && winnerTeam !== "DIRE" && winnerTeam !== "DRAW") {
    return NextResponse.json({ error: "Укажите победителя" }, { status: 400 });
  }
  try {
    const game = await prisma.$transaction(async tx => {
      await lockReplaySession(tx, sessionId);
      const current = await tx.matchSession.findUniqueOrThrow({ where: { id: sessionId } });
      const number = Number(gameNumber ?? (await tx.matchGame.count({ where: { sessionId } })) + 1);
      if (!Number.isInteger(number) || number < 1) throw new Error("Укажите номер карты");
      return recordMatchResult(tx, current, number, winnerTeam);
    }, { timeout: 20_000 });
    return NextResponse.json({ game });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось сохранить результат" }, { status: 400 });
  }
}

async function deleteHandler(request: NextRequest) {
  await requireAdmin();
  const body = await request.json().catch(() => ({}));
  const sessionId = body.sessionId as string | undefined;
  if (!sessionId) {
    return NextResponse.json({ error: "Укажите sessionId" }, { status: 400 });
  }

  try {
    await deleteMatchSession(sessionId);
    return NextResponse.json({ ok: true, id: sessionId });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Не удалось удалить" },
      { status: 400 }
    );
  }
}

// Нет входа / нет прав — ответ 401 / 403, а не «ошибка сервера»
export const GET = handleAuth(getHandler);
export const POST = handleAuth(postHandler);
export const PATCH = handleAuth(patchHandler);
export const DELETE = handleAuth(deleteHandler);
