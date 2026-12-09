import { notFound } from "next/navigation";
import { WeeklyReplayReviews } from "@/components/WeeklyReplayReviews";

export default async function WeeklyActivityPreview({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  if (process.env.NODE_ENV !== "development" || process.env.STARTDOTA_LOCAL_PREVIEW !== "1") notFound();
  const coach = (await searchParams).role === "coach";
  return <main className="page-shell py-6">
    <p className="text-sm text-[var(--text-2)]">Локальный предпросмотр · тестовые данные</p>
    <WeeklyReplayReviews coach={coach} enabled preview reviews={coach ? [{
      id: "sample", matchId: "9108977906", author: "Mirage", takeaway: "Перед выходом на Рошана проверю, где находится мидер соперника.",
      status: "pending",
    }] : []} />
  </main>;
}
