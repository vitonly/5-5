import { after } from "next/server";
import { announceCardMvps } from "@/lib/match-mvp";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { decideCardMvp, missingCardMvpFields, rankCardMvp } from "@/lib/card-mvp";
import type { ReplayData } from "@/lib/replay";
import { lockReplaySession, removeCardReplay, updateCardAward } from "@/lib/card-mvp-award";
import { POINT_VALUES } from "@/lib/points";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { syncHallPoints } from "@/lib/hall-of-fame";
import { normalizeDraft, normalizeKills, normalizeReplayPlayers } from "@/lib/replay";
import { handleAuth } from "@/lib/api-auth";
import { isLobbyWorker } from "@/lib/dota-lobby";
import { matchResultLineup, recordMatchResult } from "@/lib/match-result";

export const runtime = "nodejs";
export const maxDuration = 300;

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function guard() {
  try {
    return await requireAdmin();
  } catch {
    return null;
  }
}

/**
 * Загрузка демки (.dem) для игры 5v5.
 * Тело запроса — сам файл (application/octet-stream), ?sessionId=…&gameNumber=…
 * Файл не сохраняем: стримим в парсер и храним только итоговую таблицу.
 */
async function postHandler(request: NextRequest) {
  const worker = isLobbyWorker(request);
  const admin = worker ? null : await guard();
  if (!admin && !worker) return bad("Только для тренера", 403);

  const sessionId = request.nextUrl.searchParams.get("sessionId") ?? "";
  const gameNumber = Number(request.nextUrl.searchParams.get("gameNumber"));
  if (!sessionId || !Number.isInteger(gameNumber) || gameNumber < 1) return bad("Не указан матч или номер игры");

  const job = worker ? await prisma.dotaLobbyJob.findUnique({ where: { sessionId_gameNumber: { sessionId, gameNumber } } }) : null;
  if (worker && (job?.status !== "DEMO_PENDING" || !job.dotaMatchId)) {
    return bad("Задание карты закрыто или матч ещё не завершён", 409);
  }
  const session = await prisma.matchSession.findUnique({ where: { id: sessionId }, select: { id: true } });
  if (!session) return bad("Матч не найден", 404);

  const parserUrl = process.env.PARSER_URL;
  if (!parserUrl) return bad("Парсер демок не настроен на сервере (PARSER_URL)", 503);
  if (!request.body) return bad("Файл не получен");

  let parsed: Record<string, unknown>;
  const digest = createHash("sha256");
  try {
    const res = await fetch(`${parserUrl.replace(/\/$/, "")}/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          digest.update(chunk);
          controller.enqueue(chunk);
        },
      })),
      // @ts-expect-error — Node fetch: стримим тело без буферизации
      duplex: "half",
      signal: AbortSignal.timeout(280_000),
    });
    parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || parsed.ok !== true) {
      return bad(typeof parsed.error === "string" ? `Парсер: ${parsed.error}` : "Не удалось разобрать демку", 422);
    }
  } catch (e) {
    console.error("[replay] parser request failed", e);
    return bad("Парсер не отвечает. Проверьте службу startplus-parser на сервере.", 502);
  }

  const rawPlayers = Array.isArray(parsed.players) ? (parsed.players as Record<string, unknown>[]) : [];
  if (rawPlayers.length === 0) return bad("В демке не найдены игроки", 422);

  const profiles = await prisma.playerProfile.findMany({
    where: { steamAccountId: { not: null } },
    select: { userId: true, steamAccountId: true },
  });
  const userByAccount = new Map(profiles.map((p) => [p.steamAccountId as number, p.userId]));
  const durationSec = typeof parsed.durationSec === "number" ? Math.round(parsed.durationSec) : 0;
  const players = normalizeReplayPlayers(rawPlayers, userByAccount, durationSec);
  const draft = normalizeDraft(parsed.draft, players);
  const kills = normalizeKills(parsed.kills);

  const data = {
    durationSec: typeof parsed.durationSec === "number" ? Math.round(parsed.durationSec) : 0,
    radiantWin: typeof parsed.radiantWin === "boolean" ? parsed.radiantWin : null,
    radiantScore: typeof parsed.radiantScore === "number" ? parsed.radiantScore : 0,
    direScore: typeof parsed.direScore === "number" ? parsed.direScore : 0,
    dotaMatchId: typeof parsed.matchId === "string" ? parsed.matchId : null,
  };

  const parserComplete = parsed.mvpDataStatus === "complete";
  const ranking = parserComplete ? rankCardMvp(rawPlayers) : null;
  const missing = missingCardMvpFields(rawPlayers);
  const parseIssues = Object.entries(parsed.mvpDataIssues ?? {})
    .filter(([key, count]) => /^[a-zA-Z_]+$/.test(key) && Number.isInteger(count) && count > 0)
    .map(([key, count]) => `${key} (${count})`);
  const fileHash = digest.digest("hex");
  const result = await prisma.$transaction(async tx => {
    await lockReplaySession(tx, sessionId);
    let game = await tx.matchGame.findFirst({
      where: { sessionId, gameNumber },
      include: { participants: true },
    });
    const session = await tx.matchSession.findUnique({ where: { id: sessionId } });
    if (!session || (!game && !worker)) return { error: "Игра отсутствует или уже отменена" };
    if (data.dotaMatchId) {
      // Serialize uploads of the same Dota match, including uploads to different sessions.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${data.dotaMatchId}, 0))`;
      const duplicate = await tx.matchReplay.findFirst({ where: { dotaMatchId: data.dotaMatchId, NOT: { sessionId, gameNumber } } });
      if (duplicate) return { error: "Эта демка уже привязана к другой карте" };
    }
    const old = await tx.matchReplay.findUnique({ where: { sessionId_gameNumber: { sessionId, gameNumber } } });
    if (worker) {
      const ready = await tx.dotaLobbyJob.findUnique({ where: { sessionId_gameNumber: { sessionId, gameNumber } } });
      if (ready?.status !== "DEMO_PENDING" || ready.dotaMatchId !== data.dotaMatchId || !data.dotaMatchId ||
        data.radiantWin === null || (old && old.dotaMatchId !== data.dotaMatchId)) {
        return { error: "Демка не совпадает с заданием Steam или в ней нет победителя" };
      }
      const expected = ready.roster as { accountId: number; team: string }[];
      if (!Array.isArray(expected) || expected.length !== 10 || players.length !== 10 ||
        new Set(players.map(player => player.accountId)).size !== 10 ||
        !players.every(player => expected.some(row => row.accountId === player.accountId && row.team === player.team))) {
        return { error: "Составы в демке отличаются от составов лобби" };
      }
      const winner = data.radiantWin ? "RADIANT" : "DIRE";
      if (game) {
        const participants = game.participants;
        if (game.winnerTeam !== winner || participants.length !== 10 ||
          !players.every(player => participants.some(part => part.userId === player.userId && part.team === player.team))) {
          return { error: "Демка не совпадает с уже сохранённой картой" };
        }
      } else {
        if (session.status !== "IN_PROGRESS") return { error: "Игровой день уже завершён" };
        const lineup = matchResultLineup(session, gameNumber);
        if (!players.every(player => player.userId && lineup.assignments[player.userId]?.team === player.team)) {
          return { error: "Составы на сайте изменились после открытия лобби" };
        }
        game = await recordMatchResult(tx, session, gameNumber, winner, lineup);
      }
    }
    if (!game) return { error: "Карта не найдена" };
    const roster = new Set(game.participants.map(p => p.userId));
    const matchedRoster = roster.size === 10 && players.length === 10 &&
      new Set(players.map(player => player.userId)).size === 10 && players.every(p => p.userId && roster.has(p.userId));
    const previous = (old?.data as unknown as ReplayData | undefined)?.mvp;
    const sameMatch = fileHash === previous?.fileHash || (data.dotaMatchId && old?.dotaMatchId === data.dotaMatchId);
    const decision = decideCardMvp(matchedRoster ? ranking ?? [] : [], userByAccount, sameMatch ? previous?.coachChoice : null);
    const { winnerId } = decision;
    const issues = [
      ...missing,
      ...parseIssues,
      ...(!parserComplete && !parseIssues.length ? ["нет подтверждения полноты событий демки"] : []),
      ...(parserComplete && !ranking && !missing.length ? ["некорректные данные состава 5×5"] : []),
      ...(!matchedRoster ? ["Steam ID не совпадают с составом карты"] : []),
    ];
    const mvp = { ...decision, awarded: Boolean(winnerId && !session.mvpResolved), version: 2,
      fileHash, revision: randomUUID(), ranking: ranking ?? [], issues };
    const payload = { players, draft, kills, mvp };
    const replay = await tx.matchReplay.upsert({
      where: { sessionId_gameNumber: { sessionId, gameNumber } },
      create: { sessionId, gameNumber, ...data, data: payload, uploadedById: admin?.id },
      update: { ...data, data: payload, uploadedById: admin?.id, createdAt: new Date() },
    });
    // Historical day awards remain historical; replacing an old demo is comparison only.
    await updateCardAward(tx, replay.id, session.seriesId,
      session.mvpResolved ? null : winnerId, gameNumber, POINT_VALUES.MVP_DAY);
    if (worker && job) {
      await tx.dotaLobbyJob.update({ where: { id: job.id }, data: { status: "IMPORTED", error: null } });
      if (gameNumber === 2 && session.status === "IN_PROGRESS" &&
        await tx.matchGame.findFirst({ where: { sessionId, gameNumber: 1 }, select: { id: true } })) {
        await tx.matchSession.update({ where: { id: sessionId }, data: { status: "COMPLETED" } });
      }
    }
    return { replayId: replay.id, mvp };
  }, { timeout: 20_000 });
  if (!result.mvp) return bad(result.error, 409);

  after(() => announceCardMvps(sessionId).catch(error => console.error("[card MVP] summary", error)));
  const matched = players.filter((p) => p.userId).length;
  await syncHallPoints().catch((e) => console.error("[hall] sync after upload", e));
  return NextResponse.json({
    ok: true,
    replayId: result.replayId,
    mvpWinnerId: result.mvp.winnerId,
    matched,
    total: players.length,
    unmatched: players.filter((p) => !p.userId).map((p) => p.name ?? "без ника"),
  });
}

