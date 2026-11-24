"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { displayName } from "@/lib/utils";
import { formatShortDateTime } from "@/lib/format";
import { formatPoints } from "@/lib/points";
import { PlayerLink } from "@/components/PlayerLink";
import type { Penalty, User } from "@prisma/client";

type PenaltyWithUsers = Penalty & { target: User; admin: User; series: { name: string } | null };
type Student = User;

export function AdminPenaltiesClient({
  penalties: initial,
  students,
  activeSeries,
}: {
  penalties: PenaltyWithUsers[];
  students: Student[];
  activeSeries: { id: string; name: string } | null;
}) {
  const router = useRouter();
  const [targetId, setTargetId] = useState(students[0]?.id || "");
  const [amount, setAmount] = useState("0.5");
  const [scope, setScope] = useState<"SCHOOL" | "SERIES">("SCHOOL");
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<"penalty" | "bonus">("penalty");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/penalties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetId, amount, reason, type: mode, scope, seriesId: scope === "SERIES" ? activeSeries?.id : undefined }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Не удалось сохранить штраф");
      }
      setReason("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить штраф");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Корректировка очков</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Тип корректировки — общий переключатель-вкладки сайта */}
          <Segmented
            value={mode}
            onChange={(value) => { setMode(value); if (value === "bonus") setScope("SCHOOL"); }}
            stretch={false}
            items={[
              { value: "penalty", label: "Штраф (−)" },
              { value: "bonus", label: "Бонус (+)" },
            ]}
          />
          {mode === "penalty" && (
            <div>
              <Label htmlFor="penalty-scope">Откуда списать очки</Label>
              <select
                id="penalty-scope"
                className="flex h-11 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]"
                value={scope}
                onChange={(e) => setScope(e.target.value as "SCHOOL" | "SERIES")}
                disabled={busy}
              >
                <option value="SCHOOL">Общие очки школы</option>
                <option value="SERIES" disabled={!activeSeries}>Мини-сезон «Игры по сертификатам»</option>
              </select>
              {!activeSeries && <p className="mt-1 text-xs text-[var(--text-3)]">Списание мини-сезона доступно, когда он открыт.</p>}
              {scope === "SERIES" && <p className="mt-1 text-xs text-[var(--text-3)]">Только очки мини-сезона «{activeSeries?.name}». Общие очки школы не изменятся.</p>}
            </div>
          )}
          <div>
            <Label>Игрок</Label>
            <select
              className="flex h-11 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {displayName(s)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="penalty-amount">Сумма</Label>
            <Input
              id="penalty-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div>
            <Label>Причина</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
          <Button onClick={submit} disabled={!targetId || !reason.trim() || !amount || busy || (scope === "SERIES" && !activeSeries)}>
            {mode === "bonus" ? "Начислить бонус" : "Выдать штраф"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>История</CardTitle>
        </CardHeader>
        <CardContent>
          {initial.length === 0 ? (
            <p className="text-[var(--text-3)]">Записей пока нет</p>
          ) : (
            <ul className="divide-y divide-[var(--border-soft)] text-sm">
              {initial.map((p) => (
                <li key={p.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <span
                    className={`mt-0.5 inline-flex h-7 min-w-[52px] shrink-0 items-center justify-center rounded-full px-2 font-mono-num text-[13px] font-bold ${
                      p.amount >= 0
                        ? "bg-[var(--success-bg)] text-[var(--success-ink)]"
                        : "bg-[var(--danger-bg)] text-[var(--danger)]"
                    }`}
                  >
                    {p.amount >= 0 ? "+" : "−"}
                    {formatPoints(Math.abs(p.amount))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block">
                      <PlayerLink user={p.target} className="inline font-medium" />
                      <span className="text-[var(--text-2)]"> · {p.reason}</span>
                    </span>
                    <span className="block text-xs text-[var(--text-3)]">
                      {p.seriesId ? `Мини-сезон «${p.series?.name ?? "Игры по сертификатам"}»` : "Общие очки школы"}
                    </span>
                    <span className="block text-xs text-[var(--text-3)]">
                      {formatShortDateTime(p.createdAt)} · {p.admin?.firstName}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
