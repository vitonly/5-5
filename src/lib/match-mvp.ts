import { randomUUID } from "node:crypto";
import { formatDuration, heroInfo } from "@/lib/replay";
import { confirmedMvpCard, type MatchMvpCard } from "@/lib/mvp-card";
import { absolutePublicUrl, escapeTelegramHtml, notifyChatId, sendTelegramPhotoBuffer, sendTelegramPhotoReference } from "@/lib/telegram";
import { buildMatchMvpImage } from "@/lib/match-summary-image";
import { prisma } from "@/lib/db";
import { displayName, formatDate, parseJsonArray } from "@/lib/utils";
import { getCoachIds } from "@/lib/coach";
import { parseTeamAssignments } from "@/lib/match-lineup";
import { POINT_VALUES } from "@/lib/points";

export function playerIdsFromSession(session: {
  radiantPlayerIds: string;
  direPlayerIds: string;
  teamAssignments: string;
  teamAssignmentsGame2?: string | null;
}) {
  const a1 = parseTeamAssignments(session.teamAssignments);
  const ids = Object.keys(a1);
  if (ids.length === 10) return ids;
  return [
    ...parseJsonArray(session.radiantPlayerIds),
    ...parseJsonArray(session.direPlayerIds),
  ];
}

export async function getMvpStatusForUser(sessionId: string, userId: string) {
  const session = await prisma.matchSession.findUnique({
    where: { id: sessionId },
    include: {
      mvpVotes: true,
    },
  });
  if (!session) return null;
  const players = playerIdsFromSession(session);
  if (!players.includes(userId)) return null;
  const coachIds = await getCoachIds();

  const users = await prisma.user.findMany({
    where: { id: { in: players } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      username: true,
      photoUrl: true,
    },
  });
  const byId = Object.fromEntries(users.map((u) => [u.id, u]));
  const votedIds = new Set(session.mvpVotes.map((v) => v.voterId));
  const myVote = session.mvpVotes.find((v) => v.voterId === userId);

  const voted = players
    .filter((id) => votedIds.has(id))
    .map((id) => displayName(byId[id]));
  const pending = players
    .filter((id) => !votedIds.has(id))
    .map((id) => displayName(byId[id]));

  const counts = new Map<string, number>();
  for (const v of session.mvpVotes) {
    counts.set(v.nomineeId, (counts.get(v.nomineeId) ?? 0) + 1);
  }
  const standings = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || displayName(byId[a[0]]).localeCompare(displayName(byId[b[0]])))
    .slice(0, 3)
    .map(([id, votes], i) => ({
      place: i + 1,
      id,
      name: displayName(byId[id]),
      votes,
    }));

  const winner = session.mvpWinnerId ? byId[session.mvpWinnerId] : null;

  return {
    sessionId,
    open: false,
    resolved: session.mvpResolved,
    winnerId: session.mvpWinnerId,
    winnerName: winner ? displayName(winner) : null,
    votesCount: session.mvpVotes.length,
    playersCount: players.length,
    /** Только факт «я уже голосовал», без имени номинанта — анонимность */
    hasVoted: Boolean(myVote),
    nominees: players.filter((id) => id !== userId && !coachIds.has(id)),
    votedNames: voted,
    pendingNames: pending,
    /** Топ-3 номинантов по числу голосов (без раскрытия избирателей) */
    standings,
  };
}

