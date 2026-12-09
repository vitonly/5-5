export type LobbyStatus = { gameNumber: number; status: string; error: string | null; dotaMatchId?: string | null };

const messages: Record<string, string> = {
  QUEUED: "Ожидает Steam-бота",
  OPEN: "Лобби открыто · ждём игроков в своих командах",
  RUNNING: "Матч идёт",
  DEMO_PENDING: "Матч завершился · ждём демку для записи результата и расчёта MVP",
  IMPORTED: "Результат записан · демка разобрана",
  ERROR: "Лобби или демка требуют проверки",
};

export function DotaLobbyStatus({ jobs }: { jobs: LobbyStatus[] }) {
  return <ul className="space-y-1 text-sm text-[var(--text-2)]">
    {jobs.map(job => <li key={job.gameNumber}>
      <b>Steam · карта {job.gameNumber}</b> · {messages[job.status] ?? job.status}
      {job.error && <span className="block text-[var(--danger)]">{job.error}</span>}
    </li>)}
  </ul>;
}
