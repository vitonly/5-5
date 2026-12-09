import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { handleAuth } from "@/lib/api-auth";

export const PATCH = handleAuth(async () => {
  await requireAdmin();
  return NextResponse.json({ error: "Старые занятия хранятся в архиве." }, { status: 410 });
});
export const DELETE = PATCH;
