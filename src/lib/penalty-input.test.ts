import { it } from "node:test";
import assert from "node:assert/strict";
import { parsePenaltyInput } from "./penalty-input";

const base = { targetId: "student", reason: "Опоздание", amount: 1.5 };

it("старые запросы без зачёта остаются школьными", () => {
  assert.deepEqual(parsePenaltyInput(base), { targetId: "student", reason: "Опоздание", amount: -1.5, seriesId: undefined });
  assert.equal(parsePenaltyInput({ ...base, type: "bonus" }).amount, 1.5);
});

it("мини-сезон принимает десятые с запятой и точкой", () => {
  for (const amount of ["1,5", "1.5", 1.5, "0,5"]) {
    const parsed = parsePenaltyInput({ ...base, amount, scope: "SERIES", seriesId: "series" });
    assert.equal(parsed.amount, -Number(String(amount).replace(",", ".")));
    assert.equal(parsed.seriesId, "series");
  }
});

it("неверный зачёт не превращается в школьный штраф", () => {
  for (const override of [
    { scope: "unknown" },
    { scope: "SERIES" },
    { scope: "SERIES", seriesId: "series", type: "bonus" },
    { scope: "SERIES", seriesId: "series", amount: "1,55" },
    { amount: "NaN" }, { amount: 0 }, { reason: "  " },
  ]) assert.throws(() => parsePenaltyInput({ ...base, ...override }));
});
