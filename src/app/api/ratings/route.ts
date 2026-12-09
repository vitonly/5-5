import { publicUserSelect } from "@/lib/public-user";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { PLAYER_ROLES } from "@/lib/coach";
import { addGroupMembersToOpenVote, seasonPlayerIds } from "@/lib/season-participants";
import { requireUser, requireAdmin } from "@/lib/session";
import {
  finalizeSeason,
  beginSeason,
  getVotingSeason,
  addLateSeasonVoter,
  closeLateSeasonVote,
  previewSeasonFinalization,
  refreshPlayerStrength,
  resetAllPowerToRankBase,
  recalculateAllPlayerStrengths,
  closeVoting,
  reopenVotingFor24h,
  migrateLegacySeasonDeadlines,
} from "@/lib/seasons";
import { parseAppDateTime } from "@/lib/utils";
import { restoreSeasonPointsToProfiles } from "@/lib/points";
import type { SeasonName, VibeValue } from "@prisma/client";
import { handleAuth } from "@/lib/api-auth";
import { SEASON_LABELS } from "@/lib/labels";
import { aspectBallotScore, parseAspectScores } from "@/lib/rating-aspects";
import { sendSeasonVoteNotices } from "@/lib/season-vote-notices";
import { parseParticipantIds } from "@/lib/season-participant-ids";
import { openVoteTargets } from "@/lib/season-vote-window";

function clampScore100(n: unknown): number | null {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  const i = Math.round(v);
  if (i < 0 || i > 100) return null;
  return i;
}

const TILT_VALUES = new Set(["STABLE", "UNSURE", "TILT"]);

async function getHandler() {
  const user = await requireUser();
  if (user.role === "ADMIN") {
    await migrateLegacySeasonDeadlines();
  }
  await getVotingSeason();

  // Ученик видит только свои голоса; тренер — все. Пользователи — только публичные поля.
  const isAdmin = user.role === "ADMIN";
  const seasons = await prisma.ratingSeason.findMany({
    omit: { finalSnapshot: true },
    include: {
      peerRatings: {
        where: isAdmin ? undefined : { raterId: user.id },
        include: { rater: { select: publicUserSelect }, target: { select: publicUserSelect } },
      },
      vibeVotes: {
        where: isAdmin ? undefined : { voterId: user.id },
        include: { voter: { select: publicUserSelect }, target: { select: publicUserSelect } },
      },
    },
    orderBy: [{ year: "desc" }, { name: "desc" }],
  });

  const openSeason = seasons.find(s => s.isActive && (s.status === "OPEN" ||
    openVoteTargets(s, parseParticipantIds(s.participantIds)).length > 0));

  // Кого оценивают: ученики и тренер (он тоже играет 5на5).
  // Ученику — только участники открытого голосования (тренер мог выбрать группу)
  const onlyIds = !isAdmin && openSeason ? openVoteTargets(openSeason, await seasonPlayerIds(openSeason)) : null;
  const students = await prisma.user.findMany({
    where: { role: { in: PLAYER_ROLES }, ...(onlyIds ? { id: { in: onlyIds } } : {}) },
    select: { ...publicUserSelect, profile: isAdmin ? true : { select: { finalRating: true } } },
    orderBy: { firstName: "asc" },
  });

  const activeSeason = seasons.find((s) => s.isActive);

  return NextResponse.json({
    seasons,
    students,
    openSeason,
    activeSeason,
    currentUserId: user.id,
    isAdmin: user.role === "ADMIN",
  });
}

async function postHandler(request: NextRequest) {
  await requireAdmin();
  const body = await request.json();
  const { name, year, groupId, closesAt, votingClosesAt } = body as {
    name: SeasonName;
    year: number;
    groupId?: string;
    closesAt?: string;
    votingClosesAt?: string;
  };

  if (!Object.hasOwn(SEASON_LABELS, name) || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return NextResponse.json({ error: "Укажите название и год сезона" }, { status: 400 });
  }
  try {
    const season = await beginSeason({
      name, year, groupId: typeof groupId === "string" ? groupId : undefined,
      closesAt: closesAt ? parseAppDateTime(closesAt) : null,
      votingClosesAt: votingClosesAt ? parseAppDateTime(votingClosesAt) : null,
    });
    const notices = await sendSeasonVoteNotices(season, { opening: true }).catch(() => null);
    return NextResponse.json({ season, notices });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Не удалось начать сезон" }, { status: 409 });
  }
}

