import assert from "node:assert/strict";
import { test } from "node:test";
import { FAULTS } from "./v-practice-bank";
import { checklistGuides } from "./v-checklist-guide";
import { chooseFault, documentReview, initialState, makeSnapshot, objectiveTiming, practiceView, transition, type Attempt } from "./v-practice";

function run(id = "net-adapter", mode: Attempt["mode"] = "study", activity: Attempt["activity"] = "fault") {
  const snapshot = makeSnapshot(FAULTS.find(fault => fault.id === id)!, activity, 1);
  return { activity, mode, snapshot, state: initialState(activity, mode, snapshot, 1000) };
}

test("each checklist specifies a relevant tool, evidence, conclusion and a retest", () => {
  assert.deepEqual(Object.keys(checklistGuides).sort(), FAULTS.map(fault => fault.id).sort());
  for (const guide of Object.values(checklistGuides)) {
    assert.ok(guide.tool && guide.observe && guide.conclusion && guide.verify);
  }
  assert.match(checklistGuides["net-dns"].tool, /nslookup/);
  assert.match(checklistGuides["display-power"].tool, /OSD/);
});

test("same symptom can select distinct causes, seeded draw avoids latest and survives serialization", () => {
  const pool = FAULTS.filter(fault => fault.category === "Сеть");
  assert.equal(new Set(pool.map(fault => fault.symptom)).size, 1);
  assert.equal(new Set(pool.map(fault => fault.cause)).size, 4);
  const previous = [{ id: "net-adapter", errors: 2 }];
  assert.notEqual(chooseFault(pool, previous, 7)?.id, previous[0].id);
  assert.equal(chooseFault(pool, previous, 7)?.id, chooseFault(pool, previous, 7)?.id);
  const attempt = run();
  assert.deepEqual(practiceView(attempt), practiceView(JSON.parse(JSON.stringify(attempt))));
});

test("normalized commands, equivalent fix, and independent result verification", () => {
  const attempt = run();
  const fault = attempt.snapshot.fault!;
  const correct = fault.fixes.findIndex(fix => fix.includes("дополнительных"));
  attempt.state = transition(attempt, { type: "command", value: "  NCPA.CPL  " }, 1100);
  assert.match(attempt.state.log.at(-1)!.value!, /отключён/);
  attempt.state = transition(attempt, { type: "cause", value: fault.cause }, 1200);
  assert.equal(attempt.state.found, 1200);
  attempt.state = transition(attempt, { type: "fix", value: correct }, 1300);
  assert.equal(attempt.state.verified, null);
  attempt.state = transition(attempt, { type: "command", value: "NCpa.cpl" }, 1400);
  assert.match(attempt.state.log.at(-1)!.value!, /включён/);
  attempt.state = transition(attempt, { type: "verification", value: fault.checks.findIndex(check => check.verification) }, 1500);
  assert.equal(attempt.state.verified, 1500);
  assert.throws(() => transition(attempt, { type: "command", value: "ping game.example & whoami" }, 1550));
});

test("guessing is distinct from diagnosis; finished and cancelled are locked", () => {
  const attempt = run();
  attempt.state = transition(attempt, { type: "fix", value: attempt.snapshot.fault!.correct[0] }, 1200);
  assert.equal(attempt.state.restored, 1200);
  assert.equal(attempt.state.found, null);
  attempt.state = transition(attempt, { type: "next" }, 1300);
  assert.match(attempt.state.issues.join(" "), /Причина не подтверждена/);
  assert.throws(() => transition(attempt, { type: "hint" }, 1400));
  const other = run();
  other.state = transition(other, { type: "cancel" }, 1500);
  assert.throws(() => transition(other, { type: "next" }, 1600));
});

test("exact timing, mentor preparation excluded, duplicate restoration frozen and hints kept", () => {
  const attempt = run("net-adapter", "mentor");
  attempt.state = transition(attempt, { type: "start", value: "confirmed" }, 200_000);
  attempt.state = transition(attempt, { type: "restored" }, 200_100);
  assert.equal(attempt.state.found, null);
  assert.equal(transition(attempt, { type: "restored" }, 200_200).restored, 200_100);
  for (let i = 1; i <= 3; i++) attempt.state = transition(attempt, { type: "hint" }, 200_200 + i);
  assert.equal(attempt.state.hints, 3);
  assert.equal(attempt.state.start, 200_000);
  assert.equal(objectiveTiming(2000, 1_202_000, 1_801_000).within20, true);
  assert.equal(objectiveTiming(2000, 1_202_001, 1_802_001).within20, false);
  assert.equal(objectiveTiming(2000, 1_202_000, 1_801_999).under10, true);
  assert.equal(objectiveTiming(2000, 1_202_000, 1_802_000).under10, false);
});

test("exam and learner views omit answer keys and private mentor actions", () => {
  const exam = run("net-adapter", "exam");
  const view = practiceView(exam);
  assert.equal(view.result, undefined);
  assert.equal(view.category, undefined);
  assert.ok(!JSON.stringify(view).includes(exam.snapshot.fault!.mentor!.create));
  assert.ok(!JSON.stringify(view).includes(exam.snapshot.fault!.checks[0].after));
  assert.throws(() => transition(exam, { type: "hint" }, 1500));
  const mentor = run("net-adapter", "mentor");
  assert.equal(practiceView(mentor).mentorCard, undefined);
  assert.ok(practiceView(mentor, true).mentorCard);
  assert.deepEqual(practiceView(mentor).causes, []);
});

test("document checks compare evidence with actions, leave free prose to mentor", () => {
  const attempt = run("net-adapter", "study", "docs");
  attempt.state = transition(attempt, { type: "command", value: "ncpa.cpl" }, 1200);
  attempt.state = transition(attempt, { type: "next" }, 1300);
  attempt.state = transition(attempt, { type: "save-docs", value: { recommendation: "сохранить исходный профиль" } }, 1400);
  assert.equal(attempt.state.phase, "docs");
  attempt.state = transition(attempt, { type: "submit-docs", value: {
    station: "другой ПК", evidenceDiagnosis: attempt.state.log[0].value,
    evidenceAction: "Включил устройство", cause: "Сетевой интерфейс был выключен",
    recommendation: "абв ".repeat(200),
  } }, 1500);
  const review = documentReview(attempt);
  assert.equal(review.find(row => row.title === "Рабочее место")?.status, "Ошибка");
  assert.equal(review.find(row => row.title === "Ссылка на диагностику")?.status, "Подтверждено");
  assert.equal(review.find(row => row.title === "Ссылка на исправление")?.status, "Ошибка");
  assert.equal(review.find(row => row.title === "Причина")?.status, "Проверит наставник");
  assert.equal(review.find(row => row.title.startsWith("Рекомендации"))?.status, "Проверит наставник");
});
