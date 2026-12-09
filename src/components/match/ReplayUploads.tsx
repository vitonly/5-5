"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileVideo, Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { confirmAction } from "@/components/ui/confirm";
import { formatDuration } from "@/lib/replay";
import { mvpWeights, type MvpRanking } from "@/lib/card-mvp";

export type ReplaySummary = {
  gameNumber: number;
  durationSec: number;
  radiantScore: number;
  direScore: number;
  matched: number;
  total: number;
  unmatched: string[];
  mvpName?: string;
  mvpIssues?: string[];
  revision?: string;
  mvpAwardSeries?: string;
  mvpRows?: (MvpRanking[number] & {
    id: string | null;
    name: string;
    team: "RADIANT" | "DIRE";
    place: number;
    winner: boolean;
    awarded: boolean;
    candidate: boolean;
    kda: string;
  })[];
};

const mvpColumns = [
  ["heroDamage", "Урон по героям"], ["towerDamage", "Строения"], ["kda", "KDA"],
  ["participation", "Участие"], ["allyHealing", "Лечение"], ["controlSeconds", "Контроль"],
  ["visionSeconds", "Обзор"], ["saves", "Сейвы"],
] as const;
const formatMvpNumber = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format;

type Phase = { game: number; kind: "upload"; pct: number } | { game: number; kind: "parse" } | null;