async function putHandler(request: NextRequest) {
  const user = await requireUser();
  const body = await request.json();
  const { seasonId, targetId, score, mechanics, macro, vibe, action, closesAt, votingClosesAt } =
    body;

  if (action === "linkVotingGroup") {
    await requireAdmin();
    const { groupId } = body;
    if (typeof seasonId !== "string" || typeof groupId !== "string" ||
      !await prisma.studentGroup.findUnique({ where: { id: groupId }, select: { id: true } })) {
      return NextResponse.json({ error: "Выберите сезон и группу" }, { status: 400 });
    }

    const season = await prisma.$transaction(async tx => {
      const { count } = await tx.ratingSeason.updateMany({
        where: {
          id: seasonId, isActive: true, status: "OPEN", finalizedAt: null, votingGroupId: null,
          OR: [{ votingClosesAt: null }, { votingClosesAt: { gt: new Date() } }],
        },
        data: { votingGroupId: groupId },
      });
      return count ? addGroupMembersToOpenVote(tx, seasonId) : null;
    });
    if (!season) {
      return NextResponse.json({ error: "Группу можно выбрать только для открытого голосования без группы" }, { status: 409 });
    }
    return NextResponse.json({ season });
  }

  if (body.action === "addLateVoter" || body.action === "closeLateVote") {
    await requireAdmin();
    if (typeof body.seasonId !== "string" || typeof body.targetId !== "string") {
      return NextResponse.json({ error: "Выберите сезон и игрока" }, { status: 400 });
    }
    try {
      if (body.action === "closeLateVote") {
        await closeLateSeasonVote(body.seasonId, { targetId: body.targetId });
        return NextResponse.json({ ok: true });
      }
      const updated = await addLateSeasonVoter(body.seasonId, body.targetId);
      const notices = await sendSeasonVoteNotices(updated, { targetId: body.targetId }).catch(() => null);
      return NextResponse.json({ ok: true, notices });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось обновить голосование" }, { status: 409 });
    }
  }


  if (action === "resetPower") {
    await requireAdmin();
    const n = await resetAllPowerToRankBase();
    return NextResponse.json({ ok: true, reset: n });
  }

  if (action === "recalcStrength") {
    await requireAdmin();
    if (seasonId && !await prisma.ratingSeason.findFirst({ where: { id: seasonId, isActive: true }, select: { id: true } })) {
      return NextResponse.json({ error: "Силу можно пересчитать только для текущего сезона" }, { status: 409 });
    }
    const n = await recalculateAllPlayerStrengths(seasonId ?? null);
    return NextResponse.json({ ok: true, recalculated: n });
  }

  if (action === "closeVoting") {
    await requireAdmin();
    if (!seasonId) {
      return NextResponse.json({ error: "Не указан сезон" }, { status: 400 });
    }
    const season = await closeVoting(seasonId);
    return NextResponse.json({ season });
  }

  if (action === "reopenVoting24h") {
    await requireAdmin();
    if (!seasonId) {
      return NextResponse.json({ error: "Не указан сезон" }, { status: 400 });
    }
    try {
      const season = await reopenVotingFor24h(seasonId);
      return NextResponse.json({ season });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Не удалось открыть голосование" },
        { status: 400 }
      );
    }
  }

  if (action === "close" || action === "previewClose") {
    await requireAdmin();
    if (typeof seasonId !== "string" || !seasonId) return NextResponse.json({ error: "Не указан сезон" }, { status: 400 });
    try {
      if (action === "previewClose") return NextResponse.json(await previewSeasonFinalization(seasonId));
      const season = await finalizeSeason(seasonId);
      return NextResponse.json({ season });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Не удалось завершить сезон" }, { status: 409 });
    }
  }

  if (["open", "continue", "activate", "delete", "closeVoting", "setDeadline", "setDeadlines", "setParticipants"].includes(action) &&
    typeof seasonId === "string") {
    await requireAdmin();
    const target = await prisma.ratingSeason.findUnique({ where: { id: seasonId }, select: { finalizedAt: true, isActive: true } });
    if (target?.finalizedAt) return NextResponse.json({ error: "Итоги этого сезона уже зафиксированы" }, { status: 409 });
    if (["open", "continue", "activate"].includes(action) &&
      await prisma.ratingSeason.count({ where: { isActive: true, id: { not: seasonId } } })) {
      return NextResponse.json({ error: "Сначала завершите текущий сезон" }, { status: 409 });
    }
  }

  if (action === "open" || action === "continue") {
    await requireAdmin();
    // Только один OPEN: иначе голоса уезжают в «не тот» сезон
    await prisma.ratingSeason.updateMany({
      where: { status: "OPEN", id: { not: seasonId } },
      data: { status: "CLOSED", closedAt: new Date() },
    });
    // Не трогаем isActive у других и не сбрасываем очки — продолжение текущего сезона
    const data: {
      status: "OPEN";
      isActive: boolean;
      closedAt: null;
      openedAt?: Date;
      closesAt?: Date | null;
      votingClosesAt?: Date | null;
    } = {
      status: "OPEN",
      isActive: true,
      closedAt: null,
    };
    if (action === "open") {
      data.openedAt = new Date();
    }
    if (closesAt !== undefined) {
      data.closesAt = closesAt ? parseAppDateTime(closesAt) : null;
    }
    if (votingClosesAt !== undefined) {
      data.votingClosesAt = votingClosesAt ? parseAppDateTime(votingClosesAt) : null;
    }
    await prisma.ratingSeason.updateMany({
      where: { id: { not: seasonId }, isActive: true },
      data: { isActive: false },
    });
    const season = await prisma.ratingSeason.update({
      where: { id: seasonId },
      data,
    });
    // После ошибочного закрытия со сбросом — вернуть totalPoints из лога сезона
    if (action === "continue") {
      await restoreSeasonPointsToProfiles(seasonId);
    }
    return NextResponse.json({ season });
  }

  if (action === "activate") {
    await requireAdmin();
    await prisma.ratingSeason.updateMany({ data: { isActive: false } });
    const season = await prisma.ratingSeason.update({
      where: { id: seasonId },
      data: { isActive: true },
    });
    await restoreSeasonPointsToProfiles(seasonId);
    return NextResponse.json({ season });
  }

  if (action === "setDeadline" || action === "setDeadlines") {
    await requireAdmin();
    const data: { closesAt?: Date | null; votingClosesAt?: Date | null } = {};
    if (closesAt !== undefined) {
      data.closesAt = closesAt ? parseAppDateTime(closesAt) : null;
    }
    if (votingClosesAt !== undefined) {
      data.votingClosesAt = votingClosesAt ? parseAppDateTime(votingClosesAt) : null;
    }
    const season = await prisma.ratingSeason.update({
      where: { id: seasonId },
      data,
    });
    return NextResponse.json({ season });
  }

  // Кто участвует в голосовании сезона: id учеников; пустой список — все ученики
  if (action === "setParticipants") {
    await requireAdmin();
    if (!seasonId || !Array.isArray(body.participantIds)) {
      return NextResponse.json({ error: "Укажите сезон и участников" }, { status: 400 });
    }
    const wanted = [...new Set((body.participantIds as unknown[]).map(String))];
    // Берём только настоящих учеников — выдуманные id отбрасываем
    const valid = await prisma.user.findMany({
      where: { id: { in: wanted }, role: "STUDENT" },
      select: { id: true },
    });
    const updated = await prisma.ratingSeason.updateMany({
      where: { id: seasonId, skillVotingVersion: 1, isActive: true },
      data: { participantIds: JSON.stringify(valid.map((u) => u.id)) },
    });
    if (!updated.count) return NextResponse.json({ error: "Список нового голосования фиксируется при старте сезона" }, { status: 409 });
    return NextResponse.json({ participants: valid.length });
  }

  if (action === "delete") {
    await requireAdmin();
    if (!seasonId) {
      return NextResponse.json({ error: "Не указан сезон" }, { status: 400 });
    }
    const existing = await prisma.ratingSeason.findUnique({ where: { id: seasonId } });
    if (!existing) {
      return NextResponse.json({ error: "Сезон не найден" }, { status: 404 });
    }
    // PeerRating/VibeVote — cascade; PointLog.seasonId — SetNull (история очков остаётся)
    await prisma.ratingSeason.delete({ where: { id: seasonId } });
    return NextResponse.json({ deleted: true, seasonId });
  }

  const season = typeof seasonId === "string" ? await getVotingSeason(seasonId) : null;
  const individual = action === "individualRating";
  if (individual) await requireAdmin();
  if (!season?.isActive) {
    return NextResponse.json({ error: "Голосование закрыто" }, { status: 400 });
  }

  if (user.id === targetId) {
    return NextResponse.json({ error: "Нельзя оценивать себя" }, { status: 400 });
  }
  // Голосуют и получают оценки только участники этого голосования (ученики из списка и тренер)
  const players = new Set(await seasonPlayerIds(season));
  if (!players.has(user.id) && !(season.skillVotingVersion === 2 && user.role === "ADMIN")) {
    return NextResponse.json({ error: "Вы не участвуете в этом голосовании" }, { status: 403 });
  }
  if (typeof targetId !== "string" || (!individual && !openVoteTargets(season, [...players]).includes(targetId))) {
    return NextResponse.json({ error: "Этого игрока нет в голосовании" }, { status: 400 });
  }
  if (individual && (season.skillVotingVersion !== 2 || players.has(targetId) ||
    !(await prisma.user.findFirst({ where: { id: targetId, role: "STUDENT", profile: { isNot: null } }, select: { id: true } })))) {
    return NextResponse.json({ error: "Выберите ученика с профилем вне сезонного голосования" }, { status: 400 });
  }

  if (season.skillVotingVersion === 2) {
    const aspects = parseAspectScores(body.aspects);
    if (!aspects || !TILT_VALUES.has(vibe)) {
      return NextResponse.json({ error: "Ответьте на все шесть вопросов и отметьте тильт" }, { status: 400 });
    }
    const ballot = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "RatingSeason" WHERE id = ${season.id} FOR UPDATE`;
      const current = await tx.ratingSeason.findUnique({ where: { id: season.id } });
      if (!current?.isActive) return null;
      const currentIds = parseParticipantIds(current.participantIds);
      if (user.role !== "ADMIN" && !currentIds.includes(user.id)) return null;
      if (individual ? currentIds.includes(targetId) : !openVoteTargets(current, currentIds).includes(targetId)) return null;
      const data = { score: aspectBallotScore(aspects), aspectScores: aspects };
      const rating = await tx.peerRating.upsert({
        where: { seasonId_raterId_targetId: { seasonId: season.id, raterId: user.id, targetId } },
        create: { ...data, seasonId: season.id, raterId: user.id, targetId }, update: data,
      });
      const vibeVote = await tx.vibeVote.upsert({
        where: { seasonId_voterId_targetId: { seasonId: season.id, voterId: user.id, targetId } },
        create: { seasonId: season.id, voterId: user.id, targetId, value: vibe as VibeValue },
        update: { value: vibe as VibeValue },
      });
      const profile = individual ? await refreshPlayerStrength(targetId, season.id, tx, true) : null;
      return { rating, vibeVote, finalRating: profile?.finalRating };
    });
    return ballot ? NextResponse.json(ballot) : NextResponse.json({ error: "Голосование закрыто" }, { status: 409 });
  }

  // Тильт-голос
  if (vibe !== undefined) {
    if (!TILT_VALUES.has(vibe)) {
      return NextResponse.json({ error: "Некорректный тильт" }, { status: 400 });
    }
    const vote = await prisma.vibeVote.upsert({
      where: {
        seasonId_voterId_targetId: { seasonId, voterId: user.id, targetId },
      },
      update: { value: vibe as VibeValue },
      create: {
        seasonId,
        voterId: user.id,
        targetId,
        value: vibe as VibeValue,
      },
    });
    await refreshPlayerStrength(targetId, seasonId);
    return NextResponse.json({ vibeVote: vote });
  }

  // Оценка силы 0–100 (или legacy mechanics+macro → score)
  let skillScore = clampScore100(score);
  if (skillScore === null && mechanics != null && macro != null) {
    const mech = Number(mechanics);
    const mac = Number(macro);
    if (Number.isFinite(mech) && Number.isFinite(mac)) {
      skillScore = Math.round((((mech + mac) / 2 - 1) / 9) * 100);
      skillScore = Math.max(0, Math.min(100, skillScore));
    }
  }
  if (skillScore === null) {
    return NextResponse.json({ error: "Оценка должна быть от 0 до 100" }, { status: 400 });
  }

  const rating = await prisma.peerRating.upsert({
    where: {
      seasonId_raterId_targetId: { seasonId, raterId: user.id, targetId },
    },
    update: { score: skillScore, mechanics: 5, macro: 5, teamplay: 5 },
    create: {
      seasonId,
      raterId: user.id,
      targetId,
      score: skillScore,
      mechanics: 5,
      macro: 5,
      teamplay: 5,
    },
  });

  await refreshPlayerStrength(targetId, seasonId);
  return NextResponse.json({ rating });
}

// Нет входа / нет прав — ответ 401 / 403, а не «ошибка сервера»
export const GET = handleAuth(getHandler);
export const POST = handleAuth(postHandler);
export const PUT = handleAuth(putHandler);
