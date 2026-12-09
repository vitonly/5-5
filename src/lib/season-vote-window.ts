export function lateVoteDeadlines(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, end]) =>
    typeof end === "string" && Number.isFinite(Date.parse(end))));
}

type VotingWindow = {
  status: string;
  votingClosesAt: Date | null;
  lateVoteDeadlines?: unknown;
};

export function mainVoteOpen(season: VotingWindow, now = new Date()) {
  return season.status === "OPEN" && (!season.votingClosesAt || season.votingClosesAt > now);
}

export function openVoteTargets(season: VotingWindow, participantIds: string[], now = new Date()) {
  if (mainVoteOpen(season, now)) return participantIds;
  const deadlines = lateVoteDeadlines(season.lateVoteDeadlines);
  return participantIds.filter(id => deadlines[id] && Date.parse(deadlines[id]) > now.getTime());
}
