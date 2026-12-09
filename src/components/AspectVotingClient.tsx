"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/home/Avatar";
import { Button } from "@/components/ui/button";
import { VIBE_LABELS } from "@/lib/labels";
import { MAX_ASPECT_SCORE, parseAspectScores, SKILL_ASPECTS, type AspectScores, type SkillAspect } from "@/lib/rating-aspects";
import type { PublicUser } from "@/lib/public-user";
import { cn, displayName } from "@/lib/utils";
import type { VibeValue } from "@prisma/client";

type Ballot = { aspects?: Partial<AspectScores>; vibe?: VibeValue };
const tiltOptions: VibeValue[] = ["STABLE", "UNSURE", "TILT"];
const completeBallot = (ballot?: Ballot) => Boolean(ballot?.vibe && parseAspectScores(ballot.aspects));

export function AspectVotingClient({ seasonId, seasonLabel, students, initial, preview = false, individual = false, lateOnly = false }: {
  seasonId: string; seasonLabel: string; students: PublicUser[]; initial: Record<string, Ballot>; preview?: boolean; individual?: boolean; lateOnly?: boolean;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(() =>
    (individual ? students[0] : students.find(student => !completeBallot(initial[student.id])) ?? students[0])?.id ?? "");
  const [saved, setSaved] = useState(initial);
  const [drafts, setDrafts] = useState<Record<string, Ballot>>({});
  const [pending, setPending] = useState(false);
  const working = useRef(false);
  const focusNext = useRef(false);
  const playerHeading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const selected = students.find(student => student.id === selectedId);
  const draft = drafts[selectedId] ?? saved[selectedId] ?? {};
  const completed = students.filter(student => completeBallot(saved[student.id])).length;
  const answered = SKILL_ASPECTS.filter(({ id }) => draft.aspects?.[id] !== undefined).length;

  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    playerHeading.current?.focus();
  }, [selectedId]);

  function chooseAspect(id: SkillAspect, value: number | null) {
    setNotice("");
    setDrafts(previous => {
      const current = previous[selectedId] ?? saved[selectedId];
      return { ...previous, [selectedId]: { ...current, aspects: { ...current?.aspects, [id]: value } } };
    });
  }
  function chooseTilt(vibe: VibeValue) {
    setNotice("");
    setDrafts(previous => ({ ...previous, [selectedId]: { ...(previous[selectedId] ?? saved[selectedId]), vibe } }));
  }
  async function save() {
    const aspects = parseAspectScores(draft.aspects);
    const vibe = draft.vibe;
    if (!aspects || !vibe || working.current) return;
    working.current = true;
    setPending(true);
    setNotice("");
    setError(false);
    try {
      if (!preview) {
        const response = await fetch("/api/ratings", { method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seasonId, targetId: selectedId, aspects, vibe, action: individual ? "individualRating" : undefined }) });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || "Не удалось сохранить оценку");
        }
        if (individual) {
          const result = await response.json();
          setNotice(`Сила игрока: ${result.finalRating}`);
        }
        router.refresh();
      }
      setSaved(previous => ({ ...previous, [selectedId]: { aspects, vibe } }));
      setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => id !== selectedId)));
      if (!individual) {
        const position = students.findIndex(student => student.id === selectedId);
        const next = [...students.slice(position + 1), ...students.slice(0, position)]
          .find(student => !completeBallot(saved[student.id]));
        if (next) {
          focusNext.current = true;
          setSelectedId(next.id);
          setNotice(`Оценка сохранена. Следующий игрок — ${displayName(next)}.`);
        } else {
          setNotice("Оценка сохранена. Все игроки оценены.");
        }
      }
    } catch (e) { setError(true); setNotice(e instanceof Error ? e.message : "Не удалось сохранить оценку"); }
    finally { working.current = false; setPending(false); }
  }

  if (!selected) return <p className="surface-card p-4">Нет игроков для оценки.</p>;

  return <div className="space-y-4">
    <section className="surface-card p-4 sm:p-5">
      <p className="text-sm font-medium text-[var(--text-3)]">{seasonLabel}</p>
      <h2 className="text-xl font-semibold">{individual ? "Личная оценка тренера" : lateOnly ? "Оценка новых игроков" : "Оценка игроков"}</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">{individual
        ? "Для учеников вне списка сезонного голосования. Сила обновляется при сохранении."
        : `Оценено ${completed} из ${students.length}. Сила по голосам применяется после закрытия голосования.`}</p>
      <label className="mt-4 flex flex-col gap-1 text-sm font-medium">Кого оценить
        <select value={selectedId} disabled={pending} onChange={event => { setSelectedId(event.target.value); setNotice(""); }}
          className="w-full rounded-[var(--radius-control)] border border-[var(--border-field)] bg-[var(--surface)] px-3 py-2 sm:max-w-sm">
          {students.map(student => <option key={student.id} value={student.id}>
            {displayName(student)}{saved[student.id]?.vibe ? " · оценён" : ""}{drafts[student.id] ? " · черновик" : ""}
          </option>)}
        </select>
      </label>
    </section>
    <form onSubmit={event => { event.preventDefault(); void save(); }} className="surface-card space-y-4 p-4 sm:p-5">
      <header className="flex items-center gap-3">
        <Avatar photoUrl={selected.photoUrl} firstName={selected.firstName} lastName={selected.lastName} size={46} />
        <div><h3 ref={playerHeading} tabIndex={-1} className="scroll-mt-24 text-lg font-semibold">{displayName(selected)}</h3>
          <p className="text-sm text-[var(--text-3)]">1 — редко получается, 2 — часто нужна помощь, 3 — получается с ошибками, 4 — обычно получается, 5 — получается уверенно.</p>
        </div>
      </header>
      {SKILL_ASPECTS.map(({ id, label, question }) => <fieldset key={id} disabled={pending} className="border-t border-[var(--border)] pt-3">
        <legend className="pr-2 font-semibold">{label}</legend>
        <p className="mb-2 text-sm text-[var(--text-2)]">{question}</p>
        <div className="grid max-w-md grid-cols-5 gap-1.5">
          {Array.from({ length: MAX_ASPECT_SCORE }, (_, index) => index + 1).map(value => <button key={value} type="button"
            aria-label={`${label}: ${value}`} aria-pressed={draft.aspects?.[id] === value}
            onClick={() => chooseAspect(id, value)} className={cn("min-h-9 rounded border border-[var(--border)] px-1 text-sm",
              draft.aspects?.[id] === value ? "bg-[var(--points-bg)] font-bold text-[var(--points-ink)]" : "hover:bg-[var(--control)]")}>{value}</button>)}
        </div>
        <button type="button" aria-pressed={draft.aspects?.[id] === null}
          className={cn("mt-1.5 min-h-9 rounded px-2 text-sm underline", draft.aspects?.[id] === null && "bg-[var(--points-bg)] font-semibold")}
          onClick={() => chooseAspect(id, null)}>Не могу оценить</button>
      </fieldset>)}
      <fieldset disabled={pending} className="border-t border-[var(--border)] pt-3">
        <legend className="pr-2 font-semibold">Подвержен ли игрок тильту?</legend>
        <div className="flex flex-wrap gap-2">
          {tiltOptions.map(value => <Button key={value} type="button" size="sm" variant="outline"
            aria-pressed={draft.vibe === value} className={cn(draft.vibe === value && "bg-[var(--points-bg)] text-[var(--points-ink)]")}
            onClick={() => chooseTilt(value)}>{VIBE_LABELS[value]}</Button>)}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || answered !== SKILL_ASPECTS.length || !draft.vibe || !drafts[selectedId]}>
          {pending ? "Сохраняю…" : "Сохранить оценку"}
        </Button>
        <span className="text-sm text-[var(--text-3)]">{answered}/6 аспектов{draft.vibe ? " · тильт отмечен" : ""}</span>
        {notice && <p className="text-sm" role={error ? "alert" : "status"}>{notice}</p>}
      </div>
    </form>
  </div>;
}
