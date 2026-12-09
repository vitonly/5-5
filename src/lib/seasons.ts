import { prisma } from "@/lib/db";
import type { Prisma, SeasonName } from "@prisma/client";
import { PLAYER_ROLES } from "@/lib/coach";
import { getSeasonLeaderboard } from "@/lib/points";
import { computeHall } from "@/lib/hall-of-fame";
import { calculateAspectSkill, parseAspectScores, type AspectScores } from "@/lib/rating-aspects";
import { settleWeeklyActivity } from "@/lib/weekly-activity";
import { lateVoteDeadlines } from "@/lib/season-vote-window";
import { parseParticipantIds } from "@/lib/season-participant-ids";
import { addGroupMembersToOpenVote, canAddGroupMembers } from "@/lib/season-participants";
import {
  calculateFinalRating,
  computeStrengthFromVotes,
  rankTierToBase,
  type TiltValue,
} from "@/lib/rating";

/**
 * Старое поле closesAt использовалось как дедлайн голосования, но закрывало весь сезон.
 * Переносим в votingClosesAt, чтобы случайно не сбросить очки.
 */
export async function migrateLegacySeasonDeadlines() {
  const rows = await prisma.ratingSeason.findMany({
    where: { votingClosesAt: null, closesAt: { not: null } },
    select: { id: true, closesAt: true },
  });
  if (!rows.length) return 0;
  await prisma.$transaction(
    rows.map((r) =>
      prisma.ratingSeason.update({
        where: { id: r.id },
        data: { votingClosesAt: r.closesAt, closesAt: null },
      })
    )
  );
  return rows.length;
}

/** Текущий сезон для голосования и отображения силы. */
export async function getVotingSeason(seasonId?: string) {
  const season = await prisma.ratingSeason.findFirst({
    where: { id: seasonId, isActive: true },
  });
  if (!season || !canAddGroupMembers(season)) return season;
  return prisma.$transaction(tx => addGroupMembersToOpenVote(tx, season.id));
}

/** Пересчитать силу игрока по оценкам сезона */
export async function refreshPlayerStrength(userId: string, seasonId?: string | null, db: Prisma.TransactionClient = prisma, individual = false) {
  const profile = await db.playerProfile.findUnique({ where: { userId } });
  if (!profile) return null;

  let sid = seasonId;
  if (!sid) {
    const season = await getVotingSeason();
    sid = season?.id;
  }
  const season = sid ? await db.ratingSeason.findUnique({ where: { id: sid } }) : null;
  const useAspects = season?.skillVotingVersion === 2;
  if (useAspects && (!season.isActive || (!individual &&
    (season.status === "OPEN" || userId in lateVoteDeadlines(season.lateVoteDeadlines))))) return profile;

  const peerScores: number[] = [];
  const peerAspects: AspectScores[] = [];
  const trainerAspects: AspectScores[] = [];
  let trainerScore: number | null = null;
  const peerTilts: TiltValue[] = [];
  let trainerTilt: TiltValue | null = null;

  if (sid) {
    const [peer, vibes, raters] = await Promise.all([
      db.peerRating.findMany({
        where: { seasonId: sid, targetId: userId },
        include: { rater: { select: { id: true, role: true } } },
      }),
      db.vibeVote.findMany({
        where: { seasonId: sid, targetId: userId },
        include: { voter: { select: { id: true, role: true } } },
      }),
      db.user.findMany({
        where: { role: "ADMIN" },
        select: { id: true },
      }),
    ]);
    const adminIds = new Set(raters.map((a) => a.id));

    for (const r of peer) {
      const isTrainer = adminIds.has(r.raterId) || r.rater.role === "ADMIN";
      if (useAspects) {
        const aspects = parseAspectScores(r.aspectScores);
        if (aspects) (isTrainer ? trainerAspects : peerAspects).push(aspects);
        continue;
      }
      const score = Math.max(0, Math.min(100, r.score ?? 50));
      if (isTrainer) {
        trainerScore = score;
      } else {
        peerScores.push(score);
      }
    }

    for (const v of vibes) {
      const val = v.value as TiltValue;
      if (adminIds.has(v.voterId) || v.voter.role === "ADMIN") {
        trainerTilt = val;
      } else {
        peerTilts.push(val);
      }
    }
  }

  const result = computeStrengthFromVotes({
    rankTier: profile.rankTier,
    trainerScore,
    peerScores,
    trainerTilt,
    peerTilts,
  });

  const skillMod = useAspects ? calculateAspectSkill(trainerAspects, peerAspects).skillMod : result.skillMod;
  return db.playerProfile.update({
    where: { userId },
    data: {
      skillMod,
      vibeMod: result.tiltMod,
      finalRating: calculateFinalRating(result.rankBase, skillMod, result.tiltMod),
      seasonCoefficient: 1,
    },
  });
}

