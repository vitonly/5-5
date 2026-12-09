"use client";

/*
 * Рабочее место попытки: таймер, загрузка файлов, комментарий тренеру, кнопка «Сдать».
 * Файлы сохраняются в попытку сразу после загрузки — если закрыть вкладку, ничего не пропадёт.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { uploadAppFile } from "@/lib/upload-client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { HoldButton } from "@/components/fx/HoldButton";
import { cn } from "@/lib/utils";
import type { AttemptFile } from "@/lib/poligon/core";
import type { Deliverable, WorkbookId } from "@/lib/poligon/types";
import type { Workbook } from "@/lib/poligon/a-practicum";
import { WorkbookView } from "./workbooks/WorkbookView";

/** Секунды → «1:05:09» */
function clock(totalSec: number) {
  const s = Math.abs(Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

export function AttemptWorkspace({
  attemptId,
  championship,
  deadlineAt,
  graceMin,
  initialFiles,
  initialText,
  deliverables,
  workbook,
  initialWorkbook,
}: {
  attemptId: string;
  championship: boolean;
  deadlineAt: string;
  graceMin: number;
  initialFiles: AttemptFile[];
  initialText: string;
  deliverables: Deliverable[];
  /** Тетрадь-практикум варианта (если есть) */
  workbook?: WorkbookId;
  initialWorkbook?: Workbook;
}) {
  const router = useRouter();
  const [files, setFiles] = useState(initialFiles);
  const [text, setText] = useState(initialText);
  const [uploading, setUploading] = useState<string | null>(null);
  // Время считаем только в браузере, чтобы сервер и браузер не спорили о секундах
  const [now, setNow] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Тетрадь сохраняем не на каждую букву, а через 1,5 секунды после последнего изменения
  const wbRef = useRef<Workbook>(initialWorkbook ?? {});
  const wbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [saved, setSaved] = useState("Все изменения сохранены");

  // Запросы идут по очереди: медленный старый ответ не перезапишет новый текст.
  const saveWorkbook = useCallback((w: Workbook) => {
    setSaved("Сохраняю…");
    const job = saveQueue.current.catch(() => undefined).then(async () => {
      const res = await fetch(`/api/poligon/attempts/${attemptId}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workbook: w }),
      });
      if (!res.ok) throw new Error("Не получилось сохранить тетрадь");
      if (JSON.stringify(wbRef.current) === JSON.stringify(w)) {
        setSaved("Все изменения сохранены");
        try { localStorage.removeItem(`startplus:b-draft:${attemptId}`); } catch { /* Хранилище может быть выключено в браузере. */ }
      }
    });
    saveQueue.current = job;
    job.catch(() => { setSaved("Не сохранено — нажми «Сохранить сейчас»"); toast.error("Тетрадь не сохранилась. Повтори сохранение."); });
    return job;
  }, [attemptId]);

  useEffect(() => {
    // Первое значение — через 0 мс, дальше раз в секунду
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  const deadline = new Date(deadlineAt).getTime();
  const left = now === null ? null : (deadline - now) / 1000;
  const closed = championship && left !== null && left < -graceMin * 60;

  async function save(next: { files?: AttemptFile[]; textAnswer?: string; workbook?: Workbook; submit?: boolean }) {
    const job = saveQueue.current.catch(() => undefined).then(async () => {
      const res = await fetch(`/api/poligon/attempts/${attemptId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      }).catch(() => null);
      const data = (await res?.json().catch(() => ({}))) as { error?: string };
      if (!res?.ok) {
        toast.error(data?.error ?? "Не получилось сохранить. Проверь интернет.");
        return false;
      }
      return true;
    });
    saveQueue.current = job;
    return job;
  }

  const onWorkbook = useCallback(
    (w: Workbook) => {
      wbRef.current = w;
      setSaved("Есть несохранённые изменения");
      if (wbTimer.current) clearTimeout(wbTimer.current);
      wbTimer.current = setTimeout(() => { void saveWorkbook(w).catch(() => undefined); }, 600);
    },
    [saveWorkbook]
  );

  async function onPick(list: FileList | null) {
    if (!list?.length) return;
    let next = files;
    for (const file of Array.from(list)) {
      setUploading(file.name);
      try {
        const { url } = await uploadAppFile(file);
        next = [...next, { name: file.name, url }];
        setFiles(next);
      } catch (e) {
        toast.error(`${file.name}: ${e instanceof Error ? e.message : "ошибка загрузки"}`);
      }
    }
    setUploading(null);
    if (inputRef.current) inputRef.current.value = "";
    if (await save({ files: next })) toast.success("Файлы сохранены");
  }
  const flushWorkbook = useCallback(async () => {
    if (wbTimer.current) clearTimeout(wbTimer.current);
    await saveWorkbook(wbRef.current);
  }, [saveWorkbook]);

  async function remove(url: string) {
    const next = files.filter((f) => f.url !== url);
    setFiles(next);
    await save({ files: next });
  }

  /** Сдача после удержания кнопки: true — получилось (на кнопке появится галочка) */
  async function submit() {
    if (!files.length && !workbook) {
      toast.error("Сначала загрузи файлы");
      return false;
    }
    if (wbTimer.current) clearTimeout(wbTimer.current);
    await saveQueue.current.catch(() => undefined);
    const done = await save({ files, textAnswer: text, submit: true, ...(workbook ? { workbook: wbRef.current } : {}) });
    if (!done) return false;
    toast.success("Сдано! Тренер получил уведомление.");
    // Обновляем страницу, когда галочку уже увидели
    setTimeout(() => router.refresh(), 900);
    return true;
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Таймер */}
      <div
        className={cn(
          "surface-card sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-3",
          left !== null && left < 0 && "border-[var(--danger-border)]",
          left !== null && left >= 0 && left < 15 * 60 && "border-[var(--warning-border)]"
        )}
      >
        <div>
          <p className="text-[12px] font-medium text-[var(--text-3)]">
            {championship ? "Жёсткий таймер — как на чемпионате" : "Мягкий таймер — тренировка"}
          </p>
          <p
            className={cn(
              "font-mono-num text-[28px] font-bold leading-tight",
              left !== null && left < 0 ? "text-[var(--danger)]" : "text-[var(--text)]"
            )}
          >
            {left === null ? "…" : left >= 0 ? clock(left) : `+${clock(-left)}`}
          </p>
        </div>
        <p className="max-w-[44ch] text-[13px] text-[var(--text-2)]">
          {left === null
            ? ""
            : left >= 0
              ? left < 15 * 60
                ? "Меньше 15 минут! Сохрани файлы и загрузи их сюда."
                : "Делай перерыв раз в час. Файлы можно загружать по ходу работы."
              : championship
                ? closed
                  ? "Время вышло. Сдать уже нельзя — как на площадке."
                  : `Время вышло! Есть ${graceMin} мин, чтобы загрузить файлы и нажать «Сдать».`
                : "Время вышло. Можно сдать — опоздание будет отмечено в отчёте."}
        </p>
      </div>

      {workbook && !closed && <WorkbookView id={workbook} initial={initialWorkbook ?? {}} onChange={onWorkbook} attemptId={attemptId} onFlush={flushWorkbook} />}
      {workbook && !closed && <div className="flex flex-wrap items-center gap-3 text-[14px]"><span role="status">{saved}</span><Button variant="outline" onClick={() => { if (wbTimer.current) clearTimeout(wbTimer.current); void saveWorkbook(wbRef.current).catch(() => undefined); }}>Сохранить сейчас</Button></div>}

      {/* Что сдать. В «Модуле А за 4 часа» файлы загружаются внутри каждого задания — общий блок не нужен */}
      {workbook !== "a-four" && (
      <section className="surface-card p-4">
        <h2 className="mb-2 text-[17px]">{workbook?.startsWith("b-practice-") ? "Файлы Excel и PowerPoint для проверки" : workbook ? "Файлы (если делал что-то в Word или PowerPoint)" : "Загрузи результат"}</h2>
        <ul className="mb-3 flex list-disc flex-col gap-0.5 pl-5 text-[14px] text-[var(--text-2)]">
          {deliverables.map((d) => (
            <li key={d.name}>
              {d.name} ({d.formats})
            </li>
          ))}
        </ul>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          accept=".xlsx,.xls,.csv,.ods,.docx,.doc,.pdf,.pptx,.ppt,.odt,.odp,.txt,.png,.jpg,.jpeg,.mp4,.avi,.mov,.webm"
          onChange={(e) => onPick(e.target.files)}
        />
        <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={!!uploading || closed}>
          {uploading ? `Загружаю ${uploading}…` : "Выбрать файлы"}
        </Button>
        <p className="mt-1.5 text-[12px] text-[var(--text-3)]">Документы и таблицы — до 64 МБ, видео — до 300 МБ.</p>

        {files.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1.5">
            {files.map((f) => (
              <li
                key={f.url}
                className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--surface-muted)] px-3 py-2 text-[14px]"
              >
                <a href={f.url} className="min-w-0 truncate text-[var(--text)] underline" download>
                  {f.name}
                </a>
                <Button variant="ghost" size="sm" onClick={() => remove(f.url)} disabled={closed}>
                  Убрать
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      {/* Комментарий */}
      <section className="surface-card p-4">
        <h2 className="mb-2 text-[17px]">Комментарий тренеру (необязательно)</h2>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => save({ textAnswer: text })}
          rows={4}
          placeholder="Что не успел, где сомневаешься, какие ловушки нашёл…"
          disabled={closed}
        />
      </section>

      <div>
        {/* Удерживать, а не просто нажать: после сдачи файлы уже не поменять */}
        <HoldButton
          size="lg"
          onConfirm={submit}
          disabled={closed || !!uploading || (!files.length && !workbook)}
          holdText="Держи — сдаю…"
          loadingText="Сдаю…"
          successText="Сдано"
          hint="Удерживай — после сдачи файлы не поменять"
          celebrate
        >
          Сдать на проверку
        </HoldButton>
      </div>
    </div>
  );
}
