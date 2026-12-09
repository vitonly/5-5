import { ViewTransition } from "react";
import { redirect } from "next/navigation";
import { getImpersonatorId, getSessionUser } from "@/lib/session";
import { checkAchievementsThrottled, getUnseenAchievements, type UnlockedAchievement } from "@/lib/achievements";
import { AchievementCelebration } from "@/components/achievements/AchievementCelebration";
import { Navbar } from "@/components/Navbar";
import { VoiceDock } from "@/components/voice/VoiceDock";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { parseParticipantIds, seasonPlayerIds } from "@/lib/season-participants";
import { missingVoteTargets } from "@/lib/season-vote-notices";
import { openVoteTargets } from "@/lib/season-vote-window";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.pdConsentAt) redirect("/consent");

  // Ачивки: проверка не чаще раза в 2 минуты + окно с конфетти для новых
  let unseen: UnlockedAchievement[] = [];
  let pendingVotes = 0;
  if (user.role === "STUDENT") {
    await checkAchievementsThrottled(user.id);
    if (!(await getImpersonatorId())) unseen = await getUnseenAchievements(user.id).catch(() => []);
    const season = await prisma.ratingSeason.findFirst({
      where: { isActive: true, skillVotingVersion: 2 },
      select: { participantIds: true, skillVotingVersion: true, status: true, votingClosesAt: true, lateVoteDeadlines: true,
        peerRatings: { where: { raterId: user.id }, select: { targetId: true } },
        vibeVotes: { where: { voterId: user.id }, select: { targetId: true } } },
    });
    if (season && parseParticipantIds(season.participantIds).includes(user.id)) {
      const ids = openVoteTargets(season, await seasonPlayerIds(season));
      pendingVotes = missingVoteTargets(user.id, ids, season.peerRatings, season.vibeVotes).length;
    }
  }

  return (
    <>
      <Navbar />
      <main className="rise-in page-shell py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] min-[720px]:py-10 min-[720px]:pb-10">
        {pendingVotes > 0 && <Link href="/match/vote" className="surface-card mb-4 flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          <span><b>Голосование за силу</b> · Осталось оценить игроков: {pendingVotes}</span>
          <span className="underline">Перейти к голосованию</span>
        </Link>}
        <ViewTransition>{children}</ViewTransition>
      </main>
      <VoiceDock role={user.role} myId={user.id} />
      {unseen.length > 0 && <AchievementCelebration items={unseen} />}
    </>
  );
}
