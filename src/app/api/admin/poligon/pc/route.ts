import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { handleAuth } from "@/lib/api-auth";

export const POST = handleAuth(async () => {
  await requireAdmin();
  return NextResponse.json({ error: "Открой новый пульт наставника. Старые занятия доступны в архиве." }, { status: 410 });
});
