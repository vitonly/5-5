import { it } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "./db";
import { applyAdminAdjustment, recalculateAllMatchWinPoints } from "./points";
import { getSeriesLeaderboard, removeSeriesPointsBySource, addSeriesPoints } from "./match-series";
import { recalculateAllPlayerStrengths } from "./seasons";
import { parsePenaltyInput } from "./penalty-input";

// Запускается только против отдельной временной БД, никогда против базы учеников.
const enabled = process.env.PENALTIES_INTEGRATION === "1";
it("изолированные зачёты: 8,9 − 1,5 = 7,4, порядок и статистика после пересчёта", { skip: !enabled }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/penalties_test_[a-z0-9_]+$/);
  try {
    const admin = await prisma.user.create({ data: { firstName: "Test admin", role: "ADMIN" } });
    const a = await prisma.user.create({ data: { firstName: "Test A", profile: { create: { totalPoints: 30, wins: 4, losses: 2 } } } });
    const b = await prisma.user.create({ data: { firstName: "Test B", profile: { create: { totalPoints: 20 } } } });
    const outsider = await prisma.user.create({ data: { firstName: "Test outsider" } });
    const series = await prisma.matchSeries.create({ data: { name: "Игры по сертификатам", participantIds: JSON.stringify([a.id, b.id]) } });
    const other = await prisma.matchSeries.create({ data: { name: "Other", isActive: false, participantIds: JSON.stringify([a.id]) } });
    const session = await prisma.matchSession.create({ data: { date: new Date(), seriesId: series.id } });
    const game = await prisma.matchGame.create({ data: { sessionId: session.id, gameNumber: 1, winnerTeam: "RADIANT", participants: { create: [
      { userId: a.id, team: "RADIANT", won: true, pointsAwarded: 8.4 },
      { userId: b.id, team: "DIRE", won: false, pointsAwarded: 7.5 },
    ] } } });
    await addSeriesPoints(series.id, a.id, 8.4, "Победа", { type: "MATCH_GAME", id: game.id });
    await addSeriesPoints(series.id, a.id, 0.5, "MVP", { type: "MATCH_MVP", id: session.id });
    await addSeriesPoints(series.id, b.id, 7.5, "Игра", { type: "MATCH_GAME", id: game.id });
    await addSeriesPoints(other.id, a.id, 9, "Other", { type: "MATCH_GAME", id: "other" });
    const baseline = await getSeriesLeaderboard(series);
    assert.equal(baseline[0].points, 8.9);
    const profileBefore = await prisma.playerProfile.findUniqueOrThrow({ where: { userId: a.id } });
    const input = parsePenaltyInput({ targetId: a.id, amount: "1,5", reason: "Тест", scope: "SERIES", seriesId: series.id });
    await applyAdminAdjustment(input.targetId, input.amount, input.reason, admin.id, input.seriesId);
    const check = async () => {
      const rows = await getSeriesLeaderboard(series);
      assert.deepEqual(rows.map((r) => [r.userId, r.points]), [[b.id, 7.5], [a.id, 7.4]]);
      for (const row of rows) {
        const original = baseline.find((r) => r.userId === row.userId)!;
        assert.deepEqual([row.games, row.wins, row.mvp], [original.games, original.wins, original.mvp]);
      }
      assert.equal((await getSeriesLeaderboard(other))[0].points, 9);
    };
    await check();
    assert.deepEqual(await prisma.playerProfile.findUnique({ where: { userId: a.id } }), profileBefore);
    assert.equal(await prisma.pointLog.count(), 0);
    const seriesPenalty = await prisma.penalty.findFirstOrThrow({ where: { seriesId: series.id } });
    assert.equal(seriesPenalty.amount, -1.5);
    assert.equal(await prisma.matchSeriesPoint.count({ where: { sourceType: "PENALTY", sourceId: seriesPenalty.id } }), 1);

    // Новый запрос после отключения клиента имитирует повторное открытие страницы.
    await prisma.$disconnect();
    await check();
    await recalculateAllMatchWinPoints();
    await recalculateAllPlayerStrengths();
    await check();
    // Пересоздание игровых очков по источнику не удаляет ручное списание.
    await removeSeriesPointsBySource("MATCH_GAME", game.id);
    await addSeriesPoints(series.id, a.id, 8.4, "Победа", { type: "MATCH_GAME", id: game.id });
    await addSeriesPoints(series.id, b.id, 7.5, "Игра", { type: "MATCH_GAME", id: game.id });
    await check();

    // Обычный штраф без нового параметра остаётся школьным.
    await applyAdminAdjustment(a.id, -2, "Школьный тест", admin.id);
    const school = await prisma.penalty.findFirstOrThrow({ where: { seriesId: null } });
    assert.equal(school.amount, -2);
    assert.equal((await prisma.playerProfile.findUniqueOrThrow({ where: { userId: a.id } })).totalPoints, 28);
    await check();
    assert.equal(await prisma.pointLog.count(), 1);
    const penalties = await prisma.penalty.count();
    await assert.rejects(applyAdminAdjustment(a.id, -1, "Closed", admin.id, other.id), /закрыт/);
    await assert.rejects(applyAdminAdjustment(outsider.id, -1, "Outsider", admin.id, series.id), /не участвует/);
    await assert.rejects(applyAdminAdjustment(a.id, 1, "Bonus", admin.id, series.id), /отрицательным/);
    assert.equal(await prisma.penalty.count(), penalties);
  } finally {
    await prisma.$disconnect();
  }
});
