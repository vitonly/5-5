import type { MatchSession, Prisma } from "@prisma/client";
import { parseTeamAssignments } from "@/lib/match-lineup";
import { lockSessionPower } from "@/lib/match-power";
import { POINT_VALUES, calcMatchWinPoints } from "@/lib/points";
import { parseSecondaryRoles } from "@/lib/secondary-roles";

export type MatchWinner = "RADIANT" | "DIRE" | "DRAW";

export function matchResultLineup(session: Pick<MatchSession, "teamAssignments" | "teamAssignmentsGame2" | "lineupsGame2Confirmed">, number: number) {
  const useSecond = number >= 2 && session.teamAssignmentsGame2 && session.teamAssignmentsGame2 !== "{}";
  if (useSecond && !session.lineupsGame2Confirmed) throw new Error("Сначала утвердите состав второй карты");
  const assignments = parseTeamAssignments(useSecond ? session.teamAssignmentsGame2 : session.teamAssignments);
  const sides = {
    RADIANT: Object.keys(assignments).filter(id => assignments[id].team === "RADIANT"),
    DIRE: Object.keys(assignments).filter(id => assignments[id].team === "DIRE"),
  };
  if (sides.RADIANT.length !== 5 || sides.DIRE.length !== 5) throw new Error("Для результата нужны утверждённые составы по пять игроков");
  return { assignments, sides };
}

export async function recordMatchResult(tx: Prisma.TransactionClient, session: MatchSession, number: number,
  winner: MatchWinner, lineup?: ReturnType<typeof matchResultLineup>) {
  if (session.status !== "IN_PROGRESS") throw new Error("Сначала нажмите «Старт сессии» (все за ПК)");
  const previous = await tx.matchGame.findMany({ where: { sessionId: session.id },
    include: { participants: true }, orderBy: { gameNumber: "asc" } });
  const existing = previous.find(game => game.gameNumber === number);
  if (existing) {
    if (existing.winnerTeam !== winner) throw new Error("Победитель этой карты уже записан");
    return existing;
  }
  if (number !== previous.length + 1) throw new Error("Сначала запишите предыдущую карту");

  const { assignments, sides } = lineup ?? matchResultLineup(session, number);
  const ids = [...sides.RADIANT, ...sides.DIRE];
  const profiles = await tx.playerProfile.findMany({ where: { userId: { in: ids } }, include: { user: { select: { role: true } } } });
  const byUser = new Map(profiles.map(profile => [profile.userId, profile]));
  if (profiles.length !== ids.length) throw new Error("У всех участников должен быть профиль игрока");
  const streaks = new Map<string, number>();
  for (const game of previous) {
    for (const id of ids) {
      const won = game.participants.some(part => part.userId === id && part.won);
      streaks.set(id, won ? (streaks.get(id) ?? 0) + 1 : 0);
    }
  }
  const power = winner !== "DRAW" ? await lockSessionPower(session.id, ids, tx) : {};
  const average = (side: keyof typeof sides) => sides[side].reduce((sum, id) => sum + (power[id] ?? 0), 0) / sides[side].length;
  const season = session.seriesId ? null : await tx.ratingSeason.findFirst({ where: { isActive: true }, select: { id: true } });
  const game = await tx.matchGame.create({
    data: { sessionId: session.id, gameNumber: number, winnerTeam: winner, participants: { create: ids.map(userId => ({
      userId, team: assignments[userId].team, won: winner === assignments[userId].team,
      prevWinStreak: byUser.get(userId)!.winStreak,
    })) } },
    include: { participants: true },
  });
  for (const part of game.participants) {
    const profile = byUser.get(part.userId)!;
    const winStreak = part.won ? (streaks.get(part.userId) ?? 0) + 1 : 0;
    const configured = profile.user.role !== "ADMIN" && (part.won || winner === "DRAW");
    const award = !configured ? null : winner === "DRAW" ? { delta: POINT_VALUES.MATCH_DRAW, reason: "Ничья в 5v5" }
      : calcMatchWinPoints({ winStreak, winnerAvgRating: average(winner), loserAvgRating: average(winner === "RADIANT" ? "DIRE" : "RADIANT"),
        primaryRole: profile.primaryRole, secondaryRoles: parseSecondaryRoles(profile.secondaryRoles, profile.secondaryRole),
        position: assignments[part.userId].position });
    if (award) {
      const source = { userId: part.userId, ...award, sourceType: "MATCH_GAME", sourceId: game.id };
      if (session.seriesId) await tx.matchSeriesPoint.create({ data: { ...source, seriesId: session.seriesId } });
      else await tx.pointLog.create({ data: { ...source, seasonId: season?.id ?? null } });
      await tx.matchParticipant.update({ where: { id: part.id }, data: { pointsAwarded: award.delta } });
      part.pointsAwarded = award.delta;
    }
    await tx.playerProfile.update({ where: { userId: part.userId }, data: {
      winStreak, ...(part.won ? { wins: { increment: 1 } } : winner === "DRAW" ? {} : { losses: { increment: 1 } }),
      ...(award && !session.seriesId ? { totalPoints: { increment: award.delta } } : {}),
    } });
  }
  return game;
}
