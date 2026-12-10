/* Список сыгранных матчей 5v5 в профиле: цветная строка (победа/поражение) со ссылкой на матч */
import Link from "next/link";
import { DotaImg } from "@/components/match/DotaImg";
import { heroInfo, type ReplayData } from "@/lib/replay";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { POSITION_LABELS } from "@/lib/labels";
import { formatPoints } from "@/lib/points";
import { formatShortDate } from "@/lib/format";
import { parseTeamAssignments } from "@/lib/match-lineup";
import { sideFallback, teamDisplayName, type SideCode } from "@/lib/team-names";

export type MatchHistoryEntry = {
  gameId: string;
  sessionId: string;
  gameNumber: number;
  sessionDate: Date | string;
  team: string;
  teamLabel: string;
  winnerTeam: string;
  won: boolean;
  pointsAwarded: number;
  position: number | null;
  /** Из демки (если загружена) */
  heroId: number | null;
  kda: { k: number; d: number; a: number } | null;
};

export type MatchHistoryPlayer = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  finalRating?: number | null;
};

export function MatchHistory({
  entries,
  title = "История матчей 5v5",
  limit,
}: {
  entries: MatchHistoryEntry[];
  title?: string;
  /** Сколько матчей показать сразу; остальные прячутся под «Показать ещё» */
  limit?: number;
}) {
  if (entries.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{title}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-[var(--text-3)]">Пока нет сыгранных игр</p>
        </CardContent>
      </Card>
    );
  }

  const shown = limit ? entries.slice(0, limit) : entries;
  const hidden = limit ? entries.slice(limit) : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {/* на компьютере — два столбика, на телефоне — один */}
        <div className="grid gap-2 min-[900px]:grid-cols-2">{shown.map(renderRow)}</div>
        {hidden.length > 0 && (
          <details className="group">
            <summary className="press inline-flex min-h-[40px] cursor-pointer list-none items-center rounded-[var(--radius-control)] px-3 text-sm font-medium text-[var(--text-2)] hover:text-[var(--text)] group-open:hidden [&::-webkit-details-marker]:hidden">
              Показать ещё {hidden.length}
            </summary>
            <div className="grid gap-2 min-[900px]:grid-cols-2">{hidden.map(renderRow)}</div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

/** Одна строка списка: цвет — итог матча, нажатие открывает матч */
function renderRow(e: MatchHistoryEntry) {
  const result =
    e.winnerTeam === "DRAW" ? "Ничья" : e.won ? "Победа" : "Поражение";
  // цвет строки заменяет слово «Победа» / «Поражение»
  const tone =
    e.winnerTeam === "DRAW"
      ? "border-[var(--border)] bg-[var(--surface)]"
      : e.won
        ? "border-[var(--success-border)] bg-[var(--success-bg)]"
        : "border-[var(--danger-border)] bg-[var(--danger-bg)]";
  return (
    <Link
      key={e.gameId}
      href={`/match?open=${e.sessionId}&game=${e.gameNumber}#m-${e.sessionId}`}
      title={`${result} — открыть матч`}
      className={`press flex min-w-0 items-center justify-between gap-3 rounded-[var(--radius-control)] border px-3 py-2.5 text-sm transition hover:brightness-[0.97] ${tone}`}
    >
      {e.heroId != null && (
        <DotaImg
          src={heroInfo(e.heroId).img}
          alt={heroInfo(e.heroId).name}
          className="h-[30px] w-[52px] shrink-0 rounded-[5px] object-cover"
        />
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-medium text-[var(--text)]">
          {formatShortDate(e.sessionDate)} · игра {e.gameNumber}
        </p>
        <p className="text-xs text-[var(--text-3)]">
          {e.teamLabel}
          {e.position != null && (
            <> · {POSITION_LABELS[e.position] ?? `поз. ${e.position}`}</>
          )}
          {e.heroId != null && <> · {heroInfo(e.heroId).name}</>}
          {e.kda && (
            <span className="font-mono-num">
              {" "}
              · {e.kda.k}/{e.kda.d}/{e.kda.a}
            </span>
          )}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="sr-only">{result}</span>
        <span
          className={`font-mono-num text-sm font-bold ${
            e.pointsAwarded > 0
              ? "text-[var(--success)]"
              : e.pointsAwarded < 0
                ? "text-[var(--danger)]"
                : "text-[var(--text-3)]"
          }`}
        >
          {e.pointsAwarded > 0 ? "+" : ""}
          {formatPoints(e.pointsAwarded)}
        </span>
      </div>
    </Link>
  );
}

export function buildMatchHistoryEntries(
  userId: string,
  participations: {
    won: boolean;
    pointsAwarded: number;
    team: string;
    game: {
      id: string;
      gameNumber: number;
      winnerTeam: string;
      session: {
        id: string;
        date: Date;
        teamAssignments: string;
        teamAssignmentsGame2?: string | null;
        replays?: { gameNumber: number; data: unknown }[];
      };
    };
  }[],
  playersById: Record<string, MatchHistoryPlayer> = {},
): MatchHistoryEntry[] {
  return participations
    .map((p) => {
      const useGame2 =
        p.game.gameNumber >= 2 &&
        Boolean(
          p.game.session.teamAssignmentsGame2 &&
          p.game.session.teamAssignmentsGame2 !== "{}",
        );
      const assignments = parseTeamAssignments(
        useGame2
          ? p.game.session.teamAssignmentsGame2!
          : p.game.session.teamAssignments,
      );
      const position = assignments[userId]?.position ?? null;
      const side = (p.team === "DIRE" ? "DIRE" : "RADIANT") as SideCode;
      const teammates = Object.entries(assignments)
        .filter(([, a]) => a.team === side)
        .map(([id]) => ({
          id,
          firstName: playersById[id]?.firstName,
          lastName: playersById[id]?.lastName,
          username: playersById[id]?.username,
          finalRating: playersById[id]?.finalRating ?? 0,
        }));
      const replay = p.game.session.replays?.find(
        (r) => r.gameNumber === p.game.gameNumber,
      );
      const me = replay
        ? ((replay.data as ReplayData | null)?.players ?? []).find(
            (x) => x.userId === userId,
          )
        : undefined;
      return {
        gameId: p.game.id,
        sessionId: p.game.session.id,
        gameNumber: p.game.gameNumber,
        sessionDate: p.game.session.date,
        team: p.team,
        teamLabel: teamDisplayName(teammates, sideFallback(side)),
        winnerTeam: p.game.winnerTeam,
        won: p.won,
        pointsAwarded: p.pointsAwarded,
        position,
        heroId: me?.heroId ?? null,
        kda: me ? { k: me.kills, d: me.deaths, a: me.assists } : null,
      };
    })
    .sort((a, b) => {
      const da = new Date(a.sessionDate).getTime();
      const db = new Date(b.sessionDate).getTime();
      if (db !== da) return db - da;
      return b.gameNumber - a.gameNumber;
    });
}
