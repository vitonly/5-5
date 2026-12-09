import { NextRequest, NextResponse } from "next/server";
import { handleAuth } from "@/lib/api-auth";
import { canSelectCardSkin, CLASSIC_SKIN } from "@/lib/card-skins";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const PATCH = handleAuth(async (request: NextRequest) => {
  const user = await requireUser();
  if (!user.profile) return NextResponse.json({ error: "Профиль не найден" }, { status: 404 });

  const body = await request.json().catch(() => null);
  const skinId = body?.skinId;
  if (typeof skinId !== "string") {
    return NextResponse.json({ error: "Выберите скин" }, { status: 400 });
  }

  const unlock = skinId === CLASSIC_SKIN ? null : await prisma.cardSkinUnlock.findUnique({
    where: { userId_skinId: { userId: user.id, skinId } },
    select: { skinId: true },
  });
  if (!canSelectCardSkin(skinId, unlock ? [unlock.skinId] : [])) {
    return NextResponse.json({ error: "Этот скин ещё не открыт" }, { status: 403 });
  }

  await prisma.playerProfile.update({ where: { userId: user.id }, data: { selectedCardSkin: skinId } });
  return NextResponse.json({ skinId });
});
