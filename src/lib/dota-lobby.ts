import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { parseTeamAssignments } from "@/lib/match-lineup";
import { parseJsonArray } from "@/lib/utils";

export function lobbyAutomationEnabled() {
  return Boolean(process.env.DOTA_LOBBY_TOKEN && process.env.DOTA_LOBBY_TOKEN.length >= 32 && process.env.PARSER_URL);
}

export function isLobbyWorker(request: Request) {
  const secret = process.env.DOTA_LOBBY_TOKEN;
  const auth = request.headers.get("authorization") ?? "";
  if (!lobbyAutomationEnabled() || !secret || !auth.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(auth.slice(7));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function queueDotaLobby(sessionId: string, gameNumber: number) {
  if (!lobbyAutomationEnabled()) throw new Error("Steam-бот ещё не подключён. Можно начать сессию вручную.");
  if (gameNumber !== 1 && gameNumber !== 2) throw new Error("Выберите первую или вторую карту");
  const session = await prisma.matchSession.findUnique({
    where: { id: sessionId },
    include: { games: { select: { gameNumber: true } } },
  });
  if (!session || !["LINEUPS_CONFIRMED", "IN_PROGRESS"].includes(session.status)) throw new Error("Сначала утвердите составы");
  if (session.games.some(game => game.gameNumber === gameNumber)) throw new Error("Эта карта уже сыграна");
  if (gameNumber === 2 && (!session.games.some(game => game.gameNumber === 1) ||
    !session.lineupsGame2Confirmed || !session.teamAssignmentsGame2 || session.teamAssignmentsGame2 === "{}")) {
    throw new Error("Дождитесь результата первой карты и утвердите второй состав");
  }
  if (gameNumber === 2) {
    const first = await prisma.dotaLobbyJob.findUnique({ where: { sessionId_gameNumber: { sessionId, gameNumber: 1 } } });
    if (first && first.status !== "IMPORTED" && first.status !== "ERROR") throw new Error("Дождитесь разбора первой демки");
  }
  const game2 = gameNumber === 2 && session.teamAssignmentsGame2 && session.teamAssignmentsGame2 !== "{}";
  const assignments = parseTeamAssignments(game2 ? session.teamAssignmentsGame2 : session.teamAssignments);
  const teams = (["RADIANT", "DIRE"] as const).map(team => ({
    team,
    ids: Object.keys(assignments).length ? Object.entries(assignments).filter(([, value]) => value.team === team).map(([id]) => id)
      : parseJsonArray(team === "RADIANT" ? session.radiantPlayerIds : session.direPlayerIds),
  }));
  const ids = teams.flatMap(team => team.ids);
  if (teams.some(team => team.ids.length !== 5) || new Set(ids).size !== 10) throw new Error("Для лобби нужны два состава по пять разных игроков");
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: {
    id: true, firstName: true, profile: { select: { steamAccountId: true } },
  } });
  const byId = new Map(users.map(user => [user.id, user]));
  const missing = ids.filter(id => !byId.get(id)?.profile?.steamAccountId);
  if (missing.length) throw new Error(`Привяжите Steam: ${missing.map(id => byId.get(id)?.firstName ?? "игрок").join(", ")}`);
  const roster = teams.flatMap(team => team.ids.map(id => ({ team: team.team, accountId: byId.get(id)!.profile!.steamAccountId! })));
  if (new Set(roster.map(player => player.accountId)).size !== 10) throw new Error("Два игрока используют один Steam ID");
  return prisma.$transaction(async tx => {
    await tx.dotaLobbyJob.updateMany({ where: { sessionId, gameNumber, status: "ERROR", dotaMatchId: null },
      data: { status: "QUEUED", lobbyId: null, error: null, roster } });
    return tx.dotaLobbyJob.upsert({
      where: { sessionId_gameNumber: { sessionId, gameNumber } },
      create: { sessionId, gameNumber, roster }, update: {},
      select: { id: true, status: true },
    });
  });
}
