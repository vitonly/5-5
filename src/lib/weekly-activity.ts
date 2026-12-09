import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { weeklyActivityWindows, weeklyGameEntries, WEEKLY_ACTIVITY, type ActivityWindow } from "@/lib/weekly-activity-rules";

const sourceType = "WEEKLY_ACTIVITY";
type Match = Parameters<typeof weeklyGameEntries>[1][number];

async function fetchJson(url: URL) {
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (response.ok) return await response.json();
    console.warn("[weekly activity] OpenDota HTTP", response.status);
  } catch (error) {
    console.warn("[weekly activity] OpenDota request failed", error instanceof Error ? error.name : "unknown");
    return null;
  }
  return null;
}

async function confirmedMatches(accountId: number, from: Date, paced: boolean): Promise<Match[] | null> {
  const request = async (url: URL) => {
    if (paced) await new Promise(resolve => setTimeout(resolve, 1200));
    return fetchJson(url);
  };
  const base = new URL(`https://api.opendota.com/api/players/${accountId}/`);
  const profile = await request(base);
  if (!profile?.profile?.personaname) return null;
  const records: Match[] = [];
  const limit = 100;
  const seen = new Set<number>();
  for (let page = 0; page < 30; page++) {
    const url = new URL("matches", base);
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("offset", String(page * limit));
    url.searchParams.set("significant", "0");
    for (const field of ["match_id", "start_time", "lobby_type", "party_size"]) url.searchParams.append("project", field);
    const rows = await request(url);
    if (!Array.isArray(rows) || rows.some(row => !Number.isSafeInteger(row?.match_id) ||
      !Number.isFinite(row.start_time) || !Number.isInteger(row.lobby_type) || seen.has(row.match_id))) return null;
    if (!rows.length && page === 0) return null;
    for (const row of rows) {
      seen.add(row.match_id);
      records.push(row);
    }
    if (rows.length < limit || rows.some(row => row.start_time * 1000 < from.getTime())) return records;
  }
  return null;
}

async function addEntries(tx: Prisma.TransactionClient, seasonId: string, userId: string, window: ActivityWindow,
  entries: { code: string; reason: string; delta: number }[]) {
  for (const entry of entries) {
    if (!entry.delta) continue;
    const sourceId = `${seasonId}:${userId}:${window.week}:${entry.code}`;
    const existing = await tx.pointLog.findFirst({ where: { sourceType, sourceId }, select: { id: true } });
    if (existing) continue;
    await tx.pointLog.create({ data: { seasonId, userId, sourceType, sourceId, delta: entry.delta,
      reason: `Неделя с ${window.week.split("-").reverse().join(".")} · ${entry.reason}` } });
    await tx.playerProfile.update({ where: { userId }, data: { totalPoints: { increment: entry.delta } } });
  }
}

