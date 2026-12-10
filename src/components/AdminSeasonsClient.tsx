"use client";

import { Hint } from "@/components/ui/hint";
import { toast } from "@/components/ui/toast";
import Link from "next/link";
import { confirmAction } from "@/components/ui/confirm";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SEASON_LABELS, VIBE_LABELS } from "@/lib/labels";
import { formatDate, toAppDateTimeLocal } from "@/lib/utils";
import { formatPoints } from "@/lib/points";
import { PlayerLink } from "@/components/PlayerLink";
import { AspectVotingClient } from "@/components/AspectVotingClient";
import { SendToDialog } from "@/components/RecipientPicker";
import { parseParticipantIds } from "@/lib/season-participant-ids";
import { parseAspectScores, SKILL_ASPECTS, type AspectScores } from "@/lib/rating-aspects";
import { lateVoteDeadlines, mainVoteOpen, openVoteTargets } from "@/lib/season-vote-window";
import type {
  RatingSeason,
  User,
  PlayerProfile,
  PeerRating,
  VibeVote,
  PointLog,
  VibeValue,
} from "@prisma/client";

type Season = Omit<RatingSeason, "finalSnapshot"> & {
  peerRatings: (PeerRating & { rater: User; target: User })[];
  vibeVotes?: (VibeVote & { voter: User; target: User })[];
  pointLogs?: PointLog[];
};
type Student = User & { profile: PlayerProfile | null; studentGroups: { id: string }[] };

type VoteRow = {
  target: Student;
  mechanics?: number;
  macro?: number;
  score?: number;
  aspects: AspectScores | null;
  vibe?: VibeValue;
  complete: boolean;
};

type ReceivedRow = {
  from: Student;
  mechanics?: number;
  macro?: number;
  score?: number;
  aspects: AspectScores | null;
  vibe?: VibeValue;
  complete: boolean;
};

type DetailTab = "given" | "received";

