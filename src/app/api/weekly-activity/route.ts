import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleAuth } from "@/lib/api-auth";
import { requireAdmin, requireUser } from "@/lib/session";
import { replayMatchId } from "@/lib/weekly-activity-rules";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function postHandler(request: NextRequest) {
  const user = await requireUser();
  const input = await request.json().catch(() => null);
  if (input?.action === "review") {
    await requireAdmin();
    if (typeof input.id !== "string" || typeof input.accept !== "boolean") return bad("Укажите разбор и решение тренера");
    const changed = await prisma.$transaction(async tx => {
      const season = await tx.ratingSeason.findFirst({ where: { isActive: true, weeklyActivityStartsAt: { not: null } } });
      if (!season?.weeklyActivityStartsAt) return false;
      await tx.$queryRaw`SELECT id FROM "RatingSeason" WHERE id = ${season.id} AND "isActive" FOR UPDATE`;
      const locked = await tx.ratingSeason.findUnique({ where: { id: season.id }, select: { isActive: true } });
      if (!locked?.isActive) return false;
      const now = new Date();
      const result = await tx.weeklyReplayReview.updateMany({ where: { id: input.id,
        submittedAt: { gte: season.weeklyActivityStartsAt }, acceptedAt: null, declinedAt: null },
        data: input.accept ? { acceptedAt: now } : { declinedAt: now } });
      return result.count === 1;
    });
    return changed ? NextResponse.json({ ok: true }) : bad("Этот разбор уже проверен или сезон завершён", 409);
  }

  if (user.role !== "STUDENT") return bad("Разборы отправляют ученики", 403);
  const matchId = typeof input?.match === "string" ? replayMatchId(input.match) : null;
  const takeaway = typeof input?.takeaway === "string" ? input.takeaway.trim() : "";
  if (!matchId || !takeaway || takeaway.length > 3000) return bad("Укажите ID игры или ссылку на матч и вывод до 3000 символов");
  const profile = await prisma.playerProfile.findUnique({ where: { userId: user.id }, select: { id: true } });
  if (!profile) return bad("Сначала настройте профиль игрока");
  const result = await prisma.$transaction(async tx => {
    const season = await tx.ratingSeason.findFirst({ where: { isActive: true, weeklyActivityStartsAt: { not: null } } });
    if (!season) return 0;
    await tx.$queryRaw`SELECT id FROM "RatingSeason" WHERE id = ${season.id} FOR UPDATE`;
    const locked = await tx.ratingSeason.findUnique({ where: { id: season.id }, select: { isActive: true } });
    if (!locked?.isActive) return 0;
    const record = await tx.weeklyReplayReview.createMany({ data: { userId: user.id, matchId, takeaway }, skipDuplicates: true });
    return record.count ? 1 : -1;
  });
  if (!result) return bad("Еженедельные очки пока не включены", 409);
  if (result < 0) return bad("Разбор этого матча уже отправлен", 409);
  return NextResponse.json({ ok: true });
}

export const POST = handleAuth(postHandler);
