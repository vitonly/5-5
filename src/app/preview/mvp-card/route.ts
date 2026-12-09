import { NextRequest, NextResponse } from "next/server";
import { buildMatchMvpImage } from "@/lib/match-summary-image";

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV !== "development" || process.env.STARTDOTA_LOCAL_PREVIEW !== "1") {
    return new NextResponse(null, { status: 404 });
  }
  const second = request.nextUrl.searchParams.get("game") === "2";
  return buildMatchMvpImage({
    game: second ? 2 : 1,
    date: new Date("2026-11-28T15:00:00+03:00"),
    playerName: second ? "Север" : "Mirage",
    heroId: second ? 74 : 11,
    team: second ? "DIRE" : "RADIANT",
    radiantScore: second ? 35 : 37,
    direScore: second ? 41 : 28,
    durationSec: second ? 2399 : 2655,
    score: second ? 57.47 : 63.61,
    points: 0.5,
    kda: second ? "13/3/19" : "14/6/17",
    heroDamage: second ? 30131 : 34631,
    towerDamage: second ? 2750 : 10575,
  });
}
