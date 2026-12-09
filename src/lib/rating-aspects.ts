export const SKILL_ASPECTS = [
  { id: "micro", label: "Микро", weight: 8, question: "Как игрок управляет героем и исполняет действия в драке?" },
  { id: "macro", label: "Макро", weight: 8, question: "Как игрок читает карту, выбирает цели и управляет темпом игры?" },
  { id: "communication", label: "Коммуникация", weight: 4, question: "Насколько понятно и вовремя игрок передаёт команде информацию?" },
  { id: "calls", label: "Коллы", weight: 4, question: "Насколько хорошо игрок предлагает план и координирует действия команды?" },
  { id: "draft", label: "Драфт", weight: 3, question: "Как игрок подбирает героев под роли, соперника и план команды?" },
  { id: "responsibility", label: "Ответственность", weight: 3, question: "Как игрок принимает решение в трудный момент и доводит его до действия?" },
] as const;

export const MIN_ASPECT_PEER_VOTES = 3;
export const MAX_ASPECT_SCORE = 5;
export type SkillAspect = typeof SKILL_ASPECTS[number]["id"];
export type AspectScores = Record<SkillAspect, number | null>;

export function parseAspectScores(value: unknown): AspectScores | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).length !== SKILL_ASPECTS.length) return null;
  const result = {} as AspectScores;
  for (const { id } of SKILL_ASPECTS) {
    if (!Object.hasOwn(fields, id)) return null;
    const response = fields[id];
    if (response !== null && (typeof response !== "number" || !Number.isInteger(response) || response < 1 || response > MAX_ASPECT_SCORE)) return null;
    result[id] = response;
  }
  return result;
}

function aspectPoints(score: number, weight: number) {
  return (score - 1) * weight / (MAX_ASPECT_SCORE - 1);
}

/** Только для компактного отображения одного бюллетеня в старых списках. */
export function aspectBallotScore(scores: AspectScores) {
  return Math.round(SKILL_ASPECTS.reduce((sum, { id, weight }) =>
    sum + (scores[id] === null ? 0 : aspectPoints(scores[id], weight)), 0) * 100 / 30);
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

export function calculateAspectSkill(trainers: AspectScores[], peers: AspectScores[]) {
  const aspects = SKILL_ASPECTS.map(({ id, label, weight }) => {
    const coachVotes = trainers.flatMap(row => row[id] === null ? [] : [row[id]]);
    const peerVotes = peers.flatMap(row => row[id] === null ? [] : [row[id]]);
    const coach = coachVotes.length ? median(coachVotes) : null;
    const peer = peerVotes.length >= MIN_ASPECT_PEER_VOTES ? median(peerVotes) : null;
    const score = coach === null ? peer : peer === null ? coach : (coach + peer) / 2;
    return { id, label, weight, score, coachCount: coachVotes.length, peerCount: peerVotes.length,
      points: score === null ? 0 : aspectPoints(score, weight) };
  });
  return { aspects, skillMod: Math.round(aspects.reduce((sum, row) => sum + row.points, 0)) };
}
