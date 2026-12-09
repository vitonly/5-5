import assert from "node:assert/strict";
import test from "node:test";
import { confirmedMvpCard } from "./mvp-card";

test("a card uses the awarded winner's own ranking and hero", () => {
  const players = [{ accountId: 1, userId: "other", heroId: 10 }, { accountId: 2, userId: "winner", heroId: 11 }];
  const mvp = { awarded: true, winnerId: "winner", ranking: [{ accountId: 1, score: 74 }, { accountId: 2, score: 63.61 }] };
  assert.equal(confirmedMvpCard({ players, mvp })?.rank.score, 63.61);
  assert.equal(confirmedMvpCard({ players, mvp })?.player.heroId, 11);
  assert.equal(confirmedMvpCard({ players, mvp: { ...mvp, awarded: false } }), null);
  assert.equal(confirmedMvpCard({ players, mvp: { ...mvp, winnerId: "unknown" } }), null);
});
