import type { ReplayData } from "@/lib/replay";

export type MatchMvpCard = {
  game: number;
  date: Date;
  seriesName?: string | null;
  playerName: string;
  heroId: number | null;
  team: "RADIANT" | "DIRE";
  radiantScore: number;
  direScore: number;
  durationSec: number;
  score: number;
  points: number;
  kda: string;
  heroDamage: number;
  towerDamage: number;
};

export function confirmedMvpCard(data: unknown) {
  const replay = data as ReplayData | null;
  const mvp = replay?.mvp;
  if (!mvp?.awarded || !mvp.winnerId || !Array.isArray(replay?.players) || !Array.isArray(mvp.ranking)) return null;
  const player = replay.players.find(row => row.userId === mvp.winnerId);
  if (!player || player.accountId == null) return null;
  const rank = mvp.ranking.find(row => row.accountId === player.accountId);
  if (!rank || !Number.isFinite(rank.score)) return null;
  return { userId: mvp.winnerId, player, rank };
}
