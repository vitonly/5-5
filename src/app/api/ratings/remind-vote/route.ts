import { NextRequest, NextResponse } from "next/server";
import { handleAuth } from "@/lib/api-auth";
import { prisma } from "@/lib/db";
import { SEASON_LABELS } from "@/lib/labels";
import { formatPoints, getSeasonLeaderboard } from "@/lib/points";
import { recipientFilter } from "@/lib/recipients";
import { heroInfo, type ReplayData } from "@/lib/replay";
import { sendSeasonVoteNotices, voteNotice, type NoticeImage } from "@/lib/season-vote-notices";
import { requireAdmin } from "@/lib/session";
import { escapeTelegramHtml, notifyChatId, sendTelegramMessage, sendTelegramPhotoBuffer } from "@/lib/telegram";
import { displayName } from "@/lib/utils";
import { mainVoteOpen, openVoteTargets } from "@/lib/season-vote-window";
import { parseParticipantIds } from "@/lib/season-participant-ids";

async function postHandler(request: NextRequest) {
  const admin = await requireAdmin();
  let image: NoticeImage | undefined;
  let body;
  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Не удалось прочитать вложение" }, { status: 400 });
    try {
      body = JSON.parse(String(form.get("request") || "{}"));
    } catch {
      return NextResponse.json({ error: "Некорректные параметры рассылки" }, { status: 400 });
    }
    const photo = form.get("photo");
    if (photo instanceof File && photo.size) {
      const ext = photo.type === "image/png" ? "png" : photo.type === "image/jpeg" ? "jpg" : null;
      if (!ext || photo.size > 8 * 1024 * 1024) {
        return NextResponse.json({ error: "Выберите PNG или JPEG размером до 8 МБ" }, { status: 400 });
      }
      const buffer = Buffer.from(await photo.arrayBuffer());
      const valid = ext === "png" ? buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        : buffer.subarray(0, 3).toString("hex") === "ffd8ff";
      if (!valid) return NextResponse.json({ error: "Файл изображения повреждён или имеет другой формат" }, { status: 400 });
      image = { buffer, filename: `season.${ext}` };
    }
  } else {
    body = await request.json().catch(() => ({}));
  }
  const { seasonId, voterId, allIncomplete, testToAdmin, recap, caption } = body ?? {};
  if (typeof seasonId !== "string") return NextResponse.json({ error: "Укажите сезон" }, { status: 400 });

  const season = await prisma.ratingSeason.findUnique({ where: { id: seasonId } });
  if (!season) return NextResponse.json({ error: "Сезон не найден" }, { status: 404 });

  if (recap) {
    if (!season.finalizedAt) return NextResponse.json({ error: "Сначала завершите сезон" }, { status: 400 });
    const session = { seriesId: null, status: "COMPLETED" as const,
      date: { gte: season.openedAt ?? season.createdAt, lte: season.finalizedAt } };
    const [standings, games, replays] = await Promise.all([
      getSeasonLeaderboard(season.id),
      prisma.matchGame.count({ where: { session } }),
      prisma.matchReplay.findMany({ where: { session }, select: { data: true } }),
    ]);
    const top = standings.slice(0, 5).map((row, index) =>
      `${index + 1}. ${escapeTelegramHtml(displayName(row).slice(0, 32))} · ${formatPoints(row.totalPoints)}`);
    const picks = new Map<number, number>();
    const bans = new Map<number, number>();
    let picksCovered = 0;
    let bansCovered = 0;
    for (const replay of replays) {
      const data = replay.data as ReplayData | null;
      const players = Array.isArray(data?.players) ? data.players : [];
      const draft = Array.isArray(data?.draft) ? data.draft : [];
      const picked = players.map(row => row.heroId).filter((id): id is number => typeof id === "number" && id > 0);
      const banned = draft.filter(row => row.pick === false && row.heroId > 0).map(row => row.heroId);
      if (picked.length) picksCovered++;
      if (banned.length) bansCovered++;
      for (const id of new Set(picked)) picks.set(id, (picks.get(id) ?? 0) + 1);
      for (const id of new Set(banned)) bans.set(id, (bans.get(id) ?? 0) + 1);
    }
    const popular = (counts: Map<number, number>) => [...counts].sort(([a, x], [b, y]) => y - x || a - b).slice(0, 2)
      .map(([id, count]) => `${escapeTelegramHtml(heroInfo(id).name)} (${count})`).join(", ");
    const text = [`<b>${SEASON_LABELS[season.name]} ${season.year}. Сезон завершён!</b>`,
      `Сыграно карт 5×5: ${games}`, ...(top.length ? ["<b>Топ сезона</b>", ...top] : []),
      picksCovered ? `Чаще выбирали (карт с данными: ${picksCovered}): ${popular(picks)}` : "",
      bansCovered ? `Чаще банили (карт с данными: ${bansCovered}): ${popular(bans)}` : "",
      typeof caption === "string" ? escapeTelegramHtml(caption.trim().slice(0, 200)) : ""].filter(Boolean).join("\n");
    if (testToAdmin) return sendTest(admin.id, text, image);

    const selected = recipientFilter(body);
    const students = await prisma.user.findMany({ where: { role: "STUDENT", ...(selected ? { id: { in: [...selected] } } : {}) } });
    let sent = 0;
    const failed: string[] = [];
    for (const student of students) {
      if (await send(notifyChatId(student), text, image)) sent++;
      else failed.push(displayName(student));
    }
    return NextResponse.json({ sent, skipped: failed.length, failed });
  }

  if (!season.isActive || (!mainVoteOpen(season) &&
    !openVoteTargets(season, parseParticipantIds(season.participantIds)).length)) {
    return NextResponse.json({ error: "Голосование закрыто" }, { status: 400 });
  }
  if (testToAdmin) return sendTest(admin.id, voteNotice(season, 1), image);
  const recipients = allIncomplete ? recipientFilter(body) : new Set<string>(typeof voterId === "string" ? [voterId] : []);
  const result = await sendSeasonVoteNotices(season, { recipients, image });
  if (!result.sent && !result.skipped) {
    return NextResponse.json({ error: "Среди выбранных учеников все уже проголосовали" }, { status: 400 });
  }
  return NextResponse.json(result);
}

async function send(chatId: string | null | undefined, text: string, image?: NoticeImage) {
  return chatId && await (image ? sendTelegramPhotoBuffer(chatId, image.buffer, image.filename, text).then(row => row.ok)
    : sendTelegramMessage(chatId, text)).catch(() => false);
}

async function sendTest(id: string, text: string, image?: NoticeImage) {
  const admin = await prisma.user.findUniqueOrThrow({ where: { id } });
  if (!await send(notifyChatId(admin), `<b>Тестовое сообщение</b>\n\n${text}`, image)) {
    return NextResponse.json({ error: "Не удалось отправить тест. Проверьте привязку Telegram" }, { status: 400 });
  }
  return NextResponse.json({ success: true, test: true });
}

export const POST = handleAuth(postHandler);
