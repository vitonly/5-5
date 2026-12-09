import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma, PoligonVPractice } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getPoligonUser } from "@/lib/poligon/server";
import { FAULTS } from "@/lib/poligon/v-practice-bank";
import { activities, chooseFault, initialState, makeSnapshot, practiceView, transition,
  type Activity, type Mode, type Snapshot, type State, type Action } from "@/lib/poligon/v-practice";

const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });
const unpack = (row: PoligonVPractice) => ({
  activity: row.activity as Activity, mode: row.mode as Mode, snapshot: row.snapshot as unknown as Snapshot,
  state: row.state as unknown as State,
});
const view = (row: PoligonVPractice, mentor: boolean) => ({
  id: row.id, revision: row.revision, userId: row.userId, createdAt: row.createdAt.toISOString(),
  ...practiceView(unpack(row), mentor),
});
const json = (value: Snapshot | State): Prisma.InputJsonValue => value as unknown as Prisma.InputJsonValue;

export async function GET(request: NextRequest) {
  const user = await getPoligonUser();
  if (!user) return error("Нет доступа.", 403);
  const mentor = request.nextUrl.searchParams.get("mentor") === "1";
  if (mentor && user.role !== "ADMIN") return error("Только для наставника.", 403);
  const id = request.nextUrl.searchParams.get("id");
  const where = mentor ? { mode: "mentor" } : { userId: user.id };
  if (id) {
    const row = await prisma.poligonVPractice.findFirst({ where: { ...where, id } });
    return row ? NextResponse.json(view(row, mentor)) : error("Попытка не найдена.", 404);
  }
  const rows = await prisma.poligonVPractice.findMany({ where, orderBy: { createdAt: "desc" }, take: 40 });
  return NextResponse.json(rows.map(row => ({
    id: row.id, mode: row.mode, activity: row.activity, phase: row.status, createdAt: row.createdAt.toISOString(), userId: row.userId,
  })));
}

export async function POST(request: NextRequest) {
  const user = await getPoligonUser();
  if (!user) return error("Нет доступа.", 403);
  const body = await request.json().catch(() => null);
  const activity = body?.activity as Activity;
  const mode = body?.mode as Mode;
  if (!activities.includes(activity) || !["study", "exam", "mentor"].includes(mode)) return error("Выбери упражнение и режим.", 400);
  const mentor = mode === "mentor";
  if (mentor && user.role !== "ADMIN") return error("Только для наставника.", 403);
  if (mentor && !["fault", "prep", "full"].includes(activity)) return error("Этот режим выполняется в браузере.", 400);
  if (mentor && activity !== "fault" && (typeof body.profile !== "string" || !body.profile.trim())) {
    return error("Укажи согласованные условия подготовки настоящего ПК.", 400);
  }
  const learner = mentor ? await prisma.user.findFirst({ where: { id: String(body.userId ?? ""), poligonAccess: true, role: "STUDENT" }, select: { id: true } }) : user;
  if (!learner) return error("Выбери ученика с доступом к полигону.", 400);
  const seed = randomInt(2 ** 31);
  const history = await prisma.poligonVPractice.findMany({ where: { userId: learner.id, mode }, orderBy: { createdAt: "desc" }, take: 50 });
  const needsFault = ["fault", "cmd", "docs", "full"].includes(activity);
  const category = mode === "exam" || activity === "cmd" ? null : body?.category;
  const equipment = Array.isArray(body?.equipment) ? body.equipment : [];
  const pool = FAULTS.filter(fault => (!category || fault.category === category) &&
    (activity !== "cmd" || fault.checks.some(check => check.command)) &&
    (!mentor || (fault.mentor && equipment.includes(fault.id))));
  const fault = needsFault ? chooseFault(pool, history.flatMap(row => {
    const { snapshot, state } = unpack(row);
    return snapshot.fault ? [{ id: snapshot.fault.id, errors: state.issues.length }] : [];
  }), seed) : null;
  if (needsFault && !fault) return error("Для выбранных условий нет сценариев. Проверь категорию и оборудование.", 400);
  const snapshot = makeSnapshot(fault, activity, seed);
  if (mentor && typeof body.station === "string" && body.station.trim()) snapshot.station = body.station.trim().slice(0, 100);
  if (mentor && typeof body.profile === "string" && body.profile.trim()) snapshot.profile = body.profile.trim().slice(0, 2000);
  const state = initialState(activity, mode, snapshot, Date.now());
  const row = await prisma.poligonVPractice.create({ data: {
    userId: learner.id, activity, mode, seed, status: state.phase, snapshot: json(snapshot), state: json(state),
  } });
  return NextResponse.json(view(row, mentor), { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const user = await getPoligonUser();
  if (!user) return error("Нет доступа.", 403);
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !Number.isInteger(body.revision) || typeof body.action?.type !== "string") {
    return error("Некорректное действие.", 400);
  }
  const row = await prisma.poligonVPractice.findUnique({ where: { id: body.id } });
  if (!row) return error("Попытка не найдена.", 404);
  const mentor = row.mode === "mentor" && user.role === "ADMIN";
  if (!mentor && (row.userId !== user.id || (row.mode === "mentor" && row.status !== "docs"))) return error("Попытка не найдена.", 404);
  if (row.mode === "mentor" && !mentor && !["submit-docs", "save-docs"].includes(body.action.type)) return error("Действие выполняет наставник.", 403);
  if (row.revision !== body.revision) return NextResponse.json({ error: "Попытка уже обновилась.", attempt: view(row, mentor) }, { status: 409 });
  let state: State;
  try {
    if (body.action.type === "correction") {
      if (!mentor || row.status !== "done") return error("Дополнение доступно наставнику после сдачи.", 403);
      const note = typeof body.action.value === "string" ? body.action.value.trim().slice(0, 2000) : "";
      if (!note) return error("Укажи содержание и основание дополнения.", 400);
      state = unpack(row).state;
      state.corrections = [...(state.corrections ?? []), { author: user.id, at: Date.now(), note }];
    } else state = transition(unpack(row), body.action as Action, Date.now());
  } catch (e) { return error(e instanceof Error ? e.message : "Действие отклонено.", 422); }
  const updated = await prisma.poligonVPractice.updateMany({
    where: { id: row.id, revision: row.revision },
    data: { revision: { increment: 1 }, status: state.phase, state: json(state) },
  });
  const next = await prisma.poligonVPractice.findUniqueOrThrow({ where: { id: row.id } });
  if (!updated.count) return NextResponse.json({ error: "Попытка уже обновилась.", attempt: view(next, mentor) }, { status: 409 });
  return NextResponse.json(view(next, mentor));
}
