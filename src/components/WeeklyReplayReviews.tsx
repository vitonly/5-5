"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WEEKLY_ACTIVITY } from "@/lib/weekly-activity-rules";

export type ReviewRow = { id: string; matchId: string; takeaway: string; author?: string; status: "pending" | "accepted" | "declined" };

export function WeeklyReplayReviews({ enabled, coach, reviews, preview = false }: {
  enabled: boolean; coach: boolean; reviews: ReviewRow[]; preview?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [match, setMatch] = useState("");
  const [takeaway, setTakeaway] = useState("");
  const [notice, setNotice] = useState("");
  const [sampleRows, setSampleRows] = useState(reviews);

  async function submit(body: Record<string, unknown>) {
    setBusy(true);
    setNotice("");
    try {
      if (preview) {
        if (body.action === "review") setSampleRows(rows => rows.map(row => row.id === body.id
          ? { ...row, status: body.accept ? "accepted" : "declined" } : row));
        else setSampleRows(rows => [{ id: String(rows.length), matchId: match, takeaway, status: "pending" }, ...rows]);
      } else {
        const res = await fetch("/api/weekly-activity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Не удалось сохранить");
        router.refresh();
      }
      if (body.action === "submit") { setMatch(""); setTakeaway(""); }
      setNotice("Сохранено");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }

  return <section className="surface-card my-6 space-y-4 p-4 sm:p-5">
    <div>
      <h2 className="text-lg font-semibold">Еженедельные очки и разборы</h2>
      <p className="text-sm text-[var(--text-2)]">За {WEEKLY_ACTIVITY.reviews} принятых разборов за неделю начисляется +0,5 очка. <Link href="/rules#weekly-activity" className="underline">Все условия</Link></p>
    </div>
    {!enabled && <p className="text-sm">Начисления начнутся автоматически с открытием зимнего сезона 2026/27.</p>}
    {enabled && !coach && <form className="space-y-3" onSubmit={event => { event.preventDefault(); void submit({ action: "submit", match, takeaway }); }}>
      <label className="block text-sm font-medium">ID матча или ссылка OpenDota / Dotabuff
        <Input value={match} required onChange={event => setMatch(event.target.value)} />
      </label>
      <label className="block text-sm font-medium">Какой вывод ты сделал после просмотра?
        <textarea value={takeaway} required maxLength={3000} onChange={event => setTakeaway(event.target.value)}
          className="mt-1 block min-h-24 w-full rounded border border-[var(--border)] bg-[var(--surface)] p-2" />
      </label>
      <Button type="submit" disabled={busy || !match.trim() || !takeaway.trim()}>Отправить разбор</Button>
    </form>}
    {(preview ? sampleRows : reviews).map(row => <article key={row.id} className="space-y-1 border-t border-[var(--border)] pt-3 text-sm">
      <p>{row.author && <b>{row.author} · </b>}<Link className="underline" href={`https://www.opendota.com/matches/${row.matchId}`}>Матч {row.matchId}</Link>
        {" · "}{row.status === "accepted" ? "Принят" : row.status === "declined" ? "Отклонён" : "На проверке"}</p>
      <p className="whitespace-pre-wrap break-words">{row.takeaway}</p>
      {coach && enabled && row.status === "pending" && <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => submit({ action: "review", id: row.id, accept: true })}>Принять</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => submit({ action: "review", id: row.id, accept: false })}>Отклонить</Button>
      </div>}
    </article>)}
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </section>;
}
