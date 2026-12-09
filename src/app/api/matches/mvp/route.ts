import { NextRequest, NextResponse } from "next/server";
import { requireUser, requireAdmin } from "@/lib/session";
import {
  getMvpAdminBreakdown,
  getMvpStatusForUser,
} from "@/lib/match-mvp";
import { handleAuth } from "@/lib/api-auth";

async function getHandler(request: NextRequest) {
  const user = await requireUser();
  const sessionId = request.nextUrl.searchParams.get("sessionId");
  if (!sessionId) {
    return NextResponse.json({ error: "sessionId" }, { status: 400 });
  }


  if (request.nextUrl.searchParams.get("admin") === "1") {
    await requireAdmin();
    const breakdown = await getMvpAdminBreakdown(sessionId);
    return NextResponse.json({ breakdown });
  }

  const status = await getMvpStatusForUser(sessionId, user.id);
  return NextResponse.json({ status });
}

async function postHandler() {
  await requireUser();
  return NextResponse.json({ error: "Голосование закрыто. MVP определяется по демке каждой карты." }, { status: 410 });
}

// Нет входа / нет прав — ответ 401 / 403, а не «ошибка сервера»
export const GET = handleAuth(getHandler);
export const POST = handleAuth(postHandler);