export async function settleWeeklyActivity(cutoff = new Date(), closingSeasonId?: string, prepareOnly = false) {
  const season = await prisma.ratingSeason.findFirst({ where: { isActive: true, finalizedAt: null,
    weeklyActivityStartsAt: { not: null }, ...(closingSeasonId ? { id: closingSeasonId } : {}) },
    select: { id: true, weeklyActivityStartsAt: true } });
  if (!season?.weeklyActivityStartsAt) return;
  // Завершённая неделя доступна для подготовки в полночь, для начисления — в 00:15 МСК.
  const until = closingSeasonId || prepareOnly ? cutoff : new Date(cutoff.getTime() - 15 * 60_000);
  const windows = weeklyActivityWindows(season.weeklyActivityStartsAt, until, Boolean(closingSeasonId));
  if (!windows.length) return;
  const closingWindow = closingSeasonId ? windows.find(window => window.end.getTime() === cutoff.getTime() &&
    weeklyActivityWindows(window.start, cutoff).length === 0) : undefined;
  const closingGames: { userId: string; entries: ReturnType<typeof weeklyGameEntries> }[] = [];
  const [profiles, settled, reviews] = await Promise.all([
    prisma.playerProfile.findMany({ where: { user: { role: "STUDENT" } },
      select: { userId: true, steamAccountId: true, dotaMatchesPrivate: true, createdAt: true } }),
    prisma.weeklyGameSettlement.findMany({ where: { seasonId: season.id } }),
    prisma.weeklyReplayReview.findMany({ where: { acceptedAt: { not: null },
      submittedAt: { gte: windows[0].start, lt: windows[windows.length - 1].end } },
      select: { userId: true, submittedAt: true } }),
  ]);
  const done = new Set(settled.filter(row => row.applied).map(row => `${row.userId}:${row.week}`));
  const reviewCounts = new Map<string, number>();
  for (const row of reviews) {
    const window = windows.find(period => row.submittedAt >= period.start && row.submittedAt < period.end);
    if (!window) continue;
    const key = `${row.userId}:${window.week}`;
    reviewCounts.set(key, (reviewCounts.get(key) ?? 0) + 1);
  }
  // Сначала выдаём готовые начисления всем игрокам независимо от доступности OpenDota.
  if (!prepareOnly) for (const profile of profiles) {
    const prepared = settled.filter(row => row.userId === profile.userId && !row.applied &&
      row.preparedAccountId === profile.steamAccountId && Array.isArray(row.preparedEntries));
    for (const row of prepared) {
      const window = windows.find(w => w.week === row.week);
      if (!window || window === closingWindow) continue;
      const applied = await prisma.$transaction(async tx => {
        const active = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "RatingSeason" WHERE id = ${season.id} AND "isActive" AND "finalizedAt" IS NULL FOR UPDATE`;
        if (!active.length) return false;
        const claimed = await tx.weeklyGameSettlement.updateMany({ where: {
          seasonId: season.id, userId: profile.userId, week: row.week, applied: false, preparedAccountId: profile.steamAccountId,
        }, data: { applied: true, preparedEntries: Prisma.DbNull } });
        if (!claimed.count) return false;
        await addEntries(tx, season.id, profile.userId, window, row.preparedEntries as ReturnType<typeof weeklyGameEntries>);
        return true;
      });
      if (applied) done.add(`${profile.userId}:${row.week}`);
    }
  }
  for (const profile of profiles) {
    const periods = windows.filter(window => profile.createdAt < window.end && !done.has(`${profile.userId}:${window.week}`));
    const games = periods.length && profile.steamAccountId && !profile.dotaMatchesPrivate
      ? await confirmedMatches(profile.steamAccountId, periods[0].start, prepareOnly) : null;
    const reviewPeriods = windows.filter(window => (reviewCounts.get(`${profile.userId}:${window.week}`) ?? 0) >= WEEKLY_ACTIVITY.reviews);
    if (!(games && periods.length) && !reviewPeriods.length) continue;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "RatingSeason" WHERE id = ${season.id} FOR UPDATE`;
      const current = await tx.ratingSeason.findUnique({ where: { id: season.id }, select: { isActive: true, finalizedAt: true } });
      if (!current?.isActive || current.finalizedAt) return;
      if (games) for (const window of periods) {
        const where = { seasonId_userId_week: { seasonId: season.id, userId: profile.userId, week: window.week } };
        const prior = await tx.weeklyGameSettlement.findUnique({ where });
        if (prior?.applied) continue;
        const enrolled = profile.createdAt > window.start ? { ...window, start: profile.createdAt, full: false } : window;
        const entries = weeklyGameEntries(enrolled, games);
        if (prepareOnly) {
          const data = { applied: false, preparedEntries: entries, preparedAccountId: profile.steamAccountId };
          await tx.weeklyGameSettlement.upsert({ where, create: { ...where.seasonId_userId_week, ...data }, update: data });
          continue;
        }
        if (window === closingWindow) {
          closingGames.push({ userId: profile.userId, entries });
          continue;
        }
        await addEntries(tx, season.id, profile.userId, window, entries);
        await tx.weeklyGameSettlement.upsert({ where, create: where.seasonId_userId_week,
          update: { applied: true, preparedEntries: Prisma.DbNull } });
      }
      for (const window of reviewPeriods) {
        if (closingSeasonId || prepareOnly) continue;
        await addEntries(tx, season.id, profile.userId, window, [{ code: "reviews",
          reason: `Принято не менее ${WEEKLY_ACTIVITY.reviews} разборов реплеев`, delta: WEEKLY_ACTIVITY.reviewBonus }]);
      }
    });
  }
  if (!closingSeasonId) return;
  return async (tx: Prisma.TransactionClient) => {
    if (closingWindow) for (const row of closingGames) await addEntries(tx, season.id, row.userId, closingWindow, row.entries);
    for (const window of windows) {
      const counts = await tx.weeklyReplayReview.groupBy({ by: ["userId"],
        where: { acceptedAt: { not: null }, submittedAt: { gte: window.start, lt: window.end },
          user: { role: "STUDENT", profile: { isNot: null } } },
        _count: { id: true }, having: { id: { _count: { gte: WEEKLY_ACTIVITY.reviews } } } });
      for (const { userId } of counts) await addEntries(tx, season.id, userId, window, [{ code: "reviews",
        reason: `Принято не менее ${WEEKLY_ACTIVITY.reviews} разборов реплеев`, delta: WEEKLY_ACTIVITY.reviewBonus }]);
    }
  };
}
