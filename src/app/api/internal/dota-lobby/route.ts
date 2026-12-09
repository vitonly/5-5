import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isLobbyWorker } from "@/lib/dota-lobby";

const pending = ["QUEUED", "OPEN", "RUNNING", "DEMO_PENDING"];

export async function GET(request: Request) {
  if (!isLobbyWorker(request)) return NextResponse.json({ error: "Нет доступа" }, { status: 401 });
  const jobs = await prisma.dotaLobbyJob.findMany({
    where: { status: { in: pending }, session: { status: { in: ["IN_PROGRESS", "COMPLETED"] } } },
    orderBy: { createdAt: "asc" },
    include: { session: { select: { status: true, games: { select: { gameNumber: true } }, replays: { select: { gameNumber: true, dotaMatchId: true } } } } },
  });
  for (const job of jobs) {
    if (job.status === "DEMO_PENDING" && job.session.replays.some(replay =>
      replay.gameNumber === job.gameNumber && replay.dotaMatchId === job.dotaMatchId && job.dotaMatchId)) {
      await prisma.dotaLobbyJob.updateMany({ where: { id: job.id, status: "DEMO_PENDING" }, data: { status: "IMPORTED", error: null } });
      job.status = "IMPORTED";
    }
    if (job.status === "QUEUED" && (job.session.status === "COMPLETED" ||
      job.session.games.some(game => game.gameNumber === job.gameNumber) || Date.now() - job.updatedAt.getTime() > 3_600_000)) {
      await prisma.dotaLobbyJob.updateMany({ where: { id: job.id, status: "QUEUED" },
        data: { status: "ERROR", error: "Лобби не запущено" } });
      job.status = "ERROR";
    }
  }
  const lobby = jobs.find(job => ["OPEN", "RUNNING"].includes(job.status) ||
    (job.session.status === "IN_PROGRESS" && job.status === "QUEUED"));
  const imports = jobs.filter(job => job.status === "DEMO_PENDING" && job.dotaMatchId &&
    (job.session.status === "IN_PROGRESS" || job.session.games.some(game => game.gameNumber === job.gameNumber)));
  return NextResponse.json({ lobby: lobby ?? null, imports });
}

export async function PATCH(request: Request) {
  if (!isLobbyWorker(request)) return NextResponse.json({ error: "Нет доступа" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string") return NextResponse.json({ error: "Не указана карта" }, { status: 400 });
  const lobbyId = typeof body.lobbyId === "string" && /^\d{1,20}$/.test(body.lobbyId) ? body.lobbyId : undefined;
  const dotaMatchId = typeof body.dotaMatchId === "string" && /^\d{1,20}$/.test(body.dotaMatchId) && body.dotaMatchId !== "0" ? body.dotaMatchId : undefined;
  const status = body.status;
  const from = status === "OPEN" && lobbyId ? ["QUEUED", "OPEN"]
    : status === "RUNNING" && lobbyId && dotaMatchId ? ["OPEN", "RUNNING"]
    : status === "DEMO_PENDING" && dotaMatchId ? ["RUNNING", "DEMO_PENDING"]
    : status === "ERROR" ? pending : [];
  if (!from.length) return NextResponse.json({ error: "Неизвестное состояние карты" }, { status: 400 });
  const changed = await prisma.dotaLobbyJob.updateMany({
    where: { id: body.id, status: { in: from }, ...(lobbyId ? { OR: [{ lobbyId: null }, { lobbyId }] } : {}),
      AND: dotaMatchId ? [{ OR: [{ dotaMatchId: null }, { dotaMatchId }] }] : undefined },
    data: { status, lobbyId, dotaMatchId, error: status === "ERROR" && typeof body.error === "string" ? body.error.slice(0, 250) : null },
  });
  return changed.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Задание уже изменилось" }, { status: 409 });
}
