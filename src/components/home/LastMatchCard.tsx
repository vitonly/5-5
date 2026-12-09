import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Avatar } from "@/components/home/Avatar";
import { formatShortDate } from "@/lib/format";
import { cn, displayName } from "@/lib/utils";

type Person = { id: string; firstName: string; lastName?: string | null; username?: string | null; photoUrl?: string | null };

export function LastMatchCard({
  date,
  radiantName,
  direName,
  radiantWins,
  direWins,
  mvp,
  mvpTeamWon,
  mvpTied,
  cards,
  sessionId,
  correctPredictors,
  href,
}: {
  date: Date;
  radiantName: string;
  direName: string;
  radiantWins: number;
  direWins: number;
  mvp: Person | null;
  cards?: { game: number; player: Person }[];
  mvpTeamWon: boolean | null;
  mvpTied?: Person[];
  sessionId?: string;
  correctPredictors?: Person[];
  href?: string;
}) {
  const votedMvp = mvp ? displayName(mvp) : mvpTied?.map(displayName).join(", ");

  return (
    <Link
      href={href ?? (sessionId ? `/match?open=${sessionId}#m-${sessionId}` : "/match")}
      className="group block overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-card transition-colors hover:border-[var(--points-border)]"
    >
      <div className="border-b border-border bg-surface-muted px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
          <time dateTime={date.toISOString()} className="text-text-2">{formatShortDate(date)}</time>
          <span className="inline-flex items-center gap-1.5 font-semibold text-points-ink group-hover:underline">
            Итоги дня <ArrowUpRight size={15} aria-hidden="true" />
          </span>
        </div>

        <div className="my-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5 sm:my-6 sm:gap-5">
          <p className={cn("border-l-2 border-success pl-2 text-sm font-semibold [overflow-wrap:anywhere] sm:pl-3 sm:text-base", radiantWins < direWins && "text-text-2")}>
            {radiantName}
          </p>
          <p className="whitespace-nowrap font-mono text-[clamp(1.75rem,5vw,3.25rem)] font-semibold leading-none">
            {radiantWins}<span className="px-1 text-text-3 sm:px-2">:</span>{direWins}
          </p>
          <p className={cn("border-r-2 border-danger pr-2 text-right text-sm font-semibold [overflow-wrap:anywhere] sm:pr-3 sm:text-base", direWins < radiantWins && "text-text-2")}>
            {direName}
          </p>
        </div>
      </div>

      <dl className="divide-y divide-border-soft px-4 sm:px-6">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-center gap-2 py-3">
          <dt className="text-sm text-text-2">MVP по голосам</dt>
          <dd className="flex items-center justify-end gap-2 text-right text-sm">
            {(mvp ? [mvp] : mvpTied ?? []).map(player => <Avatar key={player.id} photoUrl={player.photoUrl} firstName={player.firstName} lastName={player.lastName} size={28} />)}
            <span className={cn("min-w-0 [overflow-wrap:anywhere]", votedMvp ? "font-semibold" : "text-text-2")}>
              {votedMvp || "Пока не объявлен"}
              {mvpTeamWon && <span className="block text-xs font-normal text-text-2">Команда победила</span>}
            </span>
          </dd>
        </div>

        {cards?.map(({ game, player }) => (
          <div key={game} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-center gap-2 py-3 text-sm">
            <dt className="text-text-2">MVP карты {game} по статистике</dt>
            <dd className="flex items-center justify-end gap-2 text-right font-semibold [overflow-wrap:anywhere]">
              <Avatar photoUrl={player.photoUrl} firstName={player.firstName} lastName={player.lastName} size={36} />
              {displayName(player)}
            </dd>
          </div>
        ))}

        {correctPredictors && correctPredictors.length > 0 && (
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-center gap-2 py-3 text-sm">
            <dt className="text-text-2">Угадали все игры</dt>
            <dd className="text-right [overflow-wrap:anywhere]">{correctPredictors.map(displayName).join(", ")}</dd>
          </div>
        )}
      </dl>
    </Link>
  );
}