/** Пересчитать skillMod/vibeMod/finalRating у всех игроков (ученики и тренер) по голосам сезона. */
export async function recalculateAllPlayerStrengths(seasonId?: string | null) {
  let sid = seasonId;
  if (!sid) {
    const season = await getVotingSeason();
    sid = season?.id;
  }
  const students = await prisma.user.findMany({
    where: { role: { in: PLAYER_ROLES } },
    select: { id: true },
  });
  for (const student of students) {
    await refreshPlayerStrength(student.id, sid);
  }
  return students.length;
}

/** Закрыть голосование: ученики больше не меняют оценки. Очки платформы не трогаем. */
export async function closeVoting(seasonId: string) {
  const season = await prisma.ratingSeason.findUnique({ where: { id: seasonId } });
  if (!season) throw new Error("Сезон не найден");
  if (season.skillVotingVersion === 2) {
    return prisma.$transaction(async tx => {
      const closed = await tx.ratingSeason.updateMany({ where: { id: seasonId, status: "OPEN", isActive: true },
        data: { status: "CLOSED", closedAt: new Date() } });
      if (closed.count) {
        const players = await tx.user.findMany({ where: { role: { in: PLAYER_ROLES } }, select: { id: true } });
        for (const player of players) await refreshPlayerStrength(player.id, seasonId, tx);
      }
      return tx.ratingSeason.findUniqueOrThrow({ where: { id: seasonId } });
    }, { timeout: 25_000 });
  }
  await recalculateAllPlayerStrengths(seasonId);
  return prisma.ratingSeason.update({
    where: { id: seasonId },
    data: {
      status: "CLOSED",
      closedAt: new Date(),
    },
  });
}

/** Открыть голосование на 24 часа (для дооценки новичков). Очки платформы не трогаем. */
export async function reopenVotingFor24h(seasonId: string) {
  const existing = await prisma.ratingSeason.findUnique({ where: { id: seasonId } });
  if (!existing) throw new Error("Сезон не найден");
  if (!existing.isActive || existing.finalizedAt) throw new Error("Голосование доступно только в текущем сезоне");

  await prisma.ratingSeason.updateMany({
    where: { status: "OPEN", id: { not: seasonId } },
    data: { status: "CLOSED", closedAt: new Date() },
  });

  const votingClosesAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return prisma.ratingSeason.update({
    where: { id: seasonId },
    data: {
      status: "OPEN",
      closedAt: null,
      votingClosesAt,
      // Не меняем isActive / closesAt — только окно оценок
    },
  });
}

const transitionOptions = { isolationLevel: "Serializable", timeout: 20_000 } as const;

async function resetCurrentSeasonProfiles(tx: Prisma.TransactionClient) {
  const profiles = await tx.playerProfile.findMany({ select: { id: true, rankTier: true } });
  for (const profile of profiles) {
    await tx.playerProfile.update({ where: { id: profile.id }, data: {
      totalPoints: 0, skillMod: 0, vibeMod: 0, seasonCoefficient: 1,
      finalRating: calculateFinalRating(rankTierToBase(profile.rankTier), 0, 0),
    } });
  }
}

