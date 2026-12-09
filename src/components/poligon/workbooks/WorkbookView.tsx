"use client";

/*
 * Выбирает нужный тренажёр по id тетради.
 * Один компонент и для ученика (заполняет), и для тренера (смотрит, readOnly).
 */
import type { WorkbookId } from "@/lib/poligon/types";
import { A_WORKBOOK_PARTS, type Workbook } from "@/lib/poligon/a-practicum";
import { APracticum } from "./APracticum";
import { AFour } from "./AFour";
import { BTrainer } from "./BTrainer";
import Link from "next/link";
import { BPractice } from "./BPractice";

export function WorkbookView({
  id,
  initial,
  readOnly,
  onChange,
  attemptId,
  onFlush,
}: {
  id: WorkbookId;
  initial: Workbook;
  readOnly?: boolean;
  onChange?: (w: Workbook) => void;
  /** id попытки — нужен «Модулю А за 4 часа» для проверки файлов */
  attemptId?: string;
  onFlush?: () => Promise<void>;
}) {
  // Модуль А за 4 часа: задания по очереди в настоящих файлах
  if (id.startsWith("b-practice-")) return <BPractice id={id} initial={initial} readOnly={readOnly} onChange={onChange} attemptId={attemptId} onFlush={onFlush} />;
  if (id === "a-four") return <AFour initial={initial} readOnly={readOnly} onChange={onChange} attemptId={attemptId} />;
  const parts = A_WORKBOOK_PARTS[id];
  if (parts) return <APracticum initial={initial} readOnly={readOnly} onChange={onChange} parts={parts} />;
  if (id.startsWith("v-"))
    return <section className="surface-card p-4">
      <p>Сохранённые ответы прежней версии.</p>
      <dl className="my-3 space-y-2 break-words text-sm">
        {Object.entries(initial).map(([key, value]) => <div key={key}>
          <dt className="font-medium">{key}</dt><dd>{typeof value === "string" ? value : JSON.stringify(value)}</dd>
        </div>)}
      </dl>
      <Link className="underline" href="/poligon/v?tab=test">Открыть новую самостоятельную практику</Link>
    </section>;
  return <BTrainer id={id as "b-clean" | "b-calc" | "b-charts" | "b-pres"} initial={initial} readOnly={readOnly} onChange={onChange} />;
}
