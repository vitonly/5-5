import { parseAppDateTime } from "@/lib/utils";

export const WEEKLY_ACTIVITY = {
  activeDay: 0.1, inactiveDay: -0.1, minimumGames: 20, metMinimum: 0.5, missedMinimum: -0.5,
  soloGames: 100, soloBonus: 1, partyGames: 20, partyBonus: 0.2, reviews: 5, reviewBonus: 0.5,
};

const dayMs = 86_400_000;
const moscowOffset = 3 * 3_600_000;
export const weeklyDay = (date: Date) => new Date(date.getTime() + moscowOffset).toISOString().slice(0, 10);

export type ActivityWindow = { week: string; start: Date; end: Date; full: boolean };

export function weeklyActivityWindows(start: Date, cutoff: Date, includePartialEnd = false): ActivityWindow[] {
  const day = parseAppDateTime(weeklyDay(start)).getTime();
  const weekday = new Date(day + moscowOffset).getUTCDay();
  const monday = day - ((weekday + 6) % 7) * dayMs;
  const windows: ActivityWindow[] = [];
  for (let cursor = monday; cursor < cutoff.getTime(); cursor += 7 * dayMs) {
    const next = cursor + 7 * dayMs;
    if (next > cutoff.getTime() && !includePartialEnd) break;
    const from = new Date(Math.max(cursor, start.getTime()));
    const end = new Date(Math.min(next, cutoff.getTime()));
    if (from < end) windows.push({ week: weeklyDay(new Date(cursor)), start: from, end,
      full: from.getTime() === cursor && end.getTime() === next });
  }
  return windows;
}

type ActivityMatch = { match_id: number; start_time: number; lobby_type?: number; party_size?: number | null };

export function weeklyGameEntries(window: ActivityWindow, matches: ActivityMatch[]) {
  const config = WEEKLY_ACTIVITY;
  const games = [...new Map(matches.filter(match => match.lobby_type === 7 &&
    match.start_time * 1000 >= window.start.getTime() && match.start_time * 1000 < window.end.getTime())
    .map(match => [match.match_id, match])).values()];
  const days = new Set(games.map(match => weeklyDay(new Date(match.start_time * 1000)))).size;
  const solo = games.filter(match => match.party_size === 1).length;
  const party = games.filter(match => typeof match.party_size === "number" && match.party_size > 1).length;
  const round = (delta: number) => Number(delta.toFixed(1));
  return [
    { code: "days-played", reason: `Дни с рейтинговыми играми: ${days}`, delta: round(days * config.activeDay) },
    { code: "days-missed", reason: `Дни без рейтинговых игр: ${7 - days}`, delta: window.full ? round((7 - days) * config.inactiveDay) : 0 },
    { code: "ranked", reason: `Рейтинговые игры: ${games.length} из ${config.minimumGames}`, delta: games.length >= config.minimumGames
      ? config.metMinimum : window.full ? config.missedMinimum : 0 },
    { code: "solo", reason: `Подтверждённые соло-игры: ${solo}`, delta: solo >= config.soloGames ? config.soloBonus : 0 },
    { code: "party", reason: `Подтверждённые игры в пати: ${party}`, delta: party >= config.partyGames ? config.partyBonus : 0 },
  ];
}

export function replayMatchId(input: string) {
  const value = input.trim();
  return (/^(\d{6,16})$/.exec(value) ??
    /^https:\/\/(?:www\.)?(?:opendota\.com|dotabuff\.com)\/matches\/(\d{6,16})(?:[/?#].*)?$/i.exec(value))?.[1] ?? null;
}
