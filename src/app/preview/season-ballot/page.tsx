import { notFound } from "next/navigation";
import { AspectVotingClient } from "@/components/AspectVotingClient";

export default async function SeasonBallotPreview({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV !== "development" || process.env.STARTDOTA_LOCAL_PREVIEW !== "1") notFound();

  const view = (await searchParams).view;
  const lateOnly = view === "newcomer";
  const students = (lateOnly ? ["Новый игрок"] : ["Mirage", "Northwind", "Kite", "Тренер"]).map(name => ({
    id: name, firstName: name, lastName: null, username: null, photoUrl: null, role: "STUDENT" as const,
  }));

  return (
    <main className="page-shell space-y-5 py-6 min-[720px]:py-10">
      <p className="text-sm font-medium text-text-2">Локальный предпросмотр · тестовые данные</p>
      <AspectVotingClient seasonId="sample" seasonLabel="Зима 2026/27" students={students} initial={{}} preview lateOnly={lateOnly} />
    </main>
  );
}
