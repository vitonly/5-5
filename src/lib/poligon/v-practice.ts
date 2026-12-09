import { FAULTS, PREPARATION, QUESTIONS, type Fault } from "./v-practice-bank";
import { documentExtraFields, documentFields, mentorUtilities, reportSections } from "./v-practice-labels";
import { actSections } from "./v-act-form";
import { CRITERIA } from "../../content/poligon/criteria";

export const activities = ["prep", "fault", "cmd", "where", "docs", "safety", "full"] as const;
export type Activity = typeof activities[number];
export type Mode = "study" | "exam" | "mentor";
type Phase = "setup" | "prep" | "fault-setup" | "fault" | "quiz" | "docs" | "done" | "cancelled";
export type Action = { type: string; value?: unknown; key?: string };
type Event = { type: string; key?: string; value?: string; at: number };
type Question = typeof QUESTIONS.where[number];
type Criterion = (typeof CRITERIA.v.tasks)[number]["aspects"][number];
export type Snapshot = { version: number; fault: Fault | null; prep: typeof PREPARATION; questions: Question[]; station: string;
  criteria: Criterion[]; causes: string[]; profile?: string };
export type State = {
  phase: Phase; start: number | null; found: number | null; restored: number | null; verified: number | null;
  end: number | null; hints: number; repaired: boolean; diagnosed: boolean; log: Event[]; opened?: number; diagnosisEnd?: number;
  settings: Record<string, string>; checked: string[]; answers: Record<string, number>;
  documents: Record<string, string> | null; draft?: Record<string, string>; observations: Record<string, string>; issues: string[];
  corrections?: { author: string; at: number; note: string }[];
};
export type Attempt = { activity: Activity; mode: Mode; snapshot: Snapshot; state: State };

export const objectiveTiming = (start: number | null, found: number | null, restored: number | null) => ({
  searchMs: start !== null && found !== null ? found - start : null,
  repairMs: found !== null && restored !== null && restored >= found ? restored - found : null,
  within20: start !== null && found !== null ? found - start <= 1_200_000 : null,
  under10: found !== null && restored !== null && restored >= found ? restored - found < 600_000 : null,
});

export function makeSnapshot(fault: Fault | null, activity: Activity, seed: number): Snapshot {
  if (fault) {
    const size = fault.fixes.length;
    const offset = seed % size;
    fault = { ...fault, fixes: [...fault.fixes.slice(offset), ...fault.fixes.slice(0, offset)],
      correct: fault.correct.map(index => (index - offset + size) % size) };
  }
  const questions = activity === "where" ? QUESTIONS.where : activity === "safety" || activity === "full" ? QUESTIONS.safety : [];
  const prep = ["prep", "full"].includes(activity) ? PREPARATION.map((item, index) =>
    seed % 2 === 1 && index % 3 === 2 ? { ...item, initial: item.expected } : item) : [];
  const causes = fault ? [...new Set([fault.cause, ...FAULTS.filter(item => item.category === fault.category).map(item => item.cause),
    "Неверно выбрано устройство", "Устройство отключено в системе", "Другое приложение использует устройство"])]
    .sort((a, b) => a.localeCompare(b, "ru")) : [];
  return { version: 2, fault, prep, questions, station: `Учебное место ${1 + seed % 9}`,
    criteria: CRITERIA.v.tasks.flatMap(task => task.aspects), causes };
}

export function chooseFault(pool: Fault[], history: { id: string; errors: number }[], seed: number) {
  const remaining = pool.length > 1 ? pool.filter(fault => fault.id !== history[0]?.id) : pool;
  const weighted = remaining.flatMap(fault => Array<Fault>(1 + Math.min(4, history.filter(h => h.id === fault.id && h.errors > 0).length)).fill(fault));
  return weighted[seed % weighted.length] ?? null;
}