export async function finalizeSeason(seasonId: string) {
  const finalizedAt = new Date();
  const current = await prisma.ratingSeason.findUnique({ where: { id: seasonId },
    select: { isActive: true, status: true, weeklyActivityStartsAt: true, lateVoteDeadlines: true } });
  if (current?.isActive && Object.keys(lateVoteDeadlines(current.lateVoteDeadlines)).length) {
    throw new Error("Сначала завершите голосования за новых игроков");
  }
  const applyFinalActivity = current?.isActive && current.status !== "OPEN" && current.weeklyActivityStartsAt &&
    !(await prisma.matchSession.count({ where: { status: "IN_PROGRESS", seriesId: null } }))
    ? await settleWeeklyActivity(finalizedAt, seasonId) : undefined;
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "RatingSeason" WHERE id = ${seasonId} FOR UPDATE`;
    const season = await tx.ratingSeason.findUnique({ where: { id: seasonId } });
    if (!season) throw new Error("Сезон не найден");
    if (season.finalizedAt) return season;
    if (!season.isActive) throw new Error("Можно завершить только текущий сезон");
    if (await tx.matchSession.count({ where: { status: "IN_PROGRESS", seriesId: null } })) {
      throw new Error("Сначала завершите текущий игровой день 5×5");
    }
    if (season.status === "OPEN") throw new Error("Сначала закройте голосование за силу");
    if (Object.keys(lateVoteDeadlines(season.lateVoteDeadlines)).length) {
      throw new Error("Сначала завершите голосования за новых игроков");
    }
    await applyFinalActivity?.(tx);
    const [standings, hall, strength] = await Promise.all([
      getSeasonLeaderboard(seasonId, tx),
      computeHall({ from: season.openedAt ?? season.createdAt, to: finalizedAt }, tx),
      tx.playerProfile.findMany({ select: { userId: true, rankTier: true, finalRating: true, skillMod: true, vibeMod: true } }),
    ]);
    await resetCurrentSeasonProfiles(tx);
    return tx.ratingSeason.update({ where: { id: seasonId }, data: {
      status: "CLOSED", isActive: false, finalizedAt,
      finalSnapshot: { standings, hall, strength },
    } });
  }, transitionOptions);
}

export async function previewSeasonFinalization(seasonId: string) {
  const season = await prisma.ratingSeason.findUnique({ where: { id: seasonId } });
  if (!season?.isActive) throw new Error("Можно завершить только текущий сезон");
  const [standings, latest] = await Promise.all([
    getSeasonLeaderboard(seasonId),
    prisma.matchSession.findFirst({
      where: { seriesId: null, date: { gte: season.openedAt ?? season.createdAt, lte: new Date() }, status: { in: ["IN_PROGRESS", "COMPLETED"] } },
      orderBy: { date: "desc" },
      select: { status: true, mvpResolved: true, games: { select: { gameNumber: true } }, replays: { select: { gameNumber: true, data: true } } },
    }),
  ]);
  const pendingCards = !latest || latest.mvpResolved ? [] : latest.games.filter(game =>
    !latest.replays.some(replay => replay.gameNumber === game.gameNumber &&
      Boolean((replay.data as { mvp?: { awarded?: boolean } } | null)?.mvp?.awarded))).map(game => game.gameNumber);
  return { standings, pendingCards, inProgress: latest?.status === "IN_PROGRESS" };
}

export async function beginSeason(input: { name: SeasonName; year: number; groupId?: string; closesAt?: Date | null; votingClosesAt?: Date | null }) {
  return prisma.$transaction(async tx => {
    if (await tx.ratingSeason.count({ where: { isActive: true } })) {
      throw new Error("Сначала завершите текущий сезон");
    }
    if (await tx.ratingSeason.findUnique({ where: { name_year: { name: input.name, year: input.year } } })) {
      throw new Error("Такой сезон уже существует");
    }
    if (!input.groupId) throw new Error("Выберите группу для голосования");
    const members = await tx.user.findMany({
      where: { studentGroups: { some: { id: input.groupId } }, role: { in: PLAYER_ROLES } }, select: { id: true, role: true },
    });
    if (!members.some(member => member.role === "STUDENT")) throw new Error("В выбранной группе нет учеников");
    const openedAt = new Date();
    const votingClosesAt = input.votingClosesAt ?? new Date(openedAt.getTime() + 7 * 24 * 60 * 60 * 1000);
    if (!Number.isFinite(votingClosesAt.getTime()) || votingClosesAt <= openedAt) {
      throw new Error("Дедлайн голосования должен быть позже старта сезона");
    }
    await resetCurrentSeasonProfiles(tx);
    return tx.ratingSeason.create({ data: {
      name: input.name, year: input.year, closesAt: input.closesAt, votingClosesAt, openedAt, status: "OPEN", isActive: true, skillVotingVersion: 2,
      participantIds: JSON.stringify(members.map(member => member.id)),
      votingGroupId: input.groupId,
      weeklyActivityStartsAt: input.year > 2026 || (input.year === 2026 && input.name === "WINTER") ? openedAt : null,
    } });
  }, transitionOptions);
}

export async function addLateSeasonVoter(seasonId: string, targetId: string) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "RatingSeason" WHERE id = ${seasonId} FOR UPDATE`;
    const season = await tx.ratingSeason.findUnique({ where: { id: seasonId } });
    if (!season?.isActive || season.skillVotingVersion !== 2 || !season.votingGroupId) {
      throw new Error("Нужен активный сезон с выбранной группой");
    }
    const ids = parseParticipantIds(season.participantIds);
    if (ids.includes(targetId)) throw new Error("Игрок уже добавлен в сезон");
    const isMember = await tx.user.findFirst({ where: { id: targetId, role: "STUDENT", profile: { isNot: null },
      studentGroups: { some: { id: season.votingGroupId } } }, select: { id: true } });
    if (!isMember) throw new Error("Сначала добавьте ученика с профилем в группу сезона");
    const deadline = new Date(Math.max(Date.now() + 7 * 86_400_000,
      season.status === "OPEN" ? season.votingClosesAt?.getTime() ?? 0 : 0));
    return tx.ratingSeason.update({ where: { id: seasonId }, data: {
      participantIds: JSON.stringify([...ids, targetId]),
      lateVoteDeadlines: { ...lateVoteDeadlines(season.lateVoteDeadlines), [targetId]: deadline.toISOString() },
    } });
  });
}

