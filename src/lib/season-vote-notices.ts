import type { RatingSeason } from "@prisma/client";
import { prisma } from "@/lib/db";
import { seasonPlayerIds } from "@/lib/season-participants";
import { notifyChatId, sendTelegramMessage, sendTelegramPhotoBuffer } from "@/lib/telegram";
import { displayName } from "@/lib/utils";
import { openVoteTargets } from "@/lib/season-vote-window";

export function missingVoteTargets(voterId: string, ids: string[], ratings: { targetId: string }[], vibes: { targetId: string }[]) {
  const skill = new Set(ratings.map(row => row.targetId));
  const tilt = new Set(vibes.map(row => row.targetId));
  return ids.filter(id => id !== voterId && (!skill.has(id) || !tilt.has(id)));
}

export function voteNotice(season: Pick<RatingSeason, "skillVotingVersion">, missing: number, opening = false) {
  const url = `${(process.env.NEXT_PUBLIC_APP_URL || "https://www.startdota.ru").replace(/\/$/, "")}/match/vote`;
  const scale = season.skillVotingVersion === 2 ? "шесть навыков по шкале 1–5" : "силу по шкале 0–100";
  if (!missing) return "<b>Новый сезон открыт</b>\n\nВ вашей группе сейчас нет других игроков для оценки.";
  return `<b>${opening ? "Новый сезон открыт" : "Напоминание о голосовании"}</b>

Осталось оценить игроков: <b>${missing}</b>. Оцените ${scale} и отметьте тильт.

<a href="${url}">Перейти к голосованию</a>`;
}

export type NoticeImage = { buffer: Buffer; filename: string };

export async function sendSeasonVoteNotices(season: RatingSeason, options: {
  opening?: boolean; image?: NoticeImage; recipients?: Set<string> | null; targetId?: string;
}) {
  const ids = await seasonPlayerIds(season);
  const targets = openVoteTargets(season, ids).filter(id => !options.targetId || id === options.targetId);
  const [students, ratings, vibes] = await Promise.all([
    prisma.user.findMany({ where: { role: "STUDENT", id: { in: ids } } }),
    prisma.peerRating.findMany({ where: { seasonId: season.id }, select: { raterId: true, targetId: true } }),
    prisma.vibeVote.findMany({ where: { seasonId: season.id }, select: { voterId: true, targetId: true } }),
  ]);
  let sent = 0;
  const failed: string[] = [];
  for (const student of students) {
    if (options.recipients && !options.recipients.has(student.id)) continue;
    const missing = missingVoteTargets(student.id, targets, ratings.filter(row => row.raterId === student.id),
      vibes.filter(row => row.voterId === student.id)).length;
    if (!missing && !options.opening) continue;
    const chatId = notifyChatId(student);
    const message = voteNotice(season, missing, options.opening);
    const ok = chatId && await (options.image
      ? sendTelegramPhotoBuffer(chatId, options.image.buffer, options.image.filename, message).then(result => result.ok)
      : sendTelegramMessage(chatId, message)).catch(() => false);
    if (ok) sent++;
    else failed.push(displayName(student));
  }
  return { sent, skipped: failed.length, failed };
}
