import { prisma } from "@/lib/db";
import { parseParticipantIds } from "@/lib/season-participant-ids";
import { mainVoteOpen } from "@/lib/season-vote-window";
import type { Prisma, RatingSeason } from "@prisma/client";

export { parseParticipantIds };

export function canAddGroupMembers(season: RatingSeason) {
  return season.isActive && !season.finalizedAt &&
    Boolean(season.votingGroupId) && mainVoteOpen(season);
}

export async function addGroupMembersToOpenVote(tx: Prisma.TransactionClient, seasonId: string) {
  await tx.$queryRaw`SELECT id FROM "RatingSeason" WHERE id = ${seasonId} FOR UPDATE`;
  const season = await tx.ratingSeason.findUnique({ where: { id: seasonId } });
  if (!season || !canAddGroupMembers(season) || !season.votingGroupId) return season;

  const participantIds = parseParticipantIds(season.participantIds);
  // В старом формате пустой список уже включает всех учеников.
  if (season.skillVotingVersion === 1 && !participantIds.length) return season;
  const newcomers = await tx.user.findMany({
    where: {
      id: { notIn: participantIds },
      role: "STUDENT",
      studentGroups: { some: { id: season.votingGroupId } },
    },
    select: { id: true },
  });
  if (!newcomers.length || !mainVoteOpen(season)) return season;

  return tx.ratingSeason.update({
    where: { id: seasonId },
    data: { participantIds: JSON.stringify([...participantIds, ...newcomers.map(({ id }) => id)]) },
  });
}

/**
 * Участники сезонного голосования.
 * Тренер может выбрать, кто голосует и кого оценивают (группой или поштучно), —
 * чтобы ученикам не попадались ребята, с которыми они не играют.
 * Пустой список — участвуют все ученики (как было раньше). Тренер участвует всегда.
 */

/** id всех участников голосования сезона: выбранные ученики (или все) + тренеры */
export async function seasonPlayerIds(season: { participantIds: string; skillVotingVersion?: number }): Promise<string[]> {
  const only = parseParticipantIds(season.participantIds);
  const users = await prisma.user.findMany({
    where: season.skillVotingVersion === 2
      ? { role: { in: ["STUDENT", "ADMIN"] }, id: { in: only } }
      : only.length
      ? { OR: [{ role: "ADMIN" }, { role: "STUDENT", id: { in: only } }] }
      : { role: { in: ["STUDENT", "ADMIN"] } },
    select: { id: true },
  });
  return users.map((u) => u.id);
}