export function initialState(activity: Activity, mode: Mode, snapshot: Snapshot, at: number): State {
  const phase = mode === "mentor" ? "setup" : activity === "prep" || activity === "full" ? "prep"
    : snapshot.questions.length ? "quiz" : "fault";
  return { phase, start: phase === "fault" ? at : null, found: null, restored: null, verified: null,
    end: null, hints: 0, repaired: false, diagnosed: false, log: [], opened: at,
    settings: Object.fromEntries(snapshot.prep.map(p => [p.id, p.initial])), checked: [], answers: {},
    documents: null, observations: {}, issues: [] };
}

function demand(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
const commandIndex = (fault: Fault, value: string) => fault.checks.findIndex(check =>
  check.command === normalized(value) || (normalized(value) === "ipconfig" && check.command === "ipconfig /all"));

export const localDate = (ms: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(ms);

export function allowedFacts({ state, snapshot }: Attempt) {
  return {
    station: snapshot.station,
    date: localDate(state.start ?? state.opened ?? state.log[0]?.at ?? state.end ?? 0),
    diagnosis: state.log.filter(event => event.type === "check" || event.type === "command").map(event => event.value ?? ""),
    actions: state.log.filter(event => event.type === "fix" || event.type === "setting").map(event => event.value ?? ""),
    verification: state.log.filter(event => event.type === "verification" || event.type === "prep-check").map(event => event.value ?? ""),
  };
}

export function documentReview(attempt: Attempt) {
  const { state, snapshot, mode } = attempt;
  if (!state.documents) return [];
  const docs = state.documents;
  const facts = allowedFacts(attempt);
  const rows = Object.entries(documentFields)
    .filter(([key]) => snapshot.version < 2 || key !== "conclusion")
    .filter(([key]) => snapshot.fault || !["symptom", "cause"].includes(key))
    .map(([key, title]) => {
      const answer = docs[key]?.trim();
      if (!answer) return { title, status: "Ошибка", detail: "Поле пустое." };
      const expected = key === "station" ? facts.station : key === "date" ? facts.date : null;
      if (expected) return normalized(answer) === normalized(expected)
        ? { title, status: "Подтверждено", detail: "Совпадает с попыткой." }
        : { title, status: "Ошибка", detail: `В записи попытки указано «${expected}».` };
      if (mode !== "mentor" && key === "cause") {
        return normalized(answer) === normalized(snapshot.fault?.cause ?? "")
          ? { title, status: "Подтверждено", detail: "Совпадает с причиной в журнале." }
          : { title, status: "Проверит наставник", detail: "Свободная формулировка сопоставляется со сценарием вручную." };
      }
      const relevant = key === "diagnosis" || key === "actions" || key === "verification" ? facts[key] : [];
      return { title, status: "Проверит наставник", detail: relevant.length
        ? `Сверь формулировку с журналом: ${relevant.join(" · ")}.`
        : "Свободный текст требует смысловой проверки. Для этого поля нет подтверждающего события в журнале." };
    });
  if (snapshot.version >= 2) {
    for (const section of actSections) {
      const incomplete = section.rows.filter(item => {
        const mark = docs[`act-${item.id}-mark`];
        return !["ОК", "Не ОК", "Не проверено"].includes(mark) ||
          (mark !== "Не проверено" && !docs[`act-${item.id}-fact`]);
      });
      rows.push({ title: `Акт · ${section.title}`, status: incomplete.length ? "Ошибка" : "Проверит наставник",
        detail: incomplete.length ? `Нужна отметка и фактическое состояние для проверенных строк: ${incomplete.map(item => item.id).join(", ")}.`
          : "Отметки заполнены. Фактическое состояние проверяет наставник." });
    }
  }
  if (state.start !== null) {
    for (const [key, title, expected] of [
      ["started", "Начало", state.start], ["found", "Обнаружение", state.found], ["restored", "Восстановление", state.restored],
    ] as const) {
      const value = docs[key]?.trim();
      const expectedTime = expected === null ? "" : localTime(expected);
      rows.push({ title, status: value === expectedTime || (!value && !expectedTime) ? "Подтверждено" : "Ошибка",
        detail: expectedTime ? `Журнал: ${expectedTime} по Москве.` : "Событие не зафиксировано." });
    }
  }
  if (snapshot.version >= 2 && snapshot.fault) {
    const expected = { eliminated: state.restored !== null, operational: state.verified !== null };
    for (const [key, title] of [["eliminated", "Неисправность устранена"], ["operational", "Работоспособность восстановлена"]] as const) {
      const yesNo = expected[key] ? "Да" : "Нет";
      rows.push({ title, status: docs[key] === yesNo ? "Подтверждено" : "Ошибка",
        detail: expected[key] ? "Соответствующая отметка есть в журнале." : "Подтверждения в журнале нет." });
    }
    for (const section of reportSections) {
      for (const [key, title] of section.fields) {
        if (["faultType", "impact", "diagnosticUtilities", "methods", "diagnosticTools", "changes", "repairTools", "repairDuration"].includes(key)) {
          rows.push({ title, status: docs[key] ? "Проверит наставник" : "Ошибка",
            detail: docs[key] ? "Сопоставь запись с выполненными действиями." : "Укажи значение или отметь, что инструмент либо замена не потребовались." });
        }
      }
    }
  }
  if (mode !== "mentor" && snapshot.fault) {
    for (const [key, title, fact] of [
      ["evidenceDiagnosis", "Ссылка на диагностику", "diagnosis"], ["evidenceAction", "Ссылка на исправление", "actions"],
      ["evidenceVerification", "Ссылка на проверку результата", "verification"],
    ] as const) {
      const answer = docs[key];
      const valid = !!answer && facts[fact].includes(answer);
      rows.push({ title, status: valid ? "Подтверждено" : "Ошибка",
        detail: valid ? answer : "Указанное действие отсутствует в соответствующей части журнала попытки." });
    }
  }
  for (const item of snapshot.prep) {
    const answer = docs[`checklist-${item.id}`];
    const checked = mode === "mentor" ? !!state.observations[item.criterion] : state.checked.includes(item.id);
    const passes = checked && (mode === "mentor" || state.settings[item.id] === item.expected);
    const expected = passes ? "Подтверждено" : checked ? "Не соответствует" : "Не проверено";
    rows.push({ title: `Чек-лист · ${item.title}`, status: answer === expected ? "Подтверждено" : "Ошибка",
      detail: `По журналу: ${expected.toLowerCase()}.` });
  }
  return rows;
}

export const localTime = (ms: number) => new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", second: "2-digit",
}).format(ms);

