import { test } from "node:test";
import assert from "node:assert/strict";
import { decideCardMvp, rankCardMvp } from "./card-mvp";

function roster() {
  return Array.from({length:10}, (_,i) => ({
    accountId:i+1, team:i < 5 ? "RADIANT" : "DIRE", heroDamage:0, towerDamage:0,
    kills:0, deaths:0, assists:0, allyHealing:0, controlSeconds:0, visionSeconds:0, saves:0
  }));
}

test("a support can win with no kills or building damage", () => {
  const players = roster();
  Object.assign(players[0], { kills:6, heroDamage:9000, towerDamage:3000, deaths:6 });
  Object.assign(players[4], { assists:6, deaths:0, allyHealing:100, controlSeconds:3, visionSeconds:350, saves:1 });
  const result = rankCardMvp(players)!;
  assert.equal(result[0].accountId,5);
  assert.equal(result[0].score,70);
  assert.equal(result[0].values.kda,6);
  assert.equal(result[0].values.participation,1);
  assert.equal(result.find(p => p.accountId === 6)?.values.participation,0);
});

test("all eight metrics are normalized against both teams", () => {
  const players = roster();
  Object.assign(players[7], { kills:5, heroDamage:500, towerDamage:500, deaths:0, allyHealing:10, controlSeconds:2, visionSeconds:300, saves:1 });
  players[1].heroDamage=250;
  const result=rankCardMvp(players)!;
  assert.equal(result[0].score,100);
  assert.equal(result.find(p => p.accountId === 2)?.contributions.heroDamage,10);
});

test("incomplete, recovered and duplicate-player scoreboards cannot earn an MVP", () => {
  const players = roster();
  assert.equal(rankCardMvp(players.slice(1)),null);
  assert.equal(rankCardMvp(players.map((p,i) => i ? p : {...p, controlSeconds:null})),null);
  players[0].accountId=players[1].accountId;
  assert.equal(rankCardMvp(players),null);
});

test("participation breaks a score tie even when the other player did more damage", () => {
  const players = roster();
  players[5].kills = 1;
  Object.assign(players[0], { kills: 1, heroDamage: 100 });
  Object.assign(players[1], { kills: 1, heroDamage: 400 });
  const ranking = rankCardMvp(players)!;
  const highParticipation = ranking.findIndex(p => p.accountId === 6);
  const highDamage = ranking.findIndex(p => p.accountId === 1);
  assert.equal(ranking[highParticipation].score, ranking[highDamage].score);
  assert.ok(highParticipation < highDamage);
});


test("all tied leaders await the coach, independent of account order", () => {
  const players = roster().reverse();
  const ranking = rankCardMvp(players)!;
  const users = new Map(players.map(p => [p.accountId, String(p.accountId)]));
  const decision = decideCardMvp(ranking, users);
  assert.equal(decision.winnerId, null);
  assert.equal(decision.tiedUserIds.length, 10);
  assert.equal(decideCardMvp(ranking, users, "7").winnerId, "7");
  assert.equal(decideCardMvp(ranking, users, "11").winnerId, null);
  players[0].heroDamage = 100;
  assert.equal(decideCardMvp(rankCardMvp(players)!, users, "7").winnerId, String(players[0].accountId));
});