async function chooseMvp(request: NextRequest) {
  await requireAdmin();
  const body = await request.json().catch(() => null);
  if (!body || typeof body.sessionId !== "string" || !Number.isInteger(body.gameNumber) ||
      typeof body.userId !== "string" || typeof body.revision !== "string") return bad("Некорректный выбор MVP");
  const { sessionId, gameNumber, userId, revision } = body;
  const error = await prisma.$transaction(async tx => {
    await lockReplaySession(tx, sessionId);
    const replay = await tx.matchReplay.findUnique({
      where: { sessionId_gameNumber: { sessionId, gameNumber } },
      include: { session: { select: { seriesId: true, mvpResolved: true } } },
    });
    const mvp = (replay?.data as unknown as ReplayData | undefined)?.mvp;
    if (!replay || !mvp || mvp.revision !== revision) return "Демка изменилась. Обновите страницу.";
    if (!mvp.tiedUserIds?.includes(userId)) return "Выберите одного из лидеров карты";
    if (mvp.winnerId) return mvp.coachChoice === userId ? null : "MVP этой карты уже выбран";
    const awarded = !replay.session.mvpResolved;
    await updateCardAward(tx, replay.id, replay.session.seriesId, awarded ? userId : null, gameNumber, POINT_VALUES.MVP_DAY);
    await tx.matchReplay.update({ where: { id: replay.id }, data: {
      data: { ...(replay.data as Prisma.JsonObject), mvp: { ...mvp, coachChoice: userId, winnerId: userId, awarded } },
    } });
    return null;
  });
  if (error) return bad(error, 409);
  after(() => announceCardMvps(sessionId).catch(error => console.error("[card MVP] summary", error)));
  return NextResponse.json({ ok: true });
}

async function deleteHandler(request: NextRequest) {
  const admin = await guard();
  if (!admin) return bad("Только для тренера", 403);
  const sessionId = request.nextUrl.searchParams.get("sessionId") ?? "";
  const gameNumber = Number(request.nextUrl.searchParams.get("gameNumber"));
  await prisma.$transaction(tx => removeCardReplay(tx, sessionId, gameNumber));
  await syncHallPoints().catch((e) => console.error("[hall] sync after delete", e));
  return NextResponse.json({ ok: true });
}

// Нет входа / нет прав — ответ 401 / 403, а не «ошибка сервера»
export const POST = handleAuth(postHandler);
export const PATCH = handleAuth(chooseMvp);
export const DELETE = handleAuth(deleteHandler);
