import { HomeOverview } from "@/components/home/HomeOverview";
import { cardMvps } from "@/lib/replay";
import { withSnapshot } from "@/lib/match-power-snapshot";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import type { LastMatchCard } from "@/components/home/LastMatchCard";
import { teamDisplayName } from "@/lib/team-names";
import { seriesScoreByGame1Roster } from "@/lib/match-score";
import { hasGame2Lineup } from "@/lib/match-predictions";
import { parseJsonArray } from "@/lib/utils";
import { extractTwitchLogin } from "@/lib/twitch";
import { getActiveSeasonId, getSeasonLeaderboard } from "@/lib/points";
import { SEASON_LABELS } from "@/lib/labels";

import { getWeeklyGameLeaders } from "@/lib/progress-opendota";

export const dynamic = "force-dynamic";


export default async function HomePage() {
  const viewer = await getSessionUser();
  const seasonId = await getActiveSeasonId();

  const [weeklyGames, activeSeason, leaderboard, latestVideos, streamMaterials, lastSession] =
    await Promise.all([
      getWeeklyGameLeaders(),
      seasonId ? prisma.ratingSeason.findUnique({ where: { id: seasonId } }) : null,
      getSeasonLeaderboard(seasonId),
      prisma.learningMaterial.findMany({
        where: { type: "VIDEO" },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      prisma.learningMaterial.findMany({
        where: { type: "STREAM" },
      }),
      // Показываем последний завершённый день, даже если MVP ещё не определён
      prisma.matchSession.findFirst({
        where: { status: "COMPLETED", games: { some: {} } },
        orderBy: { date: "desc" },
        include: {
          games: { select: { gameNumber: true, winnerTeam: true }, orderBy: { gameNumber: "asc" } },
          predictions: { select: { userId: true, gameNumber: true, pick: true } },
          replays: { select: { gameNumber: true, data: true } },
          mvpVotes: { select: { nomineeId: true } },
        },
      }),
    ]);

  const profiles = await prisma.playerProfile.findMany({
    where: { userId: { in: leaderboard.map((e) => e.userId) } },
    include: { user: true },
  });
  const profileMap = Object.fromEntries(profiles.map((p) => [p.userId, p]));

  /* --- эфиры --- */
  const materialByLogin = Object.fromEntries(
    streamMaterials
      .map((m) => {
        const login = extractTwitchLogin(m.url || m.title || "");
        return login ? [login, m] : null;
      })
      .filter((e): e is [string, (typeof streamMaterials)[0]] => e !== null)
  );

  /* --- рейтинг --- */
  const players = leaderboard
    .map((e) => {
      const p = profileMap[e.userId];
      if (!p) return null;
      return {
        id: e.userId,
        firstName: e.firstName,
        lastName: e.lastName,
        username: e.username,
        photoUrl: p.user.photoUrl,
        finalRating: p.finalRating,
        primaryRole: p.primaryRole,
        wins: p.wins,
        losses: p.losses,
        totalPoints: e.totalPoints,
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  const leaders = players.filter((p) => p.totalPoints > 0).slice(0, 3);

  /* --- итоги последнего 5v5 (MVP опционален) --- */
  let lastMatch: React.ComponentProps<typeof LastMatchCard> | null = null;
  if (lastSession) {
    const radiant = parseJsonArray(lastSession.radiantPlayerIds);
    const dire = parseJsonArray(lastSession.direPlayerIds);
    const predIds = [...new Set(lastSession.predictions.map((p) => p.userId))];
    const voteNomineeIds = [...new Set(lastSession.mvpVotes.map((v) => v.nomineeId))];
    const cards = cardMvps(lastSession.replays);
    const people = await prisma.user.findMany({
      where: {
        id: {
          in: [
            ...radiant,
            ...dire,
            ...(lastSession.mvpWinnerId ? [lastSession.mvpWinnerId] : []),
            ...cards.map(m => m.userId),
            ...predIds,
            ...voteNomineeIds,
          ],
        },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        username: true,
        photoUrl: true,
        profile: { select: { finalRating: true } },
      },
    });
    const byId = Object.fromEntries(people.map((p) => [p.id, p]));
    // Сила — замороженная на день игры (lib/match-power.ts)
    const ratingById = withSnapshot(
      Object.fromEntries(people.map((p) => [p.id, p.profile?.finalRating ?? 0])),
      lastSession.powerSnapshot
    );
    const named = (ids: string[]) =>
      ids.map((id) => ({ ...byId[id], id, finalRating: ratingById[id] ?? 0 }));
    const { radiantWins, direWins } = seriesScoreByGame1Roster(lastSession, ratingById);
    const mvpId =
      lastSession.mvpResolved && lastSession.mvpWinnerId ? lastSession.mvpWinnerId : null;
    const mvp = mvpId ? byId[mvpId] ?? null : null;
    const mvpSide = mvpId
      ? radiant.includes(mvpId)
        ? "RADIANT"
        : dire.includes(mvpId)
          ? "DIRE"
          : null
      : null;

    /** Ничья за 1-е место — только когда голосование уже закрыто без победителя. */
    let mvpTied: (typeof people)[number][] | undefined;
    if (!mvp && lastSession.mvpResolved && lastSession.mvpVotes.length > 0) {
      const counts = new Map<string, number>();
      for (const v of lastSession.mvpVotes) {
        counts.set(v.nomineeId, (counts.get(v.nomineeId) ?? 0) + 1);
      }
      let best = 0;
      let leaders: string[] = [];
      for (const [id, n] of counts) {
        if (n > best) {
          best = n;
          leaders = [id];
        } else if (n === best) {
          leaders.push(id);
        }
      }
      if (best > 0 && leaders.length >= 2) {
        mvpTied = leaders
          .map((id) => byId[id])
          .filter((u): u is NonNullable<typeof u> => Boolean(u));
      }
    }

    const games = hasGame2Lineup(lastSession) ? [1, 2] : [1];
    const predUsers = [...new Set(lastSession.predictions.map((p) => p.userId))];
    const correctPredictors = predUsers
      .filter((uid) =>
        games.every((g) => {
          const pr = lastSession.predictions.find((p) => p.userId === uid && p.gameNumber === g);
          const res = lastSession.games.find((x) => x.gameNumber === g);
          return pr && res && res.winnerTeam === pr.pick;
        })
      )
      .map((id) => byId[id])
      .filter((u): u is NonNullable<typeof u> => Boolean(u));

    lastMatch = {
      sessionId: lastSession.id,
      date: lastSession.date,
      radiantName: teamDisplayName(named(radiant), "Team A"),
      direName: teamDisplayName(named(dire), "Team B"),
      radiantWins,
      direWins,
      mvp,
      mvpTeamWon:
        mvp && mvpSide && radiantWins !== direWins
          ? (mvpSide === "RADIANT") === radiantWins > direWins
          : null,
      mvpTied,
      cards: cards.flatMap(m => byId[m.userId] ? [{ game: m.game, player: byId[m.userId] }] : []),
      correctPredictors,
    };
  }

  const seasonTitle = activeSeason ? `${SEASON_LABELS[activeSeason.name]} ${activeSeason.year}` : null;

  return (
    <HomeOverview
      weeklyGames={weeklyGames}
      viewer={viewer}
      seasonTitle={seasonTitle}
      leaders={leaders}
      lastMatch={lastMatch}
      latestVideos={latestVideos}
      materialByLogin={materialByLogin}
    />
  );
}
