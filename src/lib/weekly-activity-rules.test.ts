import assert from "node:assert/strict";
import test from "node:test";
import { parseAppDateTime } from "./utils";
import { replayMatchId, weeklyActivityWindows, weeklyGameEntries } from "./weekly-activity-rules";

const start = parseAppDateTime("2026-12-07");
const end = parseAppDateTime("2026-12-14");
const full = weeklyActivityWindows(start, end)[0];
const games = (count: number, party_size: number | null) => Array.from({ length: count }, (_, index) => ({
  match_id: index + 1, start_time: start.getTime() / 1000 + index * 60, lobby_type: 7, party_size,
}));
const byCode = (entries: ReturnType<typeof weeklyGameEntries>) => Object.fromEntries(entries.map(row => [row.code, row.delta]));

test("100 confirmed solo matches qualify and 99 do not", () => {
  assert.equal(byCode(weeklyGameEntries(full, games(99, 1))).solo, 0);
  assert.equal(byCode(weeklyGameEntries(full, games(100, 1))).solo, 1);
  assert.equal(byCode(weeklyGameEntries(full, games(100, null))).solo, 0);
  assert.equal(byCode(weeklyGameEntries(full, games(100, null))).ranked, 0.5);
  assert.equal(byCode(weeklyGameEntries(full, games(20, 2))).party, 0.2);
});

test("confirmed inactive full week loses 1.2, partial weeks have no penalties", () => {
  const sum = (window: typeof full) => weeklyGameEntries(window, []).reduce((total, row) => total + row.delta, 0);
  assert.equal(sum(full), -1.2);
  const partial = weeklyActivityWindows(parseAppDateTime("2026-12-10"), end)[0];
  assert.equal(sum(partial), 0);
  assert.equal(byCode(weeklyGameEntries(partial, [{ ...games(1, 1)[0], start_time: partial.start.getTime() / 1000 }]))["days-played"], 0.1);
});

test("Moscow Sunday is included and Monday belongs to the next week", () => {
  const last = { ...games(1, 1)[0], start_time: end.getTime() / 1000 - 1 };
  const next = { ...last, match_id: 2, start_time: last.start_time + 1 };
  assert.equal(byCode(weeklyGameEntries(full, [last, last, next]))["days-played"], 0.1);
  assert.equal(weeklyActivityWindows(start, new Date(end.getTime() - 1)).length, 0);
  assert.equal(weeklyActivityWindows(start, new Date(end.getTime() - 1), true)[0].full, false);
});

test("replay links are reduced to the canonical match id", () => {
  assert.equal(replayMatchId("https://www.opendota.com/matches/9108977906?test=1"), "9108977906");
  assert.equal(replayMatchId("https://example.com/matches/9108977906"), null);
});