export function transition(attempt: Attempt, action: Action, now: number): State {
  const { mode, activity, snapshot } = attempt;
  const state = structuredClone(attempt.state);
  const fault = snapshot.fault;
  const key = typeof action.key === "string" ? action.key : "";
  const value = typeof action.value === "string" ? action.value.trim().slice(0, 2000) : "";
  const number = typeof action.value === "number" && Number.isInteger(action.value) ? action.value : -1;
  const add = (type: string, message?: string) => state.log.push({ type, ...(key ? { key } : {}), ...(message ? { value: message } : {}), at: now });
  const close = (phase: "done" | "cancelled") => { state.phase = phase; state.end = now; add(phase); };
  demand(!["done", "cancelled"].includes(state.phase), "Попытка закрыта.");
  demand(state.log.length < 250, "Достигнут предел действий.");
  if (action.type === "cancel") {
    if (mode === "mentor") { demand(value, "Укажи причину остановки."); add("stop-reason", value); }
    if (state.phase === "fault") state.diagnosisEnd = now;
    close("cancelled"); return state;
  }
  if (mode === "mentor" && state.phase !== "docs") {
    if (action.type === "start" && state.phase === "setup") {
      demand(value === "confirmed", "Подтверди готовность рабочего места или воспроизведение симптома.");
      state.phase = activity === "fault" ? "fault" : "prep";
      if (state.phase === "fault") state.start = now;
      add("start");
    } else if (action.type === "prep-complete" && state.phase === "prep" && activity === "full") {
      state.phase = "fault-setup"; add("prep-finish");
    } else if (action.type === "start-diagnosis" && state.phase === "fault-setup" && activity === "full") {
      demand(value === "confirmed", "Подтверди, что неисправность воспроизвелась.");
      state.start = now; state.phase = "fault"; add("start");
    } else if (action.type === "observe" && ["prep", "fault"].includes(state.phase)) {
      demand(["notes", "utilities", "safety", "method", "independence", "prepQuality", "documentation", "reason", "v4-1", "v4-2", ...snapshot.prep.map(p => p.criterion)].includes(key), "Неизвестное наблюдение.");
      if (["method", "independence", "prepQuality", "documentation"].includes(key)) demand(/^[0-3]$/.test(value), "Выбери уровень 0–3.");
      if (key === "utilities") demand(!value || value.split(" · ").every(tool => mentorUtilities.includes(tool)), "Выбери утилиты из списка.");
      state.observations[key] = value; add("observe", value);
    } else if (state.phase === "fault" && ["found", "restored", "verified", "hint"].includes(action.type)) {
      if (action.type === "found" && state.found === null) {
        demand(value, "Запиши причину, названную учеником."); state.found = now; state.observations.reason = value; add("found", value);
      }
      if (action.type === "restored" && state.restored === null) { state.restored = now; add("restored"); }
      if (action.type === "verified" && state.verified === null) {
        demand(state.restored !== null && value, "Сначала отметь восстановление, затем укажи способ проверки.");
        state.verified = now; add("verification", value);
      }
      if (action.type === "hint") { state.hints++; add("hint"); }
    } else if (action.type === "finish" && ["prep", "fault"].includes(state.phase) && !(activity === "full" && state.phase === "prep")) {
      if (state.phase === "prep") add("prep-finish");
      else state.diagnosisEnd = now;
      state.phase = "docs"; add("mentor-finish");
    } else throw new Error("Это действие пока недоступно.");
    return state;
  }
  if (state.phase === "prep") {
    const item = snapshot.prep.find(p => p.id === key);
    if (action.type === "setting" && item && [item.initial, item.expected, item.other].includes(value)) {
      if (state.settings[key] !== value) { state.settings[key] = value; state.checked = state.checked.filter(id => id !== key); add("setting", `${item.title}: ${value}`); }
    } else if (action.type === "prep-check" && item) {
      state.checked = [...new Set([...state.checked, key])];
      add("prep-check", state.settings[key] === item.expected ? item.proof : `${item.title}: проверка не пройдена.`);
    } else if (action.type === "next") {
      state.issues.push(...snapshot.prep.flatMap(p => state.settings[p.id] !== p.expected
        ? [`${p.title}: нужно «${p.expected}».`] : !state.checked.includes(p.id) ? [`${p.title}: нет итоговой проверки.`] : []));
      state.phase = activity === "full" ? "fault" : "docs";
      if (state.phase === "fault") { state.start = now; add("start"); }
      else add("prep-finish");
    } else throw new Error("Выбери настройку или проверку.");
  } else if (state.phase === "fault" && fault) {
    if (action.type === "check" || action.type === "command" || action.type === "verification") {
      const index = action.type === "command" ? commandIndex(fault, value) : number;
      const check = fault.checks[index];
      demand(check && (action.type === "verification" ? check.verification : !check.verification), "Такой проверки нет. Используй команды задания.");
      add(action.type, `${check.command ?? check.label}: ${state.repaired ? check.after : check.before}`);
      if (!state.repaired && check.evidence) state.diagnosed = true;
      if (action.type === "verification" && state.repaired) state.verified ??= now;
    } else if (action.type === "cause") {
      demand(value && causeChoices(snapshot).includes(value), "Выбери причину.");
      add("cause", value);
      if (value === fault.cause && state.diagnosed && !state.repaired) state.found ??= now;
      if (value !== fault.cause) state.issues.push("Указана другая причина. Сверь ответ с журналом проверок.");
    } else if (action.type === "fix") {
      demand(fault.fixes[number] && !state.repaired, "Выбери доступное исправление.");
      add("fix", fault.fixes[number]);
      if (fault.correct.includes(number)) { state.repaired = true; state.restored = now; }
      else state.issues.push(`Действие «${fault.fixes[number]}» не устранило симптом.`);
    } else if (action.type === "hint" && mode === "study") { state.hints++; add("hint", fault.hint); }
    else if (action.type === "next") {
      state.diagnosisEnd = now;
      if (!state.repaired) state.issues.push("Работоспособность не восстановлена.");
      if (!state.verified) state.issues.push("Нет успешной проверки результата.");
      if (state.found === null) state.issues.push("Причина не подтверждена проверкой до исправления.");
      if (activity === "full") state.phase = "quiz";
      else if (activity === "docs") state.phase = "docs";
      else close("done");
    } else throw new Error("Это действие недоступно для неисправности.");
  } else if (state.phase === "quiz") {
    if (action.type === "answer") {
      demand(snapshot.questions[Number(key)]?.options[number], "Выбери один из ответов.");
      state.answers[key] = number; add("answer");
    } else if (action.type === "next") {
      if (activity === "full") state.phase = "docs";
      else close("done");
    } else throw new Error("Ответь на вопрос или сдай упражнение.");
  } else if (state.phase === "docs" && ["submit-docs", "save-docs"].includes(action.type)) {
    demand(action.value && typeof action.value === "object" && !Array.isArray(action.value), "Заполни поля документа.");
    const fields = Object.keys(documentFields).concat(documentExtraFields,
      actSections.flatMap(section => section.rows.flatMap(item => ["fact", "mark", "note"].map(part => `act-${item.id}-${part}`))),
      ["started", "found", "restored", "evidenceDiagnosis", "evidenceAction",
      "evidenceVerification", ...snapshot.prep.map(item => `checklist-${item.id}`)]);
    const submitted = action.value as Record<string, unknown>;
    state.draft = Object.fromEntries(fields.map(field => [field, typeof submitted[field] === "string" ? submitted[field].trim().slice(0, 2000) : ""]));
    if (action.type === "submit-docs") { state.documents = state.draft; close("done"); }
  } else throw new Error("Это действие сейчас недоступно.");
  return state;
}