/** Загрузка демок по играм сессии: прогресс загрузки → разбор на сервере → таблица на странице 5×5 */
export function ReplayUploads({
  sessionId,
  games,
  replays,
}: {
  sessionId: string;
  games: number[];
  replays: ReplaySummary[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>(null);
  const [choosing, setChoosing] = useState(false);

  const byGame = new Map(replays.map((r) => [r.gameNumber, r]));
  const busy = phase !== null || choosing;

  async function choose(replay: ReplaySummary, userId: string, name: string) {
    if (!(await confirmAction(`Назначить ${name} MVP карты ${replay.gameNumber}?`))) return;
    setChoosing(true);
    try {
      const response = await fetch("/api/matches/replay", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, gameNumber: replay.gameNumber, userId, revision: replay.revision }),
      });
      if (!response.ok) throw new Error((await response.json()).error || "Не удалось сохранить выбор");
      toast.success(`MVP карты ${replay.gameNumber} — ${name}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось сохранить выбор");
    } finally {
      setChoosing(false);
      router.refresh();
    }
  }

  function pick(game: number) {
    setTarget(game);
    inputRef.current?.click();
  }

  function upload(file: File, game: number) {
    if (!/\.dem(\.bz2|\.gz|\.zst)?$/i.test(file.name)) {
      toast.error("Нужен файл демки .dem (или .dem.bz2 / .zst с OpenDota/Dotabuff)");
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/matches/replay?sessionId=${encodeURIComponent(sessionId)}&gameNumber=${game}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setPhase({ game, kind: "upload", pct: Math.round((e.loaded / e.total) * 100) });
    };
    xhr.upload.onload = () => setPhase({ game, kind: "parse" });
    xhr.onload = () => {
      setPhase(null);
      let data: { error?: string; matched?: number; total?: number; unmatched?: string[] } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        toast.success(`Демка игры ${game} разобрана · игроков найдено ${data.matched ?? 0}/${data.total ?? 10}`);
        router.refresh();
      } else if (xhr.status === 413) {
        toast.error("Файл слишком большой для сервера — поднимите client_max_body_size в nginx");
      } else {
        toast.error(data.error || "Не удалось загрузить демку");
      }
    };
    xhr.onerror = () => {
      setPhase(null);
      toast.error("Ошибка сети при загрузке демки");
    };
    setPhase({ game, kind: "upload", pct: 0 });
    xhr.send(file);
  }

  async function remove(game: number) {
    if (!(await confirmAction(`Удалить статистику игры ${game}?`))) return;
    const res = await fetch(`/api/matches/replay?sessionId=${encodeURIComponent(sessionId)}&gameNumber=${game}`, {
      method: "DELETE",
    });
    if (res.ok) {
      toast.success("Статистика удалена");
      router.refresh();
    } else toast.error("Не удалось удалить");
  }

  return (
    <div className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-3">
      <div className="mb-2 flex items-center gap-2">
        <FileVideo className="h-4 w-4 text-[var(--admin)]" aria-hidden />
        <p className="text-sm font-semibold text-[var(--text)]">Демки игр</p>
        <span className="text-[12px] text-[var(--text-3)]">герои, K/D/A, нетворс и предметы появятся на странице 5×5</span>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".dem,.bz2,.gz,.zst"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f && target != null) upload(f, target);
        }}
      />
      <ul className="space-y-1.5">
        {games.map((g) => {
          const r = byGame.get(g);
          const active = phase?.game === g ? phase : null;
          return (
            <li key={g} className="flex flex-wrap items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--surface)] px-3 py-2 text-sm">
              <span className="w-16 shrink-0 font-medium">Игра {g}</span>
              <span className="min-w-0 flex-1 text-[13px]">
                {active ? (
                  active.kind === "upload" ? (
                    <span className="flex items-center gap-2 text-[var(--text-2)]">
                      Загрузка {active.pct}%
                      <span className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--control)]">
                        <span className="block h-full bg-[var(--admin)]" style={{ width: `${active.pct}%` }} />
                      </span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-[var(--text-2)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      Разбираю демку… (до минуты)
                    </span>
                  )
                ) : r ? (
                  <span className="flex flex-wrap items-center gap-x-2 text-[var(--success-ink)]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                    <span className="font-mono-num">
                      {r.radiantScore}:{r.direScore}
                      {r.durationSec > 0 && ` · ${formatDuration(r.durationSec)}`}
                    </span>
                    <span className={r.matched < r.total ? "text-[var(--warning-ink)]" : "text-[var(--text-3)]"}>
                      учеников найдено {r.matched}/{r.total}
                    </span>
                    {r.mvpName && <span>MVP карты: {r.mvpName}</span>}
                    {!r.mvpName && !r.mvpRows?.length && (
                      <span className="text-[var(--text-3)]">Расчёт MVP для этой демки отсутствует</span>
                    )}
                    {!!r.mvpIssues?.length && (
                      <span className="w-full text-[12px] text-[var(--warning-ink)]">
                        {r.mvpIssues.join(", ")}
                      </span>
                    )}
                    {r.unmatched.length > 0 && (
                      <span className="w-full text-[12px] text-[var(--text-3)]">
                        Без Steam ID в профиле: {r.unmatched.join(", ")}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-[var(--text-3)]">не загружена</span>
                )}
              </span>
              {!active && (
                <span className="flex shrink-0 gap-1">
                  <Button size="sm" variant={r ? "ghost" : "admin"} disabled={busy} onClick={() => pick(g)}>
                    <Upload aria-hidden />
                    {r ? "Заменить" : "Загрузить .dem"}
                  </Button>
                  {r && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label="Удалить статистику"
                      className="px-2 text-[var(--text-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                      onClick={() => remove(g)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </span>
              )}
              {!!r?.mvpRows?.length && (
                <details className="min-w-0 basis-full py-2" open={r.mvpRows.some(row => row.candidate) || undefined}>
                  <summary className="cursor-pointer font-semibold">
                    {r.mvpRows.some(row => row.candidate) ? "Ничья за MVP · выберите игрока" : "Расчёт MVP по игрокам"}
                  </summary>
                  <p className="my-2 text-xs text-[var(--text-3)]">В каждой колонке сверху баллы, снизу статистика из демки.</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead><tr>
                        <th scope="col" className="px-2 py-1">Место</th>
                        <th scope="col" className="px-2 py-1">Игрок</th>
                        <th scope="col" className="whitespace-nowrap px-2 py-1">Итог / 100</th>
                        {mvpColumns.map(([key, label]) => (
                          <th scope="col" key={key} className="whitespace-nowrap px-2 py-1">{label} / {mvpWeights[key]}</th>
                        ))}
                        <th scope="col" className="px-2 py-1">Награда</th>
                      </tr></thead>
                      <tbody>{r.mvpRows.map(row => (
                        <tr key={row.accountId} className="border-t border-[var(--border-soft)] align-top">
                          <td className="px-2 py-2">{row.place}</td>
                          <th scope="row" className="whitespace-nowrap px-2 py-2">
                            {row.name}{row.winner && " · MVP"}
                            <span className="block font-normal text-[var(--text-3)]">{row.team === "RADIANT" ? "Свет" : "Тьма"}</span>
                          </th>
                          <td className="px-2 py-2 font-semibold">{formatMvpNumber(row.score)}</td>
                          {mvpColumns.map(([key]) => (
                            <td key={key} className="whitespace-nowrap px-2 py-2">
                              {formatMvpNumber(row.contributions[key])}
                              <span className="block text-[var(--text-3)]">
                                {key === "participation" ? `${formatMvpNumber(row.values[key] * 100)}%`
                                  : key === "kda" ? row.kda
                                  : key === "controlSeconds" || key === "visionSeconds" ? `${formatMvpNumber(row.values[key])} с`
                                  : formatMvpNumber(row.values[key])}
                              </span>
                            </td>
                          ))}
                          <td className="whitespace-nowrap px-2 py-2">
                            {row.candidate && row.id ? (
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => choose(r, row.id!, row.name)}>Выбрать MVP</Button>
                            ) : row.awarded ? <>+0,5 <span className="block text-[var(--text-3)]">{r.mvpAwardSeries || "Школьный зачёт"}</span></>
                              : row.winner ? "Без начисления" : "—"}
                          </td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
