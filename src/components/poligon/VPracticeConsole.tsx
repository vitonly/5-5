"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { activityNames, documentFields, mentorUtilities, reportSections } from "@/lib/poligon/v-practice-labels";
import { actSections, virtualActObservations } from "@/lib/poligon/v-act-form";
import type { Action, Activity, Mode, PracticeView } from "@/lib/poligon/v-practice";

type Summary = { id: string; userId: string; mode: Mode; activity: Activity; phase: string; createdAt: string };
type Run = Summary & PracticeView & { revision: number };
type Student = { id: string; name: string };
const endpoint = "/api/poligon/v-practice";
const categories = ["Сеть", "Звук", "Периферия", "Видео", "Клиент"];
const control = "w-full rounded-[var(--radius-control)] border border-[var(--border-field)] bg-[var(--surface)] p-2 text-sm";
const time = (value: number | null | undefined) => value == null ? "—" : new Date(value).toLocaleTimeString("ru-RU", { timeZone: "Europe/Moscow" });
const duration = (ms: number | null) => ms === null ? "не проверено"
  : `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const isClosed = (phase: string) => ["done", "cancelled"].includes(phase);
const stageNames: Record<string, string> = { setup: "Подготовка наставника", prep: "Подготовка рабочего места", "fault-setup": "Внесение неисправности наставником", fault: "Диагностика",
  quiz: "Проверка знаний", docs: "Документы", done: "Разбор", cancelled: "Остановлено" };

export function VPracticeConsole({ students, activity: initialActivity, resultsOnly = false }: {
  students?: Student[]; activity?: Activity; resultsOnly?: boolean;
}) {
  const mentor = !!students;
  const [mode, setMode] = useState<Mode>(mentor ? "mentor" : "study");
  const [activity, setActivity] = useState<Activity>(initialActivity ?? "fault");
  const [category, setCategory] = useState("");
  const [station, setStation] = useState("");
  const [profile, setProfile] = useState("");
  const [student, setStudent] = useState("");
  const [equipment, setEquipment] = useState<string[]>([]);
  const [runs, setRuns] = useState<Summary[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [command, setCommand] = useState("");
  const [reason, setReason] = useState("");
  const [checkProof, setCheckProof] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [docs, setDocs] = useState<Record<string, string>>({});
  const [correction, setCorrection] = useState("");
  const [stopReason, setStopReason] = useState("");
  const [now, setNow] = useState(Date.now);
  const historyUrl = endpoint + (mentor ? "?mentor=1" : "");

  useEffect(() => {
    let ignore = false;
    fetch(historyUrl).then(res => {
      if (!res.ok) throw Error("Историю открыть не удалось.");
      return res.json();
    }).then(data => { if (!ignore) setRuns(data); })
      .catch(() => { if (!ignore) setError("Историю открыть не удалось."); });
    return () => { ignore = true; };
  }, [historyUrl]);
  useEffect(() => {
    if (!run || isClosed(run.phase)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [run]);

  async function request(url: string, method = "GET", data?: unknown) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: data ? JSON.stringify(data) : undefined });
      const result = await response.json();
      if (!response.ok) {
        if (result.attempt) setRun(result.attempt);
        throw Error(result.error || "Действие не выполнено.");
      }
      setRun(result);
      setRuns(previous => [result, ...previous.filter(item => item.id !== result.id)].slice(0, 40));
      if (method !== "PATCH") { setDocs(result.draft ?? {}); setConfirmed(false); setReason(""); setCheckProof(""); setCorrection(""); setStopReason(""); }
      if (method !== "PATCH" || result.phase !== run?.phase) setConfirmed(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Не удалось связаться с сервером."); }
    finally { setPending(false); }
  }

  const act = (action: Action) => run && request(endpoint, "PATCH", { id: run.id, revision: run.revision, action });
  const button = (label: string, action: Action, disabled = false) => <Button variant="outline" size="sm" disabled={pending || disabled} onClick={() => act(action)}>{label}</Button>;
  const setDoc = (key: string, value: string) => setDocs(current => ({ ...current, [key]: value }));
  const docField = (key: string, label: string) => <label key={key} className="block">{label}
    {["eliminated", "operational", "readiness"].includes(key) ?
      <select className={control} value={docs[key] ?? ""} onChange={e => setDoc(key, e.target.value)}>
        <option value="">Выбери итог</option>
        {(key === "readiness" ? ["Готово", "Не готово", "Не проверено"] : ["Да", "Нет"]).map(value => <option key={value}>{value}</option>)}
      </select> :
      <Textarea maxLength={2000} value={docs[key] ?? ""} onChange={e => setDoc(key, e.target.value)} />}
  </label>;

  return <div className="flex flex-col gap-4">
    {(!run || isClosed(run.phase)) && !resultsOnly && (
      <section className="surface-card flex flex-col gap-3 p-4">
        <h2 className="font-semibold">{mentor ? "Новая практика с наставником" : "Начать упражнение"}</h2>
        <p className="text-sm text-[var(--text-2)]">{mentor
          ? "Работайте на выделенном ПК. Сайт фиксирует только наблюдения. Не меняйте оборудование внутри корпуса."
          : "Тренажёр действует внутри сайта. Реальное оборудование используется только в режиме с наставником."}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Упражнение
            <select className={control} value={activity} onChange={e => setActivity(e.target.value as Activity)}>
              {Object.entries(activityNames).filter(([id]) => !mentor || ["prep", "fault", "full"].includes(id))
                .map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          {mentor ? <label>Ученик<select className={control} value={student} onChange={e => setStudent(e.target.value)}>
            <option value="">Выбери ученика</option>{students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label> : <label>Режим<select className={control} value={mode} onChange={e => setMode(e.target.value as Mode)}>
            <option value="study">Учебный, с подсказками</option><option value="exam">Экзаменационный, без подсказок</option>
          </select></label>}
          {mode !== "exam" && ["fault", "docs", "full"].includes(activity) && <label>Категория
            <select className={control} value={category} onChange={e => setCategory(e.target.value)}>
              <option value="">Любая подходящая</option>{categories.map(item => <option key={item}>{item}</option>)}
            </select>
          </label>}
          {mentor && <label>Рабочее место<Input value={station} maxLength={100} onChange={e => setStation(e.target.value)} /></label>}
        </div>
        {mentor && activity !== "fault" && <label>Согласованные условия настоящего рабочего места
          <Textarea value={profile} maxLength={2000} onChange={e => setProfile(e.target.value)}
            placeholder="Оборудование, драйверы, сеть, параметры мыши, клавиатуры и звука по заданию" />
        </label>}
        {mentor && activity !== "prep" && <fieldset className="flex flex-col gap-2 text-sm">
          <legend>Подтверди доступное оборудование</legend>
          {([
            ["net-cable", "Тестовый ПК с Ethernet и доступным учебным сервером"],
            ["net-adapter", "Тестовый Ethernet, локальные права, адаптер без удалённого управления"],
            ["snd-output", "USB-гарнитура и монитор с HDMI-аудио"],
            ["display-input", "Монитор с рабочим DP и свободным HDMI"],
          ] as const).map(([id, label]) => <label key={id} className="flex gap-2"><input type="checkbox" checked={equipment.includes(id)}
            onChange={e => setEquipment(current => e.target.checked ? [...current, id] : current.filter(item => item !== id))} />{label}</label>)}
        </fieldset>}
        <Button disabled={pending || (mentor && (!student || (activity !== "prep" && !equipment.length) || (activity !== "fault" && !profile.trim())))}
          onClick={() => request(endpoint, "POST", { mode, activity, category, equipment, station, profile, userId: student })}>Начать новую попытку</Button>
      </section>
    )}
    {error && <p role="alert" className="surface-card p-3 text-[var(--danger)]">{error}</p>}
    {run && <section className="surface-card flex min-w-0 flex-col gap-4 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{activityNames[run.activity]} · {stageNames[run.phase]}</h2>
        <span className="text-sm">{run.station}{run.category ? ` · ${run.category}` : ""}</span>
      </div>
      {(run.start !== null || run.phase === "fault") && <p className="text-sm">
        Начало {time(run.start)} · обнаружение {time(run.found)} · восстановление {time(run.restored)} · проверка {time(run.verified)} · подсказок {run.hints}
      </p>}
      {!isClosed(run.phase) && run.start !== null && <p className="text-sm">Таймер диагностики {duration(Math.max(0, (run.verified ?? now) - run.start))}.
        Учебное время устранения отсчитывается от обнаружения причины.</p>}
      {run.profile && <p className="whitespace-pre-wrap break-words text-sm">Условия места: {run.profile}</p>}
      {run.symptom && !["setup", "prep"].includes(run.phase) && <p>Симптом: {run.symptom}</p>}
      {mentor && run.mentorCard && !isClosed(run.phase) && <details open={["setup", "fault-setup"].includes(run.phase) || undefined}>
        <summary className="cursor-pointer font-semibold">Закрытая карточка наставника</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>{run.mentorCard.equipment}</li><li>{run.mentorCard.create}</li><li>{run.mentorCard.reproduce}</li>
          <li>Сообщи ученику только симптом: {run.symptom}</li>
          <li>Подходящие проверки: {run.mentorCard.diagnosis.join(", ")}.</li>
          <li>Допустимые исправления: {run.mentorCard.repairs.join(" или ")}.</li>
          <li>Проверка результата: {run.mentorCard.verification}.</li>
          <li>Откат: {run.mentorCard.restore}</li>
          <li>Останови работу при риске для оборудования. Проверки относятся к критериям В2.1, В2.2, В2.4–В2.7.</li>
        </ul>
      </details>}
      {mentor && (run.phase === "setup" || run.phase === "fault-setup") && <div className="flex flex-wrap items-center gap-3">
        <label className="flex gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
          {run.phase === "fault-setup" || run.activity === "fault" ? "Неисправность воспроизвелась" : "Тестовое место готово к занятию"}</label>
        {button(run.phase === "setup" && run.activity !== "fault" ? "Начать подготовку" : "Начать диагностику",
          { type: run.phase === "fault-setup" ? "start-diagnosis" : "start", value: "confirmed" }, !confirmed)}
      </div>}
      {run.phase === "prep" && <div className="flex flex-col gap-2">
        {run.prep.map(item => <div key={item.id} className="rounded border border-[var(--border)] p-2 text-sm">
          <b>{item.title}</b>{item.requirement && <p>Условие упражнения: {item.requirement}.</p>}
          {mentor ? <div className="flex flex-wrap gap-2">
            {button("Подтверждено наставником", { type: "observe", key: item.criterion, value: "Подтверждено наставником" })}
            <span>{run.observations?.[item.criterion] ?? "Не проверено"}</span>
          </div> : <>
            <select aria-label={item.title} className={control} disabled={pending} value={item.current}
              onChange={e => act({ type: "setting", key: item.id, value: e.target.value })}>{item.options.map(option => <option key={option}>{option}</option>)}</select>
            {button(item.checked ? "Проверить повторно" : "Проверить", { type: "prep-check", key: item.id })}
          </>}
        </div>)}
        {!mentor && button("Завершить подготовку", { type: "next" })}
      </div>}
      {!mentor && run.mode !== "mentor" && run.phase === "fault" && <div className="flex min-w-0 flex-col gap-3">
        <p className="text-sm">{run.version >= 2 ? "Профиль регионального этапа: Windows 10 Pro." : "Учебная конфигурация Windows 11."} В сетевых сценариях заданы учебный шлюз и DHCP.</p>
        <div className="flex flex-wrap gap-2">{run.checks.map((check, index) => !check.verification &&
          <span key={check.label}>{button(check.label, { type: "check", value: index })}</span>)}</div>
        {!!run.checks.some(check => check.command) && <form className="flex flex-col gap-2 sm:flex-row" onSubmit={e => {
          e.preventDefault(); act({ type: "command", value: command });
        }}>
          <Input aria-label="Команда" value={command} onChange={e => setCommand(e.target.value)} placeholder="Введи команду" />
          <Button disabled={pending || !command.trim()}>Выполнить в симуляторе</Button>
        </form>}
        <label>Какой вывод следует из проверок?
          <select className={control} disabled={pending} value="" onChange={e => act({ type: "cause", value: e.target.value })}>
            <option value="">Выбери причину</option>{run.causes.map(cause => <option key={cause}>{cause}</option>)}
          </select>
        </label>
        <label>Что сделать дальше?
          <select className={control} disabled={pending} value="" onChange={e => act({ type: "fix", value: Number(e.target.value) })}>
            <option value="">Выбери исправление</option>{run.fixes.map((fix, i) => <option key={fix} value={i}>{fix}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">{run.checks.map((check, index) => check.verification &&
          <span key={check.label}>{button(check.label, { type: "verification", value: index })}</span>)}
          {run.mode === "study" && button("Подсказка", { type: "hint" })}
          {button("Завершить диагностику", { type: "next" })}
        </div>
      </div>}
      {mentor && ["prep", "fault"].includes(run.phase) && <div className="flex flex-col gap-2">
        <p className="text-sm">Отметки по наблюдениям наставника. Неотмеченное остаётся непроверенным.</p>
        {run.phase === "fault" && <>
          <Input aria-label="Причина ученика" value={reason} onChange={e => setReason(e.target.value)} placeholder="Причина, названная учеником" />
          <div className="flex flex-wrap gap-2">
            {button("Причина определена верно", { type: "found", value: reason }, run.found !== null || !reason.trim())}
            {button("Работоспособность восстановлена", { type: "restored" }, run.restored !== null)}
            {button("Дал подсказку", { type: "hint" })}
          </div>
          <Input aria-label="Способ проверки" value={checkProof} onChange={e => setCheckProof(e.target.value)} placeholder="Чем ученик проверил результат" />
          {button("Проверка результата выполнена", { type: "verified", value: checkProof }, run.verified !== null || run.restored === null || !checkProof.trim())}
        </>}
        {run.phase === "fault" && <fieldset className="grid gap-2 text-sm sm:grid-cols-2">
          <legend>Использованные утилиты</legend>
          {mentorUtilities.map(tool => {
            const selected = run.observations?.utilities?.split(" · ").filter(Boolean) ?? [];
            return <label key={tool} className="flex gap-2"><input type="checkbox" disabled={pending} checked={selected.includes(tool)}
              onChange={e => act({ type: "observe", key: "utilities",
                value: (e.target.checked ? [...selected, tool] : selected.filter(item => item !== tool)).join(" · ") })} />{tool}</label>;
          })}
        </fieldset>}
        {["notes", "safety"].map((key, i) => <label key={key}>{["Наблюдения и ошибки", "Охрана труда"][i]}
          <Textarea key={`${run.id}-${key}`} defaultValue={run.observations?.[key] ?? ""} maxLength={2000}
            onBlur={e => { if (e.target.value !== (run.observations?.[key] ?? "")) act({ type: "observe", key, value: e.target.value }); }} />
        </label>)}
        {run.judgeCriteria.filter(item => item.key !== "documentation" && (run.phase === "prep" ? item.key === "prepQuality" : item.key !== "prepQuality")).map(item => <label key={item.key}>{item.title} · вес {item.weight}
          <select className={control} disabled={pending} value={run.observations?.[item.key] ?? ""} onChange={e => act({ type: "observe", key: item.key, value: e.target.value })}>
            <option value="" disabled>Уровень не выбран</option>
            {item.levels?.map((level, index) => <option key={level} value={index}>{index} · {level}</option>)}
          </select>
        </label>)}
        {run.hints === 3 && <p className="text-sm">Для ровно трёх подсказок уровень в исходной шкале не уточнён. Укажи обоснование в наблюдениях.</p>}
        {(["v4-1", "v4-2"] as const).map((key, i) => <label key={key}>{["Режим труда и отдыха", "Порядок и экономия ресурсов"][i]}
          <select className={control} disabled={pending} value={run.observations?.[key] ?? ""}
            onChange={e => act({ type: "observe", key, value: e.target.value })}>
            <option value="" disabled>Не проверено</option><option>Подтверждено наставником</option><option>Замечания наставника</option>
          </select>
        </label>)}
        {run.activity === "full" && run.phase === "prep"
          ? button("Завершить подготовку и перейти к внесению неисправности", { type: "prep-complete" })
          : button("Завершить наблюдение и открыть документы", { type: "finish" })}
      </div>}
      {run.phase === "quiz" && <div className="space-y-3">
        {run.questions.map((q, i) => <fieldset key={q.text}>
          <legend className="font-medium">{q.text}</legend>
          {q.options.map((option, j) => <label className="flex gap-2 text-sm" key={option}>
            <input type="radio" name={`question-${i}`} disabled={pending} checked={run.answers[i] === j}
              onChange={() => act({ type: "answer", key: String(i), value: j })} />{option}
          </label>)}
        </fieldset>)}
        {button("Сдать ответы", { type: "next" })}
      </div>}
      {run.phase === "docs" && (mentor ? <p>Документы доступны ученику в разделе «Мои результаты». Он заполняет их под своей учётной записью.</p> : <div className="flex flex-col gap-2">
        <p>{run.version >= 2 ? "Акт и отчёт по приложениям 8 и 7. Чек-лист и журнал — учебные. Подписи заполняются отдельно." : "Учебные формы: акт, отчёт, чек-лист и журнал."}</p>
        {run.version < 2 && Object.entries({ ...documentFields, ...(run.start !== null ? { started: "Начало · ЧЧ:ММ:СС", found: "Обнаружение · ЧЧ:ММ:СС", restored: "Восстановление · ЧЧ:ММ:СС" } : {}) })
          .filter(([key]) => run.symptom || !["symptom", "cause"].includes(key)).map(([key, label]) => <label key={key}>{label}
            <Textarea maxLength={2000} value={docs[key] ?? ""} onChange={e => setDocs(current => ({ ...current, [key]: e.target.value }))} />
          </label>)}
        {run.version >= 2 && <>
          {docField("station", "Номер или название рабочего места")}
          {docField("contestant", "ФИО участника")}
          {docField("date", "Дата · ГГГГ-ММ-ДД")}
          {run.symptom && <details open>
            <summary className="cursor-pointer font-semibold">Приложение 7 · отчёт об обнаружении и устранении неисправности</summary>
            {reportSections.map(section => <fieldset key={section.title} className="my-2 space-y-2 rounded border border-[var(--border)] p-2">
              <legend>{section.title}</legend>
              {section.fields.map(([key, label]) => docField(key, ["started", "found", "restored"].includes(key) ? `${label} · ЧЧ:ММ:СС` : label))}
            </fieldset>)}
          </details>}
          <details open={!run.symptom || undefined}>
            <summary className="cursor-pointer font-semibold">Приложение 8 · акт технического состояния</summary>
            <p className="my-2 text-sm">Форма относится к региональному этапу 2027 года. Указывай только проверенные факты. Пункт о заземлении переносится из формы как справочная строка, любые решения по электробезопасности принимает ответственный специалист.</p>
            {actSections.map(section => <details key={section.title} className="my-2 rounded border border-[var(--border)] p-2">
              <summary>{section.title}</summary>
              {section.rows.map(item => <div key={item.id} className="my-2 grid gap-2 border-t border-[var(--border)] pt-2 sm:grid-cols-2">
                <p className="sm:col-span-2"><b>{item.id} · {item.label}</b> · {item.requirement}</p>
                {run.mode !== "mentor" && virtualActObservations[item.id] && <p className="text-sm sm:col-span-2">Данные учебного места: {virtualActObservations[item.id]}.</p>}
                {docField(`act-${item.id}-fact`, "Фактическое состояние")}
                <label>Отметка<select className={control} value={docs[`act-${item.id}-mark`] ?? ""} onChange={e => setDoc(`act-${item.id}-mark`, e.target.value)}>
                  <option value="">Выбери отметку</option><option>ОК</option><option>Не ОК</option><option>Не проверено</option>
                </select></label>
                {docField(`act-${item.id}-note`, "Примечание")}
              </div>)}
            </details>)}
            {docField("faults", "Выявленные недостатки")}
            {docField("actRecommendation", "Рекомендации по устранению")}
            {docField("readiness", "Готовность рабочего места")}
          </details>
        </>}
        {run.mode !== "mentor" && run.symptom && run.facts && ([
          ["evidenceDiagnosis", "Событие диагностики", run.facts.diagnosis],
          ["evidenceAction", "Событие исправления", run.facts.actions],
          ["evidenceVerification", "Событие проверки", run.facts.verification],
        ] as const).map(([key, label, options]) => <label key={key}>{label}
          <select className={control} value={docs[key] ?? ""} onChange={e => setDocs(current => ({ ...current, [key]: e.target.value }))}>
            <option value="">Выбери запись из журнала</option>{[...new Set(options)].map(option => <option key={option}>{option}</option>)}
          </select>
        </label>)}
        {run.prep.length > 0 && <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend>Чек-лист подготовки</legend>
          {run.prep.map(item => <label key={item.id}>{item.title}
            <select className={control} value={docs[`checklist-${item.id}`] ?? ""}
              onChange={e => setDocs(current => ({ ...current, [`checklist-${item.id}`]: e.target.value }))}>
              <option value="">Выбери итог</option><option>Подтверждено</option><option>Не соответствует</option><option>Не проверено</option>
            </select>
          </label>)}
        </fieldset>}
        {button("Сохранить черновик", { type: "save-docs", value: docs })}
        {button("Сдать документы", { type: "submit-docs", value: docs })}
      </div>)}
      {!!run.log.some(event => event.value) && <details open={["prep", "fault", "docs"].includes(run.phase) || undefined}>
        <summary className="cursor-pointer font-semibold">Журнал действий</summary>
        <ol className="mt-2 max-h-72 space-y-1 overflow-y-auto break-words text-sm">
          {run.log.filter(event => event.value).map((event, i) => <li key={i}>{time(event.at)} · {event.value}</li>)}
        </ol>
      </details>}
      {run.result && <div className="flex flex-col gap-2 text-sm">
        {run.mode === "mentor" && <p>Результат по наблюдениям наставника.</p>}
        {run.result.cause && <p><b>Причина:</b> {run.result.cause}. {run.result.explanation}</p>}
        {run.start !== null && <p>Поиск {duration(run.result.timing.searchMs)} · устранение после обнаружения {duration(run.result.timing.repairMs)} · вся диагностика {duration(run.diagnosisEnd == null ? null : run.diagnosisEnd - run.start)}.</p>}
        {run.end != null && run.opened != null && <p>Общая продолжительность попытки {duration(run.end - run.opened)}.</p>}
        {run.prepStart != null && run.prepEnd != null && <p>Подготовка {duration(run.prepEnd - run.prepStart)}. Внесение неисправности засчитывается отдельно от диагностики.</p>}
        {run.start !== null && <p>Учебные проверки времени: поиск ≤20 минут — {run.result.timing.within20 === null ? "не проверено" : run.result.timing.within20 ? "в пределах" : "превышен"}.
          Устранение &lt;10 минут — {run.result.timing.under10 === null ? "не проверено" : run.result.timing.under10 ? "в пределах" : "превышено"}.</p>}
        {run.result.issues.map((issue, index) => <p key={index}>{issue}</p>)}
        {run.result.questions.map(q => <p key={q.text}><b>{q.correct ? "Верно" : "Повтори"}</b> · {q.text} {q.why} Подходит: {q.expected.join(" / ")}.</p>)}
        {run.result.documents.map(row => <p key={row.title}><b>{row.title} · {row.status}</b>. {row.detail}</p>)}
        {run.observations && Object.keys(run.observations).length > 0 && <p>Подтверждённые отметки и уровни: {Object.values(run.observations).join(" · ")}.</p>}
        <details><summary className="cursor-pointer font-semibold">Результаты по критериям</summary>
          <ul className="mt-2 space-y-1">{run.result.criteria.map(row => <li key={row.id}>
            {row.title} · вес {row.weight} · {row.status}{row.points !== null && ` · учебная проверка: ${row.points}`}
          </li>)}</ul>
        </details>
        {!!run.result.corrections?.length && <ul>{run.result.corrections.map((item, i) => <li key={i}>Дополнение наставника · {time(item.at)} · {item.note}</li>)}</ul>}
        {mentor && run.phase === "done" && <label>Дополнение к разбору с основанием
          <Textarea maxLength={2000} value={correction} onChange={e => setCorrection(e.target.value)} />
          {button("Сохранить дополнение в истории", { type: "correction", value: correction }, !correction.trim())}
        </label>}
        <p>Официальный итог не вычисляется. Критерии без проверки остаются открытыми.</p>
        <Link className="underline" href={`/poligon/v/learn/${run.result.lesson}`}>Повторить урок</Link>
        {run.documents && <div className="flex flex-wrap gap-3">
          {["act", "report", "checklist", "journal"].map((kind, i) => <a key={kind} className="underline"
            href={`${endpoint}/document?id=${run.id}&kind=${kind}`}>{["Скачать акт PDF", "Скачать отчёт", "Скачать чек-лист", "Скачать журнал"][i]}</a>)}
        </div>}
      </div>}
      {!isClosed(run.phase) && (mentor ? <details>
        <summary className="cursor-pointer">Остановить занятие</summary>
        <label className="block py-2">Причина остановки<Input value={stopReason} onChange={e => setStopReason(e.target.value)} /></label>
        <p className="mb-2 text-sm">Если уже внесли неисправность, верните исходное состояние по закрытой карточке.</p>
        {button("Подтвердить остановку", { type: "cancel", value: stopReason }, !stopReason.trim())}
      </details> : run.mode !== "mentor" && button("Остановить попытку", { type: "cancel" }))}
      <Button variant="ghost" size="sm" onClick={() => setRun(null)}>К списку попыток</Button>
    </section>}
    <section className="surface-card flex flex-col gap-2 p-4">
      <h2 className="font-semibold">Мои результаты и ошибки</h2>
      {!runs.length && <p className="text-sm">Попыток пока нет.</p>}
      {runs.map(item => <Button key={item.id} variant="outline" size="sm" className="h-auto justify-start whitespace-normal text-left" disabled={pending}
        onClick={() => request(`${endpoint}?id=${item.id}${mentor ? "&mentor=1" : ""}`)}>
        {activityNames[item.activity]} · {stageNames[item.phase]} · {new Date(item.createdAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}
        {mentor && ` · ${students.find(s => s.id === item.userId)?.name ?? "Ученик"}`}
      </Button>)}
    </section>
  </div>;
}
