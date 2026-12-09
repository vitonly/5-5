import { notFound } from "next/navigation";
import { DotaLobbyStatus } from "@/components/match/DotaLobbyStatus";

export default function SteamLobbyPreview() {
  if (process.env.NODE_ENV !== "development" || process.env.STARTDOTA_LOCAL_PREVIEW !== "1") notFound();
  return <main className="page-shell space-y-4 py-6">
    <h1 className="text-xl font-semibold">Лобби 5×5</h1>
    <p className="text-sm text-[var(--text-2)]">Локальный предпросмотр · тестовые данные</p>
    <section className="surface-card p-4">
      <DotaLobbyStatus jobs={[
        { gameNumber: 1, status: "IMPORTED", error: null },
        { gameNumber: 2, status: "OPEN", error: null },
      ]} />
    </section>
  </main>;
}