export async function closeLateSeasonVote(seasonId: string, options: { targetId?: string; now?: Date } = {}) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "RatingSeason" WHERE id = ${seasonId} FOR UPDATE`;
    const season = await tx.ratingSeason.findUnique({ where: { id: seasonId } });
    if (!season?.isActive || season.skillVotingVersion !== 2) return 0;
    if (options.targetId && season.status === "OPEN") throw new Error("Сначала закройте основное голосование");
    const deadlines = lateVoteDeadlines(season.lateVoteDeadlines);
    const now = options.now ?? new Date();
    const targets = Object.keys(deadlines).filter(id =>
      (options.targetId ? id === options.targetId : Date.parse(deadlines[id]) <= now.getTime()));
    if (!targets.length) return 0;
    for (const id of targets) {
      delete deadlines[id];
      if (season.status !== "OPEN") await refreshPlayerStrength(id, season.id, tx, true);
    }
    await tx.ratingSeason.update({ where: { id: seasonId }, data: { lateVoteDeadlines: deadlines } });
    return targets.length;
  }, { timeout: 25_000 });
}

/** Сброс текущих модов силы до базы ранга с сохранением голосов. */
export async function resetAllPowerToRankBase() {
  const profiles = await prisma.playerProfile.findMany({
    select: { id: true, rankTier: true },
  });

  await prisma.$transaction(
    profiles.map((p) => {
      const base = rankTierToBase(p.rankTier);
      return prisma.playerProfile.update({
        where: { id: p.id },
        data: {
          skillMod: 0,
          vibeMod: 0,
          finalRating: calculateFinalRating(base, 0, 0),
        },
      });
    })
  );

  return profiles.length;
}

/** После смены таблицы базы ранга — обновить finalRating у всех (skill/vibe моды без изменений). */
export async function syncAllFinalRatingsFromRankBase() {
  const profiles = await prisma.playerProfile.findMany({
    select: { id: true, rankTier: true, skillMod: true, vibeMod: true, finalRating: true },
  });

  const stale = profiles
    .map((p) => {
      const next = calculateFinalRating(
        rankTierToBase(p.rankTier),
        p.skillMod,
        p.vibeMod
      );
      return next !== p.finalRating ? { id: p.id, finalRating: next } : null;
    })
    .filter((x): x is { id: string; finalRating: number } => Boolean(x));

  if (!stale.length) return 0;

  await prisma.$transaction(
    stale.map((p) =>
      prisma.playerProfile.update({
        where: { id: p.id },
        data: { finalRating: p.finalRating },
      })
    )
  );
  return stale.length;
}
