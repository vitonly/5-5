import type { Prisma } from "@prisma/client";

export const CARD_MVP_SOURCE = "MATCH_CARD_MVP";

export async function lockReplaySession(tx: Prisma.TransactionClient, sessionId: string) {
  await tx.$queryRaw`SELECT id FROM "MatchSession" WHERE id = ${sessionId} FOR UPDATE`;
}

export async function updateCardAward(tx: Prisma.TransactionClient, replayId: string,
  seriesId: string | null, winnerId: string | null, gameNumber: number, delta: number) {
  const source = { sourceType: CARD_MVP_SOURCE, sourceId: replayId };
  const [school, series] = await Promise.all([
    tx.pointLog.findMany({ where: source }),
    tx.matchSeriesPoint.findMany({ where: source }),
  ]);
  const previous = [...school, ...series];
  if (winnerId && previous.length === 1 && previous[0].userId === winnerId &&
      previous[0].delta === delta && (seriesId ? series[0]?.seriesId === seriesId : school.length === 1)) return;
  for (const log of school) {
    await tx.playerProfile.update({ where: { userId: log.userId }, data: { totalPoints: { decrement: log.delta } } });
  }
  await tx.pointLog.deleteMany({ where: source });
  await tx.matchSeriesPoint.deleteMany({ where: source });
  if (!winnerId) return;
  const award = { ...source, userId: winnerId, delta, reason: `MVP карты ${gameNumber} 5v5` };
  if (seriesId) {
    await tx.matchSeriesPoint.create({ data: { ...award, seriesId } });
  } else {
    const season = await tx.ratingSeason.findFirst({ where: { isActive: true }, select: { id: true } });
    await tx.pointLog.create({ data: { ...award, seasonId: school[0]?.seasonId ?? season?.id ?? null } });
    await tx.playerProfile.update({ where: { userId: winnerId }, data: { totalPoints: { increment: delta } } });
  }
}

export async function removeCardReplay(tx: Prisma.TransactionClient, sessionId: string, gameNumber: number) {
  await lockReplaySession(tx, sessionId);
  const where = { sessionId_gameNumber: { sessionId, gameNumber } };
  const replay = await tx.matchReplay.findUnique({ where, select: { id: true } });
  if (!replay) return;
  await updateCardAward(tx, replay.id, null, null, gameNumber, 0);
  await tx.matchReplay.delete({ where });
}

