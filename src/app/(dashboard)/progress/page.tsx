import { getSessionUser } from "@/lib/session";
import { ProgressClient } from "@/components/ProgressClient";
import { WeeklyReplayReviews } from "@/components/WeeklyReplayReviews";
import { prisma } from "@/lib/db";
import { displayName } from "@/lib/utils";

export const metadata = { title: "Прогресс" };

export const dynamic = "force-dynamic";

export default async function ProgressPage() {
  const user = await getSessionUser();
  if (!user) return null;
  const coach = user.role === "ADMIN";
  const season = await prisma.ratingSeason.findFirst({ where: { isActive: true },
    select: { id: true, weeklyActivityStartsAt: true } });
  const reviews = coach && !season?.weeklyActivityStartsAt ? [] : await prisma.weeklyReplayReview.findMany({
    where: coach ? { submittedAt: { gte: season?.weeklyActivityStartsAt ?? undefined }, acceptedAt: null, declinedAt: null }
      : { userId: user.id },
    orderBy: { submittedAt: coach ? "asc" : "desc" },
    ...(coach ? {} : { take: 50 }),
    include: { user: { select: { firstName: true, lastName: true, username: true } } },
  });

  return (
    <div>
      <h1 className="mb-2">Мой прогресс</h1>
      <p className="mb-6 text-sm text-[var(--text-3)]">
        Игры загружаются из OpenDota. Тренер видит дневник и проверяет отправленные разборы.
      </p>
      <WeeklyReplayReviews coach={coach} enabled={Boolean(season?.weeklyActivityStartsAt)}
        reviews={reviews.map(row => ({ id: row.id, matchId: row.matchId, takeaway: row.takeaway,
          author: coach ? displayName(row.user) : undefined,
          status: row.acceptedAt ? "accepted" : row.declinedAt ? "declined" : "pending" }))} />
      {user.role === "STUDENT" ? (
        <ProgressClient />
      ) : (
        <p className="text-sm text-[var(--text-3)]">
          Дневник заполняют ученики. Откройте карточку игрока, чтобы посмотреть его записи.
        </p>
      )}
    </div>
  );
}
