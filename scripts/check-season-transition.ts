import assert from "node:assert/strict";
import { prisma } from "../src/lib/db";
import { beginSeason, finalizeSeason, previewSeasonFinalization } from "../src/lib/seasons";
import { getSeasonLeaderboard } from "../src/lib/points";

async function check() {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.pathname, "/season_transition_test");
  const group = await prisma.studentGroup.create({ data: { name: "Тестовая группа сезона" } });
  const student = await prisma.user.create({ data: { firstName: "Тестовый игрок", role: "STUDENT",
    studentGroups: { connect: { id: group.id } }, profile: { create: { rankTier: 80 } } } });
  const autumn = await beginSeason({ name: "AUTUMN", year: 2026, groupId: group.id });
  await prisma.playerProfile.update({ where: { userId: student.id }, data: { totalPoints: 4.5, finalRating: 90, skillMod: 23, vibeMod: 2 } });
  await prisma.pointLog.create({ data: { seasonId: autumn.id, userId: student.id, delta: 4.5, reason: "Проверочное начисление" } });
  await assert.rejects(beginSeason({ name: "WINTER", year: 2026 }), /завершите текущий сезон/);
  await assert.rejects(finalizeSeason(autumn.id), /закройте голосование/);
  await prisma.ratingSeason.update({ where: { id: autumn.id }, data: { status: "CLOSED" } });
  assert.equal((await previewSeasonFinalization(autumn.id)).standings[0].totalPoints, 4.5);
  const archived = await finalizeSeason(autumn.id);
  assert.ok(archived.finalizedAt);
  assert.equal(archived.isActive, false);
  const profile = await prisma.playerProfile.findUniqueOrThrow({ where: { userId: student.id } });
  assert.equal(profile.finalRating, 65);
  assert.equal(profile.totalPoints, 0);
  assert.equal(profile.skillMod, 0);
  assert.equal(profile.vibeMod, 0);
  const winter = await beginSeason({ name: "WINTER", year: 2026, groupId: group.id });
  assert.equal(winter.status, "OPEN");
  assert.deepEqual(JSON.parse(winter.participantIds), [student.id]);
  assert.equal(winter.votingClosesAt!.getTime() - winter.openedAt!.getTime(), 7 * 86_400_000);
  await prisma.playerProfile.update({ where: { userId: student.id }, data: { totalPoints: 2 } });
  await finalizeSeason(autumn.id);
  assert.equal((await prisma.playerProfile.findUniqueOrThrow({ where: { userId: student.id } })).totalPoints, 2);
  await prisma.pointLog.create({ data: { seasonId: autumn.id, userId: student.id, delta: 1, reason: "Проверочная поздняя запись" } });
  assert.equal((await getSeasonLeaderboard(autumn.id))[0].totalPoints, 4.5);
  console.log("Предпросмотр, архив, сброс, повторное закрытие и семидневное окно проверены.");
}

check().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
