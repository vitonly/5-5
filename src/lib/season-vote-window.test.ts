import assert from "node:assert/strict";
import test from "node:test";
import { openVoteTargets } from "./season-vote-window";

test("closed main ballot permits only a newcomer with an open deadline", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const season = {
    status: "CLOSED",
    votingClosesAt: new Date("2026-12-10T12:00:00Z"),
    lateVoteDeadlines: {
      newcomer: "2026-12-14T12:00:00Z",
      expired: "2026-12-12T12:00:00Z",
      outsider: "2026-12-14T12:00:00Z",
    },
  };
  assert.deepEqual(openVoteTargets(season, ["coach", "student", "newcomer", "expired"], now), ["newcomer"]);
  assert.deepEqual(openVoteTargets({ ...season, status: "OPEN", votingClosesAt: null },
    ["coach", "student", "newcomer"], now), ["coach", "student", "newcomer"]);
});
