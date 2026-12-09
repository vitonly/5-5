import { prisma } from "@/lib/db";
import { PLAYER_ROLES } from "@/lib/coach";
import { PageHeader } from "@/components/ui/page-header";
import { AdminSeasonsClient } from "@/components/AdminSeasonsClient";
import { getVotingSeason, migrateLegacySeasonDeadlines } from "@/lib/seasons";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Сезоны · Админка" };

export default async function AdminSeasonsPage() {
  const admin = await requireAdmin();
  await migrateLegacySeasonDeadlines();
  await getVotingSeason();

  const [seasons, students, groups] = await Promise.all([
    prisma.ratingSeason.findMany({
      omit: { finalSnapshot: true },
      include: {
        peerRatings: { include: { rater: true, target: true } },
        vibeVotes: { include: { voter: true, target: true } },
        pointLogs: true,
      },
      orderBy: [{ year: "desc" }, { name: "desc" }],
    }),
    prisma.user.findMany({
      where: { role: { in: PLAYER_ROLES } },   // тренера тоже оценивают
      include: { profile: true, studentGroups: { select: { id: true } } },
      orderBy: { firstName: "asc" },
    }),
    prisma.studentGroup.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  return (
    <div>
      <PageHeader eyebrow="Панель тренера" title="Сезоны" description="Голосование за силу и тильт, дедлайны и закрытие сезона." />
      <AdminSeasonsClient seasons={seasons} students={students} groups={groups} adminId={admin.id} />
    </div>
  );
}
