export const mvpWeights = {
  heroDamage: 20,
  towerDamage: 10,
  kda: 20,
  participation: 10,
  allyHealing: 10,
  controlSeconds: 10,
  visionSeconds: 10,
  saves: 10,
} as const;

type Metric = keyof typeof mvpWeights;
const metrics = Object.keys(mvpWeights) as Metric[];
export type MvpInput = Record<string, unknown>;
const required = ["accountId", "kills", "deaths", "assists", "heroDamage", "towerDamage",
  "allyHealing", "controlSeconds", "visionSeconds", "saves"] as const;

function hasValue(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function completePlayer(player: MvpInput): player is MvpInput & Record<(typeof required)[number], number> {
  return required.every(key => hasValue(player[key]));
}

export function missingCardMvpFields(players: MvpInput[]) {
  return required.filter(key => players.some(player => !hasValue(player[key])));
}

/** Read the raw fields before replay UI normalization replaces missing values with zero. */
export function rankCardMvp(raw: MvpInput[]) {
  if (raw.length !== 10 || !raw.every(completePlayer)) return null;
  const radiant = raw.filter(p => p.team === "RADIANT");
  const dire = raw.filter(p => p.team === "DIRE");
  if (radiant.length !== 5 || dire.length !== 5 || new Set(raw.map(p => p.accountId)).size !== 10) return null;
  const radiantKills = radiant.reduce((sum, p) => sum + p.kills, 0);
  const direKills = dire.reduce((sum, p) => sum + p.kills, 0);
  const rows = raw.map(p => {
    const involved = p.kills + p.assists;
    const teamKills = p.team === "RADIANT" ? radiantKills : direKills;
    const values: Record<Metric, number> = {
      heroDamage: p.heroDamage,
      towerDamage: p.towerDamage,
      kda: involved / Math.max(1, p.deaths),
      participation: teamKills ? involved / teamKills : 0,
      allyHealing: p.allyHealing,
      controlSeconds: p.controlSeconds,
      visionSeconds: p.visionSeconds,
      saves: p.saves,
    };
    return { accountId: p.accountId, values };
  });
  const maxima = Object.fromEntries(metrics.map(key => [key, Math.max(...rows.map(r => r.values[key]))]));
  return rows.map(row => {
    const contributions = Object.fromEntries(metrics.map(key => [
      key, maxima[key] ? mvpWeights[key] * row.values[key] / maxima[key] : 0,
    ]));
    const score = Object.values(contributions).reduce((sum, points) => sum + points, 0);
    return { ...row, contributions, score };
  }).sort((a, b) =>
    b.score - a.score || b.values.participation - a.values.participation
  );
}

export type MvpRanking = NonNullable<ReturnType<typeof rankCardMvp>>;

export function cardMvpLeaders(ranking: MvpRanking) {
  const first = ranking[0];
  return ranking.filter(row => row.score === first.score && row.values.participation === first.values.participation);
}

export function decideCardMvp(ranking: MvpRanking, users: Map<number, string>, previousChoice?: string | null) {
  const leaders = cardMvpLeaders(ranking);
  const ids = leaders.map(p => users.get(p.accountId)).filter((id): id is string => !!id);
  const tiedUserIds = ids.length === leaders.length && ids.length > 1 ? ids : [];
  const coachChoice = previousChoice && tiedUserIds.includes(previousChoice) ? previousChoice : null;
  return { tiedUserIds, coachChoice, winnerId: leaders.length === 1 ? ids[0] ?? null : coachChoice };
}
