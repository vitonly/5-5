import assert from "node:assert/strict";
import test from "node:test";
import { calculateAspectSkill, parseAspectScores, type AspectScores } from "./rating-aspects";

const ballot = (score: number | null): AspectScores => ({
  micro: score, macro: score, communication: score, calls: score, draft: score, responsibility: score,
});

test("skill points respect the 0–30 range", () => {
  assert.equal(calculateAspectSkill([ballot(5)], []).skillMod, 30);
  assert.equal(calculateAspectSkill([ballot(1)], []).skillMod, 0);
  assert.equal(calculateAspectSkill([], []).skillMod, 0);
});

test("peer quorum is per aspect and ignores abstentions", () => {
  const peers = [ballot(5), ballot(5), { ...ballot(null), micro: 5 }];
  assert.equal(calculateAspectSkill([], peers).skillMod, 8);
  assert.equal(calculateAspectSkill([], peers).aspects.find(row => row.id === "macro")?.score, null);
});

test("coach and peer median contribute equally where both are available", () => {
  assert.equal(calculateAspectSkill([ballot(5)], [ballot(1), ballot(1), ballot(5)]).skillMod, 15);
  assert.equal(calculateAspectSkill([ballot(5)], [ballot(1), ballot(1)]).skillMod, 30);
});

test("ballots distinguish abstention from missing or invalid answers", () => {
  assert.deepEqual(parseAspectScores(ballot(null)), ballot(null));
  assert.equal(parseAspectScores({ ...ballot(5), micro: 0 }), null);
  assert.equal(parseAspectScores({ ...ballot(5), micro: 6 }), null);
  assert.equal(parseAspectScores({ ...ballot(5), draft: undefined }), null);
});