export function AdminSeasonsClient({
  seasons,
  students,
  groups,
  adminId,
}: {
  seasons: Season[];
  students: Student[];
  groups: { id: string; name: string }[];
  adminId: string;
}) {
  const router = useRouter();
  const [name, setName] = useState<"AUTUMN" | "WINTER" | "SPRING">("AUTUMN");
  const [year, setYear] = useState(new Date().getFullYear());
  const [groupId, setGroupId] = useState("");
  const [votingGroupId, setVotingGroupId] = useState("");
  const [linkingGroup, setLinkingGroup] = useState(false);
  const [latePlayerId, setLatePlayerId] = useState("");
  const [lateBusy, setLateBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [noticePhoto, setNoticePhoto] = useState<File>();
  const [recapCaption, setRecapCaption] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [votingClosesAt, setVotingClosesAt] = useState("");
  const [deadlineInputs, setDeadlineInputs] = useState<
    Record<string, { voting?: string; season?: string }>
  >({});
  const [expanded, setExpanded] = useState<Record<string, string | null>>({});
  const [detailTab, setDetailTab] = useState<Record<string, DetailTab>>({});
  const [reminding, setReminding] = useState(false);
  // Для какого сезона открыто окно «Кому напомнить о голосовании» (null — закрыто)
  const [remindSeasonId, setRemindSeasonId] = useState<string | null>(null);
  // Для какого сезона открыто окно «Участники голосования»
  const [participantsSeasonId, setParticipantsSeasonId] = useState<string | null>(null);
  const [savingParticipants, setSavingParticipants] = useState(false);

  /** Участники голосования сезона: выбранные ученики (пустой список — все) и тренер */
  function playersOf(season: Season): Student[] {
    const only = new Set(parseParticipantIds(season.participantIds));
    if (season.skillVotingVersion === 2) return students.filter(s => only.has(s.id));
    if (!only.size) return students;
    return students.filter((s) => s.role === "ADMIN" || only.has(s.id));
  }

  async function saveParticipants(seasonId: string, ids: string[] | null) {
    setSavingParticipants(true);
    try {
      const res = await fetch("/api/ratings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        // null — выбраны все: сохраняем пустой список
        body: JSON.stringify({ action: "setParticipants", seasonId, participantIds: ids ?? [] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(typeof data.error === "string" ? data.error : "Не удалось сохранить");
        return;
      }
      toast.success(ids ? `В голосовании учеников: ${data.participants}` : "В голосовании все ученики");
      setParticipantsSeasonId(null);
      router.refresh();
    } finally {
      setSavingParticipants(false);
    }
  }

  async function handleCreateSeason() {
    if (starting) return;
    setStarting(true);
    try {
    const response = await fetch("/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        year,
        groupId,
        votingClosesAt: votingClosesAt || undefined,
        closesAt: closesAt || undefined,
      }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      toast.error(error.error || "Не удалось начать сезон");
      return;
    }
    const data = await response.json();
    if (data.notices) toast.success(`Сезон открыт. Telegram: отправлено ${data.notices.sent}, пропущено ${data.notices.skipped}.`);
    else toast.error("Сезон открыт. Рассылку можно повторить из карточки сезона.");
    setClosesAt("");
    setVotingClosesAt("");
    router.refresh();
    } finally {
      setStarting(false);
    }
  }

  async function seasonAction(
    seasonId: string,
    action:
      | "close"
      | "closeVoting"
      | "reopenVoting24h"
      | "open"
      | "continue"
      | "activate"
      | "linkVotingGroup"
      | "setDeadlines"
      | "delete",
    options?: { votingClosesAt?: string; closesAt?: string; groupId?: string }
  ) {
    const response = await fetch("/api/ratings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        seasonId,
        action,
        ...options,
      }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      toast.error(error.error || "Не удалось изменить сезон");
      return;
    }
    router.refresh();
  }

  async function confirmSeasonClose(seasonId: string) {
    const response = await fetch("/api/ratings", { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "previewClose", seasonId }) });
    const preview = await response.json().catch(() => ({}));
    if (!response.ok || preview.inProgress) {
      toast.error(preview.error || "Сначала заверши текущий игровой день");
      return;
    }
    const leaders = (preview.standings as { firstName: string; lastName?: string; totalPoints: number }[]).slice(0, 5)
      .map((row, i) => `${i + 1}. ${[row.firstName, row.lastName].filter(Boolean).join(" ")} · ${formatPoints(row.totalPoints)}`);
    const pending = (preview.pendingCards as number[]).length
      ? `\n\nНа последнем игровом дне ещё есть неначисленные MVP: карты ${preview.pendingCards.join(", ")}. Лучше сначала проверить их в админке матчей.` : "";
    if (await confirmAction(`Зафиксировать итоги сезона? Текущие очки и надбавки к силе сбросятся.\n\n${leaders.join("\n")}${pending}`)) {
      await seasonAction(seasonId, "close");
    }
  }

  function deadlinesFor(season: Season) {
    const local = deadlineInputs[season.id];
    return {
      voting:
        local?.voting ??
        toAppDateTimeLocal(season.votingClosesAt ?? season.closesAt),
      season: local?.season ?? toAppDateTimeLocal(season.closesAt),
    };
  }

  function progress(season: Season) {
    const players = new Set(playersOf(season).map((p) => p.id));
    const n = players.size;
    const expected = n * Math.max(n - 1, 0);
    // Считаем только голоса между участниками (старые голоса не участников не в счёт)
    const skillDone = season.peerRatings.filter((r) => players.has(r.raterId) && players.has(r.targetId)).length;
    const vibeDone = (season.vibeVotes ?? []).filter((v) => players.has(v.voterId) && players.has(v.targetId)).length;
    return { skillDone, vibeDone, expected };
  }

  function seasonPointsByUser(season: Season): Record<string, number> {
    const map: Record<string, number> = {};
    for (const log of season.pointLogs ?? []) {
      map[log.userId] = (map[log.userId] ?? 0) + log.delta;
    }
    return map;
  }

  function votesFrom(season: Season, voterId: string): VoteRow[] {
    const vibes = season.vibeVotes ?? [];
    return playersOf(season)
      .filter((s) => s.id !== voterId)
      .map((target) => {
        const skill = season.peerRatings.find(
          (r) => r.raterId === voterId && r.targetId === target.id
        );
        const vibe = vibes.find((v) => v.voterId === voterId && v.targetId === target.id);
        const complete = Boolean(skill && vibe);
        return {
          target,
          mechanics: skill?.mechanics,
          macro: skill?.macro,
          score: skill?.score,
          aspects: parseAspectScores(skill?.aspectScores),
          vibe: vibe?.value,
          complete,
        };
      });
  }

  function votesReceived(season: Season, targetId: string): ReceivedRow[] {
    const vibes = season.vibeVotes ?? [];
    const voters = season.skillVotingVersion === 2
      ? students.filter(student => student.role === "ADMIN" || playersOf(season).some(player => player.id === student.id))
      : playersOf(season);
    return voters
      .filter((s) => s.id !== targetId)
      .map((from) => {
        const skill = season.peerRatings.find(
          (r) => r.raterId === from.id && r.targetId === targetId
        );
        const vibe = vibes.find((v) => v.voterId === from.id && v.targetId === targetId);
        return {
          from,
          mechanics: skill?.mechanics,
          macro: skill?.macro,
          score: skill?.score,
          aspects: parseAspectScores(skill?.aspectScores),
          vibe: vibe?.value,
          complete: Boolean(skill && vibe),
        };
      });
  }

  function tabKey(seasonId: string, studentId: string) {
    return `${seasonId}:${studentId}`;
  }

  function incompleteVoters(season: Season) {
    const targets = new Set(openVoteTargets(season, playersOf(season).map(player => player.id)));
    return playersOf(season).filter(s => s.role === "STUDENT" &&
      votesFrom(season, s.id).some(v => targets.has(v.target.id) && !v.complete));
  }

  async function remindVote(opts: {
    seasonId: string;
    voterId?: string;
    allIncomplete?: boolean;
    testToAdmin?: boolean;
    /** Только выбранным ученикам (группа или отдельные); нет — всем */
    userIds?: string[];
    recap?: boolean;
  }) {
    setReminding(true);
    try {
      const form = new FormData();
      form.set("request", JSON.stringify({ ...opts, caption: opts.recap ? recapCaption : undefined }));
      if (noticePhoto) form.set("photo", noticePhoto);
      const res = await fetch("/api/ratings/remind-vote", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(typeof data.error === "string" ? data.error : "Не удалось отправить");
        return;
      }
      if (opts.testToAdmin) {
        toast.success("Тест отправлен вам в Telegram");
        return;
      }
      const failNote =
        Array.isArray(data.failed) && data.failed.length
          ? `\nБез TG / ошибка: ${data.failed.join(", ")}`
          : "";
      toast.success(`Отправлено: ${data.sent}. Пропущено: ${data.skipped}.${failNote}`);
    } finally {
      setReminding(false);
    }
  }

  const active = seasons.find(season => season.isActive && season.skillVotingVersion === 2);
  const outside = active ? students.filter(student => student.role === "STUDENT" && student.profile &&
    !parseParticipantIds(active.participantIds).includes(student.id)) : [];
  const groupNewcomers = outside.filter(student => student.studentGroups.some(group => group.id === active?.votingGroupId));
  const lateVotes = Object.entries(lateVoteDeadlines(active?.lateVoteDeadlines));

  async function updateLateVote(action: "addLateVoter" | "closeLateVote", targetId: string) {
    if (!active || lateBusy) return;
    setLateBusy(true);
    try {
      const response = await fetch("/api/ratings", { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, seasonId: active.id, targetId }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Не удалось обновить голосование");
      if (action === "addLateVoter") {
        setLatePlayerId("");
        toast.success(result.notices ? `Голосование открыто. Telegram: отправлено ${result.notices.sent}, пропущено ${result.notices.skipped}.`
          : "Голосование открыто");
      } else toast.success("Голосование завершено");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось обновить голосование");
    } finally {
      setLateBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <CollapsibleCard
        variant="create"
        title="Открыть новый сезон"
        hint="Выберите группу. Её ученикам откроется голосование и придёт сообщение в Telegram."
        defaultOpen={!seasons.some((x) => x.isActive)}
      >
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <Label>Сезон</Label>
            <select
              className="flex h-11 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]"
              value={name}
              onChange={(e) => setName(e.target.value as typeof name)}
            >
              {Object.entries(SEASON_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Год</Label>
            <Input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} />
          </div>
          <label className="flex flex-col gap-1 text-sm font-medium">Группа для голосования
            <select className="h-11 rounded border border-[var(--border)] bg-[var(--surface)] px-3" value={groupId}
              onChange={event => setGroupId(event.target.value)}>
              <option value="">Выберите группу</option>
              {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <Label className="mb-0">Дедлайн голосования</Label>
              <Hint>По умолчанию голосование открывается на семь суток</Hint>
            </div>
            <Input
              type="datetime-local"
              value={votingClosesAt}
              onChange={(e) => setVotingClosesAt(e.target.value)}
            />
          </div>
          <div>
            <Label>Плановая дата конца сезона</Label>
            <Input
              type="datetime-local"
              value={closesAt}
              onChange={(e) => setClosesAt(e.target.value)}
            />
            <p className="mt-1 text-xs text-[var(--text-3)]">Закрытие подтверждается вручную</p>
          </div>
          <Button variant="admin" disabled={!groupId || starting || seasons.some(season => season.isActive)} onClick={handleCreateSeason}>
            {starting ? "Открываю сезон…" : "Начать новый сезон"}
          </Button>
        </div>
      </CollapsibleCard>

      {active && (
        <CollapsibleCard title="Новый игрок в сезоне">
          <div className="mb-4 space-y-3">
            <h3 className="font-semibold">Голосование группы</h3>
            <p className="text-sm">Добавьте ученика в группу сезона на странице <Link href="/admin/groups" className="underline">«Группы»</Link>.
              Затем выберите его здесь. Участники сезона получат как минимум семь дней, чтобы его оценить.</p>
            {groupNewcomers.length > 0 && <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm">Новый игрок
                <select className="rounded border border-[var(--border)] bg-[var(--surface)] p-2" value={latePlayerId}
                  onChange={event => setLatePlayerId(event.target.value)}>
                  <option value="">Выберите ученика</option>
                  {groupNewcomers.map(student => <option key={student.id} value={student.id}>{[student.firstName, student.lastName].filter(Boolean).join(" ")}</option>)}
                </select>
              </label>
              <Button disabled={!latePlayerId || lateBusy} onClick={async () => {
                if (await confirmAction("Игрок будет добавлен в голосование сезона. Участникам придёт напоминание в Telegram.",
                  { title: "Открыть голосование за игрока?" })) await updateLateVote("addLateVoter", latePlayerId);
              }}>Открыть голосование для группы</Button>
            </div>}
            {lateVotes.map(([id, deadline]) => <div key={id} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{students.find(student => student.id === id)?.firstName || "Игрок"} · до {formatDate(deadline)}</span>
              {active.status !== "OPEN" && <Button size="sm" variant="outline" disabled={lateBusy} onClick={async () => {
                if (await confirmAction("Сила игрока будет рассчитана по уже поданным оценкам.")) await updateLateVote("closeLateVote", id);
              }}>Завершить оценку</Button>}
            </div>)}
          </div>
          {outside.length > 0 && <AspectVotingClient key={active.id} individual seasonId={active.id} seasonLabel={`${SEASON_LABELS[active.name]} ${active.year}`}
            students={outside.map(({ id, firstName, lastName, username, photoUrl, role }) => ({ id, firstName, lastName, username, photoUrl, role }))}
            initial={Object.fromEntries(active.peerRatings.filter(row => row.raterId === adminId).flatMap(row => {
              const aspects = parseAspectScores(row.aspectScores);
              const vibe = active.vibeVotes?.find(vote => vote.voterId === adminId && vote.targetId === row.targetId)?.value;
              return aspects ? [[row.targetId, { aspects, vibe }]] : [];
            }))} />}
        </CollapsibleCard>
      )}

      <CollapsibleCard title="Изображение для Telegram">
        <Label htmlFor="season-notice-photo">PNG или JPEG до 8 МБ</Label>
        <Input id="season-notice-photo" type="file" accept="image/png,image/jpeg"
          onChange={event => setNoticePhoto(event.target.files?.[0])} />
        <Label htmlFor="season-recap-caption">Подпись к итогам (по желанию)</Label>
        <Input id="season-recap-caption" value={recapCaption} maxLength={200} onChange={event => setRecapCaption(event.target.value)} />
      </CollapsibleCard>

      {seasons.map((season) => {
        const { skillDone, vibeDone, expected } = progress(season);
        const pointsMap = seasonPointsByUser(season);
        const seasonTotal = Object.values(pointsMap).reduce((a, b) => a + b, 0);
        const incomplete = incompleteVoters(season);
        const players = playersOf(season);
        const votingNow = mainVoteOpen(season) || openVoteTargets(season, players.map(player => player.id)).length > 0;
        const studentCount = students.filter((s) => s.role === "STUDENT").length;
        const chosen = parseParticipantIds(season.participantIds);
        const expectedPer = Math.max(players.length - 1, 0);
        const expandKey = expanded[season.id] ?? null;

        return (
          <SeasonShell
            key={season.id}
            collapsible={!season.isActive}
            title={`${SEASON_LABELS[season.name]} ${season.year}`}
            summary={`Сезон закрыт · очки за сезон: ${formatPoints(seasonTotal)}`}
            header={
              <>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>
                  {SEASON_LABELS[season.name]} {season.year}
                </CardTitle>
                {season.isActive && <Badge variant="success">Активный</Badge>}
                <Badge variant={season.status === "OPEN" ? "warning" : "default"}>
                  {season.status === "OPEN" ? "Голосование открыто" : "Голосование закрыто"}
                </Badge>
              </div>
              <p className="text-sm text-[var(--text-3)]">
                Голоса — скилл: {skillDone}/{expected} · вайб: {vibeDone}/{expected}
                {(season.votingClosesAt || season.closesAt) && (
                  <>
                    {" · "}
                    Голосование до:{" "}
                    {formatDate(season.votingClosesAt ?? season.closesAt!)}
                  </>
                )}
                {season.closesAt && (
                  <>
                    {" · "}
                    Сезон до: {formatDate(season.closesAt)}
                  </>
                )}
                {" · "}
                Очки платформы за сезон: {formatPoints(seasonTotal)}
                {incomplete.length > 0 && (
                  <>
                    {" · "}
                    <span className="text-[var(--danger)]">
                      не доголосовали: {incomplete.length}
                    </span>
                  </>
                )}{" "}
                <Hint label="Что значит «оценил» и «получил»">
                  <p>«Оценил» — сколько ученик сам поставил другим.</p>
                  <p>«Получил» — сколько оценок пришло ему (это видно в профиле как «кто оценил вас»).</p>
                </Hint>
              </p>
              </>
            }
          >

              {/* Кто голосует и кого оценивают: группа, отдельные ученики или все */}
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-[var(--text-2)]">
                  Участники голосования:{" "}
                  <span className="font-medium text-[var(--text)]">
                    {season.skillVotingVersion === 2 ? `${players.length} в списке` : chosen.length ? `${chosen.length} из ${studentCount} учеников` : "все ученики"}
                  </span>{" "}
                  {season.skillVotingVersion === 2 ? "" : "+ тренер"}
                </span>
                {season.skillVotingVersion === 2 && season.isActive && votingNow &&
                  <Link href="/match/vote" className="underline">Выставить оценки тренера группе</Link>}
                {season.skillVotingVersion === 1 && season.isActive && <Button size="sm" variant="outline" onClick={() => setParticipantsSeasonId(season.id)}>
                  Выбрать участников…
                </Button>}
                <SendToDialog
                  open={participantsSeasonId === season.id}
                  title="Участники голосования"
                  hint="Ученики оценивают только тех, кто выбран, и голосуют сами только они. Тренер участвует всегда."
                  sendLabel="Сохранить"
                  allLabel="Сохранить: все ученики"
                  requireTelegram={false}
                  initial={chosen.length ? chosen : null}
                  busy={savingParticipants}
                  onClose={() => setParticipantsSeasonId(null)}
                  onSend={(ids) => saveParticipants(season.id, ids)}
                />
              </div>

              {season.isActive && !season.finalizedAt && mainVoteOpen(season) && !season.votingGroupId &&
                (season.skillVotingVersion === 2 || chosen.length > 0) && groups.length > 0 && (
                <form className="flex flex-wrap items-end gap-2" onSubmit={async event => {
                  event.preventDefault();
                  if (linkingGroup || !votingGroupId) return;
                  setLinkingGroup(true);
                  try {
                    await seasonAction(season.id, "linkVotingGroup", { groupId: votingGroupId });
                  } finally {
                    setLinkingGroup(false);
                  }
                }}>
                  <label className="grid gap-1 text-sm">
                    Группа голосования
                    <select className="h-9 rounded border border-[var(--border)] bg-[var(--surface)] px-2"
                      value={votingGroupId} onChange={event => setVotingGroupId(event.target.value)}>
                      <option value="">Выберите группу</option>
                      {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
                    </select>
                  </label>
                  <Button size="sm" type="submit" disabled={!votingGroupId || linkingGroup}>Привязать группу</Button>
                </form>
              )}

              {season.finalizedAt && <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={reminding}
                  onClick={() => remindVote({ seasonId: season.id, recap: true, testToAdmin: true })}>Тест итогов в Telegram</Button>
                <Button size="sm" variant="secondary" disabled={reminding} onClick={async () => {
                  if (await confirmAction("Сообщение получат ученики с подключённым Telegram.", { title: "Разослать итоги сезона?" })) {
                    await remindVote({ seasonId: season.id, recap: true });
                  }
                }}>Разослать итоги сезона</Button>
              </div>}

              {season.isActive && votingNow && incomplete.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={reminding}
                    onClick={() => setRemindSeasonId(season.id)}
                  >
                    {reminding ? "Отправка…" : `Напомнить недоголосовавшим (${incomplete.length})…`}
                  </Button>
                  <SendToDialog
                    open={remindSeasonId === season.id}
                    title="Напомнить о голосовании"
                    hint="Напоминание получат только выбранные ученики, которые ещё не всех оценили."
                    sendLabel="Напомнить"
                    busy={reminding}
                    onClose={() => setRemindSeasonId(null)}
                    onSend={async (ids) => {
                      await remindVote({ seasonId: season.id, allIncomplete: true, ...(ids ? { userIds: ids } : {}) });
                      setRemindSeasonId(null);
                    }}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={reminding}
                    onClick={() =>
                      remindVote({
                        seasonId: season.id,
                        allIncomplete: true,
                        testToAdmin: true,
                      })
                    }
                    title="Отправить себе превью уведомления"
                  >
                    Превью себе
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {season.isActive && <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const res = await fetch("/api/ratings", {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "recalcStrength",
                        seasonId: season.id,
                      }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) {
                      toast.error(data.error || "Ошибка");
                      return;
                    }
                    toast.success(`Пересчитана сила у ${data.recalculated ?? 0} игроков`);
                    router.refresh();
                  }}
                >
                  Пересчитать силу по голосам
                </Button>}
                {season.isActive && <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    if (
                      !(await confirmAction(
                        "Сбросить надбавки к силе до базы ранга? Голоса сохранятся. Пересчёт силы снова учтёт текущие голоса."
                      ))
                    )
                      return;
                    const res = await fetch("/api/ratings", {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "resetPower" }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) {
                      toast.error(data.error || "Ошибка");
                      return;
                    }
                    toast.success(`Сброшено профилей: ${data.reset ?? 0}`);
                    router.refresh();
                  }}
                >
                  Сбросить силу (ранг только)
                </Button>}
              </div>

              <div className="divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]">
                {players.map((student) => {
                  const rows = votesFrom(season, student.id);
                  const receivedRows = votesReceived(season, student.id);
                  const done = rows.filter((r) => r.complete).length;
                  const missing = rows.filter((r) => !r.complete);
                  const receivedDone = receivedRows.filter((r) => r.complete).length;
                  const pts = pointsMap[student.id] ?? 0;
                  const isOpen = expandKey === student.id;
                  const dk = tabKey(season.id, student.id);
                  const tab = detailTab[dk] ?? "given";

                  return (
                    <div key={student.id} className={isOpen ? "bg-[var(--surface-muted)]" : undefined}>
                      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                        <button
                          type="button"
                          className="min-w-0 flex-1 text-left text-sm text-[var(--text)]"
                          onClick={() =>
                            setExpanded((prev) => ({
                              ...prev,
                              [season.id]: isOpen ? null : student.id,
                            }))
                          }
                        >
                          <PlayerLink user={student} className="inline" />
                          <span className="ml-2 text-[var(--text-3)]">
                            оценил {done}/{expectedPer}
                          </span>
                          <span className="ml-2 text-[var(--text-3)]">
                            получил {receivedDone}/{receivedRows.length}
                          </span>
                          <span className="ml-2 font-mono-num text-[var(--points)]">
                            {formatPoints(pts)} очк.
                          </span>
                          {missing.length > 0 ? (
                            <span className="ml-2 text-xs text-[var(--danger)]">
                              осталось оценить {missing.length}
                            </span>
                          ) : (
                            <span className="ml-2 text-xs text-[var(--success)]">всё оценил</span>
                          )}
                          <ChevronDown
                            aria-hidden
                            className={`ml-1 inline h-4 w-4 align-[-3px] text-[var(--text-3)] transition-transform ${isOpen ? "rotate-180" : ""}`}
                          />
                        </button>
                        {season.status === "OPEN" && missing.length > 0 && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={reminding || !student.telegramChatId}
                              title={
                                student.telegramChatId
                                  ? undefined
                                  : "Нет привязанного Telegram"
                              }
                              onClick={() =>
                                remindVote({ seasonId: season.id, voterId: student.id })
                              }
                            >
                              Напомнить в TG
                            </Button>
                            <Button
              title="Отправить это сообщение только себе в Telegram — проверить, как выглядит"
                              size="sm"
                              variant="ghost"
                              disabled={reminding}
                              onClick={() =>
                                remindVote({
                                  seasonId: season.id,
                                  voterId: student.id,
                                  testToAdmin: true,
                                })
                              }
                            >
                              Превью себе
                            </Button>
                          </>
                        )}
                      </div>

                      {isOpen && (
                        <div className="space-y-3 border-t border-[var(--border-soft)] px-3 py-3">
                          <div className="flex gap-1 rounded-[var(--radius-control)] bg-[var(--control)] p-1">
                            <button
                              type="button"
                              className={`flex-1 rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors ${
                                tab === "given"
                                  ? "bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-xs)]"
                                  : "text-[var(--text-3)] hover:text-[var(--text)]"
                              }`}
                              onClick={() =>
                                setDetailTab((prev) => ({ ...prev, [dk]: "given" }))
                              }
                            >
                              Кого оценил ({done}/{expectedPer})
                            </button>
                            <button
                              type="button"
                              className={`flex-1 rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors ${
                                tab === "received"
                                  ? "bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-xs)]"
                                  : "text-[var(--text-3)] hover:text-[var(--text)]"
                              }`}
                              onClick={() =>
                                setDetailTab((prev) => ({ ...prev, [dk]: "received" }))
                              }
                            >
                              Кто оценил его ({receivedDone}/{receivedRows.length})
                            </button>
                          </div>

                          {tab === "given" ? (
                            <ul className="space-y-1.5 text-sm">
                              {rows.map((row) => (
                                <li
                                  key={row.target.id}
                                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                                >
                                  <PlayerLink user={row.target} className="inline" />
                                  {row.complete ? (
                                    <span className="text-[var(--text-2)]">
                                      {row.aspects
                                        ? SKILL_ASPECTS.map(({ id, label }) => `${label} ${row.aspects?.[id] ?? "—"}`).join(" · ")
                                        : `оценка ${row.score ?? "—"}/100`} · тильт{" "}
                                      {row.vibe ? VIBE_LABELS[row.vibe] : "—"}
                                    </span>
                                  ) : (
                                    <span className="text-[var(--danger)]">
                                      ещё не оценил
                                      {row.mechanics != null || row.macro != null
                                        ? ` (скилл: ${row.mechanics ?? "—"}/${row.macro ?? "—"})`
                                        : ""}
                                      {row.vibe
                                        ? ` · вайб: ${VIBE_LABELS[row.vibe]}`
                                        : row.mechanics == null && row.macro == null
                                          ? ""
                                          : " · вайб нет"}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <ul className="space-y-1.5 text-sm">
                              {receivedRows.map((row) => (
                                <li
                                  key={row.from.id}
                                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                                >
                                  <PlayerLink user={row.from} className="inline" />
                                  {row.complete ? (
                                    <span className="text-[var(--text-2)]">
                                      {row.aspects
                                        ? SKILL_ASPECTS.map(({ id, label }) => `${label} ${row.aspects?.[id] ?? "—"}`).join(" · ")
                                        : `оценка ${row.score ?? "—"}/100`} · тильт{" "}
                                      {row.vibe ? VIBE_LABELS[row.vibe] : "—"}
                                    </span>
                                  ) : row.mechanics != null ||
                                    row.macro != null ||
                                    row.vibe ? (
                                    <span className="text-[var(--points)]">
                                      частично
                                      {row.mechanics != null || row.macro != null
                                        ? ` · скилл ${row.mechanics ?? "—"}/${row.macro ?? "—"}`
                                        : ""}
                                      {row.vibe ? ` · вайб ${VIBE_LABELS[row.vibe]}` : " · вайб нет"}
                                    </span>
                                  ) : (
                                    <span className="text-[var(--text-3)]">не оценивал</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-end gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-3">
                {(() => {
                  const d = deadlinesFor(season);
                  return (
                    <>
                      <div>
                        <Label>Дедлайн голосования</Label>
                        <Input
                          type="datetime-local"
                          className="max-w-xs"
                          value={d.voting}
                          onChange={(e) =>
                            setDeadlineInputs((prev) => ({
                              ...prev,
                              [season.id]: { ...prev[season.id], voting: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Плановая дата конца сезона</Label>
                        <Input
                          type="datetime-local"
                          className="max-w-xs"
                          value={d.season}
                          onChange={(e) =>
                            setDeadlineInputs((prev) => ({
                              ...prev,
                              [season.id]: { ...prev[season.id], season: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          seasonAction(season.id, "setDeadlines", {
                            votingClosesAt: d.voting,
                            closesAt: d.season,
                          })
                        }
                      >
                        Сохранить дедлайны
                      </Button>
                    </>
                  );
                })()}
              </div>

              <div className="flex flex-wrap items-end gap-2 pt-2">
                {season.finalizedAt ? <Link href={`/stats?season=${season.id}`} className="underline">Зафиксированные итоги сезона</Link> : <>
                {!season.isActive && (
                  <Button variant="secondary" onClick={() => seasonAction(season.id, "activate")}>
                    Сделать активным (очки сюда)
                  </Button>
                )}
                {season.status === "OPEN" ? (
                  <>
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        if (
                          (await confirmAction(
                            "Закрыть голосование? Ученики больше не смогут ставить и менять оценки силы/тильта. Очки платформы не сбросятся."
                          ))
                        ) {
                          seasonAction(season.id, "closeVoting");
                        }
                      }}
                    >
                      Закрыть голосование
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      onClick={async () => {
                        if (
                          (await confirmAction(
                            "Открыть голосование на 24 часа?\n\nУченики снова смогут оценить тех, кого не успели (например, новичка). Очки платформы не сбросятся. Через сутки голосование закроется само."
                          ))
                        ) {
                          seasonAction(season.id, "reopenVoting24h");
                        }
                      }}
                    >
                      Открыть голосование на сутки
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        const d = deadlinesFor(season);
                        if (
                          (await confirmAction(
                            "Продолжить сезон? Голосование откроется снова, текущие очки платформы сохранятся. Можно заранее поправить дедлайны выше и нажать «Сохранить дедлайны»."
                          ))
                        ) {
                          seasonAction(season.id, "continue", {
                            votingClosesAt: d.voting || undefined,
                            closesAt: d.season || undefined,
                          });
                        }
                      }}
                    >
                      Продолжить сезон (без сброса очков)
                    </Button>
                  </>
                )}
                {season.isActive && season.status !== "OPEN" && <Button variant="destructive" onClick={() => confirmSeasonClose(season.id)}>
                  Завершить сезон
                </Button>}
                <Button
                  variant="destructive"
                  onClick={async () => {
                    const label = `${SEASON_LABELS[season.name]} ${season.year}`;
                    if (
                      (await confirmAction(
                        `Удалить сезон «${label}»?\n\nГолоса скилла и вайба за этот сезон будут стёрты. Записи очков платформы останутся, но без привязки к сезону.`
                      ))
                    ) {
                      seasonAction(season.id, "delete");
                    }
                  }}
                >
                  Удалить сезон
                </Button>
                </>}
              </div>
          </SeasonShell>
        );
      })}
    </div>
  );
}

/** Активный сезон раскрыт, закрытые — свёрнуты в строку */
function SeasonShell({
  collapsible,
  title,
  summary,
  header,
  children,
}: {
  collapsible: boolean;
  title: string;
  summary: string;
  header: React.ReactNode;
  children: React.ReactNode;
}) {
  if (collapsible) {
    return (
      <CollapsibleCard title={title} description={summary}>
        <div className="space-y-4">
          <div className="space-y-1.5">{header}</div>
          {children}
        </div>
      </CollapsibleCard>
    );
  }
  return (
    <Card className="ring-1 ring-[var(--admin-border)]">
      <CardHeader>{header}</CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}