export function causeChoices(snapshot: Snapshot) {
  return snapshot.causes;
}

export const judgeKeys: Record<string, string> = { "v1-8": "prepQuality", "v2-6": "method", "v2-7": "independence", "v3-3": "documentation" };

export function criterionResults(attempt: Attempt) {
  const { mode, snapshot, state } = attempt;
  const mentor = mode === "mentor";
  const timing = objectiveTiming(state.start, state.found, state.restored);
  return snapshot.criteria.map(criterion => {
    const item = snapshot.prep.find(p => p.criterion === criterion.id);
    let fact: boolean | null = null;
    let status = "Не проверено";
    if (item && !mentor && state.log.some(e => ["start", "prep-finish"].includes(e.type))) {
      fact = state.checked.includes(item.id) ? state.settings[item.id] === item.expected : null;
    }
    if (mentor && state.observations[criterion.id]) status = state.observations[criterion.id];
    if (criterion.id === "v2-1") fact = timing.within20;
    if (criterion.id === "v2-2") fact = state.verified === null ? null : true;
    if (criterion.id === "v2-3" && state.documents && snapshot.fault) {
      fact = ["symptom", "cause", "diagnosis", "actions", "verification"].every(key => !!state.documents?.[key]);
    }
    if (criterion.id === "v2-4") fact = timing.under10;
    if (criterion.id === "v2-5" && !mentor && state.log.some(event => event.type === "command" || event.type === "check")) fact = true;
    if (criterion.id === "v2-5" && mentor && state.observations.utilities) status = `Отмечено наставником: ${state.observations.utilities}`;
    if (criterion.id === "v3-1" && state.documents && snapshot.prep.length) {
      fact = !!state.documents.station && !!state.documents.date && snapshot.prep.every(p => !!state.documents?.[`checklist-${p.id}`]);
    }
    if (criterion.id === "v3-2" && state.documents && snapshot.fault) fact = !!state.documents.date && !!state.documents.station && !!state.documents.symptom;
    if (criterion.type === "S" && mentor && state.observations[judgeKeys[criterion.id]]) status = `Уровень ${state.observations[judgeKeys[criterion.id]]} из 3 по наблюдениям наставника`;
    if (fact !== null) status = fact ? "Подтверждено" : "Условие не выполнено";
    return { id: criterion.id, title: criterion.title, weight: criterion.weight, status,
      points: fact === null || state.phase === "cancelled" ? null : fact ? criterion.weight : 0 };
  });
}

