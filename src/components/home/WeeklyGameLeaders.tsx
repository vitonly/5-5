"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { playerProfilePath } from "@/lib/utils";

type Week = { label: string; players: { id: string; name: string; games: number }[] };

export function WeeklyGameLeaders({ week, preview }: { week: Week; preview?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 600_000);
    return () => window.clearInterval(timer);
  }, [router]);

  return (
    <section className="surface-card min-w-0 overflow-hidden" aria-labelledby="weekly-games">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b border-border bg-surface-muted px-4 py-3 sm:px-6">
        <div>
          <p className="eyebrow text-points-ink">Топ-5 · рейтинговые игры</p>
          <h2 id="weekly-games" className="text-xl">Игры за неделю</h2>
        </div>
        <span className="text-sm text-text-2">{week.label}</span>
      </header>
      {week.players.length ? <ol className="divide-y divide-border-soft px-4 sm:px-6">
        {week.players.map((player, index) => (
          <li key={player.id}>
            <Link href={preview ? `/preview?view=profile&id=${player.id}` : playerProfilePath(player.id)}
              className="flex min-h-11 items-center gap-3 rounded-sm py-1 hover:bg-surface-muted">
              <span className="w-6 shrink-0 text-center font-mono-num text-sm font-bold text-text-2">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{player.name}</span>
              <span className="font-mono-num font-bold text-points-ink">{player.games}</span>
            </Link>
          </li>
        ))}
      </ol> : <p className="p-4 text-sm text-text-2">За эту неделю ещё нет записанных игр.</p>}
    </section>
  );
}