/** Для админа: полная расшифровка кто за кого. */
export async function getMvpAdminBreakdown(sessionId: string) {
  const session = await prisma.matchSession.findUnique({
    where: { id: sessionId },
    include: {
      mvpVotes: {
        include: {
          voter: {
            select: { id: true, firstName: true, lastName: true, username: true },
          },
          nominee: {
            select: { id: true, firstName: true, lastName: true, username: true },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!session) return null;
  const players = playerIdsFromSession(session);
  const users = await prisma.user.findMany({
    where: { id: { in: players } },
    select: { id: true, firstName: true, lastName: true, username: true },
  });
  const byId = Object.fromEntries(users.map((u) => [u.id, u]));
  const votedIds = new Set(session.mvpVotes.map((v) => v.voterId));

  return {
    sessionId,
    resolved: session.mvpResolved,
    winnerId: session.mvpWinnerId,
    winnerName: session.mvpWinnerId
      ? displayName(byId[session.mvpWinnerId] ?? { firstName: "?" })
      : null,
    votes: session.mvpVotes.map((v) => ({
      voterId: v.voterId,
      voterName: displayName(v.voter),
      nomineeId: v.nomineeId,
      nomineeName: displayName(v.nominee),
      at: v.createdAt,
    })),
    pendingNames: players
      .filter((id) => !votedIds.has(id))
      .map((id) => displayName(byId[id])),
    votesCount: session.mvpVotes.length,
    playersCount: players.length,
  };
}

const MVP_QUEUE = "cardMvpDelivery:";
const MVP_NOTICE = "cardMvpNoticeV2:";
const TRY_AGAIN_AFTER = 20 * 60_000;
const RETRY_WINDOW = 7 * 86_400_000;

async function sendMvpCard(card: MatchMvpCard, sessionId: string, recipients: { id: string; chatId: string }[]) {
  const prefix = `${MVP_NOTICE}${sessionId}:${card.game}:`;
  const legacyPrefix = `cardMvpNotice:${sessionId}:`;
  const notices = await prisma.appFlag.findMany({
    where: { OR: [{ key: { startsWith: prefix } }, { key: { startsWith: legacyPrefix } }] },
    select: { key: true, value: true },
  });
  const delivered = new Set(notices.filter(row => row.value === "sent").map(row => row.key));
  const pending = recipients.filter(user =>
    !delivered.has(`${prefix}${user.id}`) && !delivered.has(`${legacyPrefix}${user.id}`));
  if (!pending.length) return true;

  const link = absolutePublicUrl(`/match?open=${encodeURIComponent(sessionId)}&game=${card.game}`);
  const numbers = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
  const hero = card.heroId == null ? null : heroInfo(card.heroId).name;
  const title = card.seriesName ? ` · ${escapeTelegramHtml(card.seriesName.slice(0, 60))}` : "";
  const caption = [
    `<b>MVP карты ${card.game}</b> · ${formatDate(card.date)}${title}`,
    `<b>${escapeTelegramHtml(card.playerName.slice(0, 60))}</b>${hero ? ` · ${escapeTelegramHtml(hero)}` : ""}`,
    `${numbers.format(card.score)} / 100 · +${numbers.format(card.points)} в зачёт`,
    `Radiant ${card.radiantScore}:${card.direScore} Dire · ${formatDuration(card.durationSec)}`,
    link && `<a href="${link}">Открыть карту</a>`,
  ].filter(Boolean).join("\n");
  const sending = new Set(notices.filter(row => row.key.startsWith(prefix) && row.value === "sending").map(row => row.key));
  let png: Buffer | undefined;
  let fileId: string | undefined;
  let complete = true;
  for (const user of pending) {
    const key = `${prefix}${user.id}`;
    const claim = sending.has(key)
      ? await prisma.appFlag.updateMany({ where: { key, value: "sending", updatedAt: { lt: new Date(Date.now() - TRY_AGAIN_AFTER) } },
        data: { updatedAt: new Date() } })
      : await prisma.appFlag.createMany({ data: [{ key, value: "sending" }], skipDuplicates: true });
    if (!claim.count) {
      complete = false;
      continue;
    }
    try {
      let sent = fileId ? await sendTelegramPhotoReference(user.chatId, fileId, caption) : false;
      if (!sent) {
        png ??= Buffer.from(await (await buildMatchMvpImage(card)).arrayBuffer());
        const result = await sendTelegramPhotoBuffer(user.chatId, png, `startplus-mvp-map-${card.game}.png`, caption);
        sent = result.ok;
        fileId = result.photoFileId ?? fileId;
      }
      if (sent) {
        await prisma.appFlag.update({ where: { key }, data: { value: "sent" } });
      } else {
        complete = false;
        await prisma.appFlag.deleteMany({ where: { key, value: "sending" } });
      }
    } catch (error) {
      complete = false;
      await prisma.appFlag.deleteMany({ where: { key, value: "sending" } });
      console.error("[card MVP] notification", error);
    }
  }
  return complete;
}

/** На завершённом игровом дне отправляем каждую готовую карту независимо. */
export async function announceCardMvps(sessionId: string) {
  if (!process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN === "dev-token") return;
  const queueKey = `${MVP_QUEUE}${sessionId}`;
  const queue = await prisma.appFlag.findUnique({ where: { key: queueKey }, select: { value: true } });
  const queuedAt = queue?.value.split("|", 1)[0] ?? new Date().toISOString();
  const attempt = `${queuedAt}|${randomUUID()}`;
  await prisma.appFlag.upsert({ where: { key: queueKey },
    create: { key: queueKey, value: attempt }, update: { value: attempt } });
  const session = await prisma.matchSession.findUnique({
    where: { id: sessionId },
    include: {
      games: { select: { gameNumber: true } },
      series: { select: { name: true } },
      replays: { orderBy: { gameNumber: "asc" }, select: { gameNumber: true, durationSec: true, radiantScore: true, direScore: true, data: true } },
      rsvps: { select: { userId: true, tgChatId: true } },
    },
  });
  if (!session || session.status !== "COMPLETED" || session.mvpResolved) {
    await prisma.appFlag.deleteMany({ where: { key: queueKey, value: attempt } });
    return;
  }
  const played = new Set(session.games.map(game => game.gameNumber));
  const cards = session.replays.flatMap(replay => {
    const result = played.has(replay.gameNumber) && confirmedMvpCard(replay.data);
    return result ? [{ replay, ...result }] : [];
  });
  if (!cards.length) {
    await prisma.appFlag.deleteMany({ where: { key: queueKey, value: attempt } });
    return;
  }
  const users = await prisma.user.findMany({
    where: { role: { in: ["ADMIN", "STUDENT"] } },
    select: { id: true, firstName: true, lastName: true, username: true, telegramChatId: true, telegramId: true },
  });
  const names = new Map(users.map(user => [user.id, displayName(user)]));
  const rsvps = new Map(session.rsvps.map(row => [row.userId, row.tgChatId]));
  const recipients = users.flatMap(user => {
    const chatId = rsvps.get(user.id) || notifyChatId(user);
    return chatId ? [{ id: user.id, chatId }] : [];
  });

  let complete = true;
  for (const { replay, userId, player, rank } of cards) {
    const delivered = await sendMvpCard({
      game: replay.gameNumber,
      date: session.date,
      seriesName: session.series?.name,
      playerName: names.get(userId) || player.name || "Игрок",
      heroId: player.heroId,
      team: player.team,
      radiantScore: replay.radiantScore,
      direScore: replay.direScore,
      durationSec: replay.durationSec,
      score: rank.score,
      points: POINT_VALUES.MVP_DAY,
      kda: `${player.kills}/${player.deaths}/${player.assists}`,
      heroDamage: rank.values.heroDamage,
      towerDamage: rank.values.towerDamage,
    }, sessionId, recipients);
    if (!delivered) complete = false;
  }
  if (complete) await prisma.appFlag.deleteMany({ where: { key: queueKey, value: attempt } });
}

export async function retryCardMvpNotices() {
  if (!process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN === "dev-token") return;
  const since = new Date(Date.now() - RETRY_WINDOW);
  const pending = await prisma.appFlag.findMany({
    where: { key: { startsWith: MVP_QUEUE } },
    orderBy: { updatedAt: "asc" }, take: 3,
  });
  for (const row of pending) {
    if (Date.parse(row.value.split("|", 1)[0]) < since.getTime()) {
      await prisma.appFlag.deleteMany({ where: { key: row.key, value: row.value } });
      continue;
    }
    await prisma.appFlag.updateMany({ where: { key: row.key }, data: { updatedAt: new Date() } });
    await announceCardMvps(row.key.slice(MVP_QUEUE.length)).catch(error => console.error("[card MVP] retry", error));
  }
}