export function practiceView(attempt: Attempt, revealMentor = false) {
  const { snapshot, state, mode, activity } = attempt;
  const { fault } = snapshot;
  const closed = state.phase === "done" || state.phase === "cancelled";
  const mentor = mode === "mentor";
  const lesson = fault?.category === "Сеть" ? "v-l4" : fault?.category === "Звук" ? "v-l5" : "v-l3";
  return {
    activity, mode, phase: state.phase, station: snapshot.station, profile: snapshot.profile, version: snapshot.version,
    symptom: fault?.symptom, category: mode === "exam" && !closed ? undefined : fault?.category,
    opened: state.opened, start: state.start, hints: state.hints, found: state.found, restored: mentor && !revealMentor && !closed ? null : state.restored,
    verified: state.verified, end: state.end,
    prepStart: snapshot.prep.length ? mentor ? state.log.find(e => e.type === "start")?.at : state.opened : undefined,
    prepEnd: state.log.find(e => e.type === "prep-finish")?.at ??
      (!mentor && snapshot.prep.length ? state.log.find(e => e.type === "start")?.at : undefined),
    diagnosisEnd: state.diagnosisEnd,
    checks: mentor || !fault ? [] : fault.checks.map(({ label, command, verification }) => ({ label, command, verification })),
    fixes: mentor ? [] : fault?.fixes ?? [], causes: mentor ? [] : causeChoices(snapshot),
    prep: snapshot.prep.map(p => ({ id: p.id, title: p.title, criterion: p.criterion,
      options: mentor ? [] : [...new Set([p.initial, p.expected, p.other])].sort(),
      requirement: mentor ? undefined : p.expected, current: mentor ? undefined : state.settings[p.id], checked: state.checked.includes(p.id) })),
    questions: snapshot.questions.map(({ text, options }) => ({ text, options })), answers: state.answers,
    log: mentor && !revealMentor && !closed ? [] : state.log.filter(e => revealMentor || e.type !== "observe"),
    documents: closed ? state.documents : undefined, draft: state.phase === "docs" ? state.draft : undefined,
    facts: state.phase === "docs" || closed ? allowedFacts(attempt) : undefined,
    mentorCard: revealMentor && fault?.mentor ? {
      ...fault.mentor, diagnosis: fault.checks.filter(check => !check.verification).map(check => check.label),
      repairs: fault.correct.map(index => fault.fixes[index]),
      verification: fault.checks.find(check => check.verification)?.label,
    } : undefined,
    observations: revealMentor || closed ? state.observations : undefined,
    judgeCriteria: revealMentor ? snapshot.criteria.filter(row => row.type === "S").map(row => ({ key: judgeKeys[row.id], title: row.title, weight: row.weight, levels: row.levels })) : [],
    result: closed ? {
      cause: fault?.cause, explanation: fault?.explanation, lesson, timing: objectiveTiming(state.start, state.found, state.restored),
      issues: state.issues, documents: documentReview(attempt), criteria: criterionResults(attempt), corrections: state.corrections,
      questions: snapshot.questions.map((question, i) => ({ text: question.text, why: question.why,
        correct: question.correct.includes(state.answers[i]), expected: question.correct.map(index => question.options[index]) })),
    } : undefined,
  };
}

export type PracticeView = ReturnType<typeof practiceView>;
