import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { seasonPlayerIds } from "@/lib/season-participants";
import { VotingClient } from "@/components/VotingClient";
import { AspectVotingClient } from "@/components/AspectVotingClient";
import { parseAspectScores } from "@/lib/rating-aspects";
import { SEASON_LABELS } from "@/lib/labels";
import { MatchNav } from "@/components/MatchNav";
import { PageHeader } from "@/components/ui/page-header";
import { getVotingSeason } from "@/lib/seasons";
import { publicUserSelect } from "@/lib/public-user";
import { mainVoteOpen, openVoteTargets } from "@/lib/season-vote-window";
import { parseParticipantIds } from "@/lib/season-participant-ids";

export const metadata = { title: "Голосование" };

export const dynamic = "force-dynamic";

export default async function VotePage() {
  const user = await getSessionUser();
  if (!user) return null;

  const votingSeason = await getVotingSeason();
  const openSeason =
    votingSeason && (mainVoteOpen(votingSeason) || (votingSeason.skillVotingVersion === 2 &&
      openVoteTargets(votingSeason, parseParticipantIds(votingSeason.participantIds)).length > 0))
      ? await prisma.ratingSeason.findUnique({
          where: { id: votingSeason.id },
          // Только свои голоса: чужие оценки и данные аккаунтов на клиент не уходят
          include: {
            peerRatings: { where: { raterId: user.id } },
            vibeVotes: { where: { voterId: user.id } },
          },
        })
      : null;

  // Оценивают только участников голосования: выбранных тренером учеников (или всех) и самого тренера
  const playerIds = openSeason ? await seasonPlayerIds(openSeason) : [];
  const targets = openSeason ? openVoteTargets(openSeason, playerIds) : [];
  const students = await prisma.user.findMany({
    where: { id: { in: targets } },
    select: publicUserSelect,
    orderBy: { firstName: "asc" },
  });
  const notParticipant = Boolean(openSeason) && !playerIds.includes(user.id) && !(openSeason?.skillVotingVersion === 2 && user.role === "ADMIN");

  return (
    <div>
      <PageHeader eyebrow="Каждую субботу" title="Субботние 5v5" className="mb-5 min-[720px]:mb-6" />
      <MatchNav />
      {notParticipant ? (
        <div className="surface-card p-5 text-sm text-[var(--text-2)]">
          В этом голосовании вы не участвуете — тренер выбрал другую группу.
        </div>
      ) : openSeason?.skillVotingVersion === 2 ? (
        <AspectVotingClient key={openSeason.id} seasonId={openSeason.id} seasonLabel={`${SEASON_LABELS[openSeason.name]} ${openSeason.year}${openSeason.name === "WINTER" ? `/${String(openSeason.year + 1).slice(-2)}` : ""}`}
          lateOnly={!mainVoteOpen(openSeason)}
          students={students.filter(student => student.id !== user.id)}
          initial={Object.fromEntries(openSeason.peerRatings.flatMap(row => {
            const aspects = parseAspectScores(row.aspectScores);
            const vibe = openSeason.vibeVotes.find(vote => vote.targetId === row.targetId)?.value;
            return aspects ? [[row.targetId, { aspects, vibe }]] : [];
          }))} />
      ) : (
        <VotingClient openSeason={openSeason} students={students} currentUserId={user.id} />
      )}
    </div>
  );
}
