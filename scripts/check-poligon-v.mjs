// Run against an isolated PostgreSQL instance and test Next.js server only.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { SignJWT } from "jose";

const database = new URL(process.env.DATABASE_URL);
const origin = new URL(process.env.POLIGON_V_TEST_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.pathname, "/poligon_v_test");
assert.equal(origin.hostname, "127.0.0.1");
const db = new PrismaClient();
const secret = new TextEncoder().encode(process.env.JWT_SECRET);
const path = "/api/poligon/v-practice";

async function user(name, role = "STUDENT") {
  const row = await db.user.create({ data: { firstName: name, role, poligonAccess: true, pdConsentAt: new Date() } });
  const token = await new SignJWT({ userId: row.id, sv: 0 }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("20m").sign(secret);
  return { id: row.id, cookie: `dota_session=${token}` };
}

async function call(actor, route, method = "GET", data, status = 200) {
  const response = await fetch(new URL(route, origin), { method, headers: { Cookie: actor.cookie, "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(60000) });
  assert.equal(response.status, status, response.status === status ? route : (await response.text()).slice(0, 600));
  if (response.headers.get("content-type")?.includes("application/json")) return response.json();
  return response;
}
const action = (actor, run, action, status = 200) => call(actor, path, "PATCH", { id: run.id, revision: run.revision, action }, status);

try {
  const [student, other, coach] = await Promise.all([user("Проверочный ученик"), user("Другой ученик"), user("Проверочный наставник", "ADMIN")]);
  await db.poligonLessonDone.create({ data: { userId: student.id, lessonId: "v-l1" } });
  const legacy = await db.poligonPcRun.create({ data: { userId: student.id, faultId: "hw-ram", done: true } });
  const html = await call(student, "/poligon/v?tab=test");
  assert.match(await html.text(), /Самостоятельная практика/);
  const adminPage = await call(coach, "/admin/poligon/pc");
  const adminHtml = await adminPage.text();
  assert.match(adminHtml, /Новая практика с наставником/);
  assert.match(adminHtml, /Быстрая тренировка с поломками/);
  const quick = await call(coach, "/admin/poligon/pc/quick?fault=net-dns");
  const quickHtml = await quick.text();
  assert.match(quickHtml, /Чек-листы диагностики и исправления/);
  assert.match(quickHtml, /Устный разбор или симулятор/);
  assert.match(quickHtml, /nslookup game\.example/);
  const realQuick = await call(coach, "/admin/poligon/pc/quick?fault=display-power");
  assert.match(await realQuick.text(), /Можно воспроизвести на тестовом ПК/);
  const rejected = await fetch(new URL("/admin/poligon/pc/quick", origin), { headers: { Cookie: student.cookie }, redirect: "manual" });
  assert.equal(rejected.status, 307);
  assert.equal(rejected.headers.get("location"), "/profile");
  assert.equal(await db.poligonVPractice.count(), 0);

  let run = await call(student, path, "POST", { mode: "exam", activity: "full" }, 201);
  for (const item of run.prep) {
    run = await action(student, run, { type: "setting", key: item.id, value: item.requirement });
    run = await action(student, run, { type: "prep-check", key: item.id });
  }
  run = await action(student, run, { type: "next" });
  const reloaded = await call(student, `${path}?id=${run.id}`);
  assert.equal(reloaded.start, run.start);
  assert.equal(reloaded.symptom, run.symptom);
  assert.equal(reloaded.result, undefined);
  assert.equal(reloaded.mentorCard, undefined);
  await call(other, `${path}?id=${run.id}`, "GET", undefined, 404);
  await call(student, `${path}?mentor=1`, "GET", undefined, 403);
  await call(student, path, "POST", { mode: "mentor", activity: "fault" }, 403);
  await action(student, run, { type: "hint" }, 422);
  const raw = (await db.poligonVPractice.findUniqueOrThrow({ where: { id: run.id } })).snapshot.fault;
  run = await action(student, run, { type: "check", value: raw.checks.findIndex(check => check.evidence) });
  run = await action(student, run, { type: "cause", value: raw.cause });
  run = await action(student, run, { type: "fix", value: raw.correct[0] });
  assert.equal(run.verified, null);
  const beforeVerify = run;
  run = await action(student, run, { type: "verification", value: raw.checks.findIndex(check => check.verification) });
  await action(student, beforeVerify, { type: "verification", value: raw.checks.findIndex(check => check.verification) }, 409);
  run = await action(student, run, { type: "next" });
  run = await action(student, run, { type: "answer", key: "0", value: 0 });
  run = await action(student, run, { type: "next" });
  run = await action(student, run, { type: "save-docs", value: { station: run.station } });
  assert.equal((await call(student, `${path}?id=${run.id}`)).draft.station, run.station);
  run = await action(student, run, { type: "submit-docs", value: { station: run.station, date: run.facts.date, symptom: run.symptom,
    cause: raw.cause, diagnosis: "Проверена конфигурация.", actions: "Устранена причина.", verification: "Проверена работа клиента.",
    recommendation: "Проверить тот же узел перед игрой.", evidenceDiagnosis: run.facts.diagnosis[0],
    contestant: "Проверочный ученик", eliminated: "Да", operational: "Да", readiness: "Готово",
    "act-1.1-fact": "Intel Core i5-9400", "act-1.1-mark": "ОК" } });
  assert.equal(run.phase, "done");
  assert.ok(run.result.criteria.length > 10);
  for (const kind of ["act", "report", "checklist", "journal"]) {
    const file = await call(student, `${path}/document?id=${run.id}&kind=${kind}`);
    const bytes = Buffer.from(await file.arrayBuffer());
    if (kind === "act") {
      assert.equal(bytes.subarray(0, 8).toString(), "%PDF-1.4");
      await writeFile(process.env.POLIGON_V_TEST_PDF ?? "module-v-test.pdf", bytes);
    } else if (kind === "report") {
      assert.match(bytes.toString(), /Приложение 7/);
      assert.match(bytes.toString(), /Работоспособность восстановлена: Да/);
    } else assert.match(bytes.toString(), /Учебная форма/);
  }
  await call(other, `${path}/document?id=${run.id}&kind=act`, "GET", undefined, 404);
  await action(student, run, { type: "cancel" }, 422);

  let real = await call(coach, path, "POST", { userId: student.id, mode: "mentor", activity: "full",
    station: "Тестовый ПК", profile: "Windows 11, состав оборудования согласован", equipment: ["net-adapter"] }, 201);
  assert.ok(real.mentorCard.create);
  assert.equal((await call(student, `${path}?id=${real.id}`)).mentorCard, undefined);
  assert.equal(real.start, null);
  real = await action(coach, real, { type: "start", value: "confirmed" });
  real = await action(coach, real, { type: "observe", key: "v1-2", value: "Подтверждено наставником" });
  real = await action(coach, real, { type: "prep-complete" });
  assert.equal(real.phase, "fault-setup");
  assert.equal(real.start, null);
  real = await action(coach, real, { type: "start-diagnosis", value: "confirmed" });
  real = await action(coach, real, { type: "restored" });
  assert.equal(real.found, null);
  real = await action(coach, real, { type: "verified", value: "Проверен вход в клиент" });
  await action(student, real, { type: "hint" }, 404);
  real = await action(coach, real, { type: "finish" });
  const handedOff = await call(student, `${path}?id=${real.id}`);
  assert.equal(handedOff.phase, "docs");
  assert.equal(handedOff.mentorCard, undefined);
  real = await action(student, handedOff, { type: "submit-docs", value: { station: handedOff.station } });
  const updated = await action(coach, real, { type: "correction", value: "Дополнение после просмотра документа" });
  assert.equal(updated.result.corrections.length, 1);
  assert.ok(await db.poligonPcRun.findUnique({ where: { id: legacy.id } }));
  assert.equal(await db.poligonLessonDone.count({ where: { userId: student.id, lessonId: "v-l1" } }), 1);
  if (process.env.POLIGON_V_TEST_UI_COOKIES) {
    await writeFile(process.env.POLIGON_V_TEST_UI_COOKIES, JSON.stringify({ student: student.cookie, coach: coach.cookie }), { mode: 0o600 });
  }
  console.log("Полный прогон ученика и наставника, доступ, повторные запросы, архив и четыре скачивания проверены.");
} finally { await db.$disconnect(); }
