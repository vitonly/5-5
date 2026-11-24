import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { applyAdminAdjustment } from "@/lib/points";
import { handleAuth } from "@/lib/api-auth";
import { parsePenaltyInput } from "@/lib/penalty-input";

async function getHandler() {
  await requireAdmin();
  const penalties = await prisma.penalty.findMany({
    include: { target: true, admin: true, series: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ penalties });
}

async function postHandler(request: NextRequest) {
  const admin = await requireAdmin();
  const body = await request.json();
  try {
    const { targetId, amount, reason, seriesId } = parsePenaltyInput(body ?? {});
    await applyAdminAdjustment(targetId, amount, reason, admin.id, seriesId);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Ошибка" },
      { status: 400 }
    );
  }

  return NextResponse.json({ success: true });
}

// Нет входа / нет прав — ответ 401 / 403, а не «ошибка сервера»
export const GET = handleAuth(getHandler);
export const POST = handleAuth(postHandler);
