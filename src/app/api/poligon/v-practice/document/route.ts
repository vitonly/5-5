import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getPoligonUser } from "@/lib/poligon/server";
import { documentFields, reportSections } from "@/lib/poligon/v-practice-labels";
import { actSections } from "@/lib/poligon/v-act-form";
import { actPdf } from "@/lib/poligon/v-pdf";
import { localTime, type Snapshot, type State } from "@/lib/poligon/v-practice";

export const runtime = "nodejs";
const titles = { act: "Акт технического состояния", report: "Отчёт о неисправности",
  checklist: "Чек-лист подготовки", journal: "Журнал неисправностей" };

export async function GET(request: NextRequest) {
  const user = await getPoligonUser();
  if (!user) return new Response(null, { status: 403 });
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const kind = request.nextUrl.searchParams.get("kind") ?? "";
  if (!Object.hasOwn(titles, kind)) return new Response(null, { status: 404 });
  const row = await prisma.poligonVPractice.findFirst({ where: { id, status: "done",
    ...(user.role === "ADMIN" ? {} : { userId: user.id }) } });
  const state = row?.state as unknown as State | undefined;
  const snapshot = row?.snapshot as unknown as Snapshot | undefined;
  if (!state?.documents || !snapshot) return new Response(null, { status: 404 });
  const docs = state.documents;
  const headers = { "Cache-Control": "private, no-store",
    "Content-Disposition": `attachment; filename="module-v-${kind}-${row?.id}.${kind === "act" ? "pdf" : "txt"}"` };
  if (snapshot.version >= 2 && kind === "act") {
    const fields = [
      "Техническое состояние рабочего места конкурсанта", "Компетенция: Технологии компьютерного спорта",
      "Мероприятие: региональный этап «Профессионалы», 2027",
      `Дата составления: ${docs.date || "—"} · рабочее место: ${docs.station || "—"}`, "",
      ...actSections.flatMap(section => section.rows.map((item, index) => [
        ...(index === 0 ? [section.title] : []),
        `${item.id} ${item.label} · норма: ${item.requirement}`,
        `Факт: ${docs[`act-${item.id}-fact`] || "—"} · отметка: ${docs[`act-${item.id}-mark`] || "Не проверено"}`,
        ...(docs[`act-${item.id}-note`] ? [`Примечание: ${docs[`act-${item.id}-note`]}`] : []),
      ].join("\n"))),
      "", `Выявленные недостатки: ${docs.faults || "—"}`, `Рекомендации по устранению: ${docs.actRecommendation || "—"}`,
      `Заключение по рабочему месту № ${docs.station || "—"}: ${docs.readiness || "—"}`,
      `Конкурсант: __________________ / ${docs.contestant || "__________________"} /`, `Дата: ${docs.date || "—"}`,
    ];
    return new NextResponse(new Uint8Array(await actPdf(fields, snapshot.version)), { headers: { ...headers, "Content-Type": "application/pdf" } });
  }
  if (snapshot.version >= 2 && kind === "report") {
    const fields = ["Приложение 7 · заполнено в тренировке", "ОТЧЁТ об обнаружении и устранении неисправности", "",
      `Рабочее место: ${docs.station || "—"}`,
      ...reportSections.flatMap(section => [section.title, ...Array.from(section.fields, ([key, title]) => `${title}: ${docs[key] || "—"}`), ""]),
      `Заявитель: __________________ / ${docs.contestant || "__________________"} /`, `Дата: ${docs.date || "—"}`,
    ];
    return new Response(fields.join("\r\n"), { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
  const fields = [`Рабочее место: ${docs.station || "—"}`, `Дата: ${docs.date || "—"}`];
  if (kind === "checklist" || kind === "act") fields.push(...snapshot.prep.map(item => {
    const value = row?.mode === "mentor" ? state.observations[item.criterion] ?? "Не проверено"
      : `${state.settings[item.id]} · ${state.checked.includes(item.id) ? "проверка выполнена" : "не проверено"}`;
    return `${item.title}: ${docs[`checklist-${item.id}`] || "—"} (журнал: ${value})`;
  }));
  if (kind !== "checklist") {
    fields.push(...Object.entries(documentFields).slice(2).filter(([key]) => key === "conclusion" ? kind === "act" : snapshot.fault || !["symptom", "cause"].includes(key))
      .map(([key, title]) => `${title}: ${docs[key] || "—"}`));
    if (state.start !== null) fields.push(`Начало: ${docs.started || "—"} · обнаружение: ${docs.found || "—"} · восстановление: ${docs.restored || "—"}`);
  }
  if (kind === "journal") fields.push("", "Действия по журналу попытки", ...state.log
    .filter(event => event.value && event.type !== "observe").map(event => `${localTime(event.at)} · ${event.value}`));
  if (kind === "act") {
    return new NextResponse(new Uint8Array(await actPdf(fields)), { headers: { ...headers, "Content-Type": "application/pdf" } });
  }
  return new Response([titles[kind as keyof typeof titles], "Учебная форма · модуль В", "", ...fields].join("\r\n"),
    { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}
