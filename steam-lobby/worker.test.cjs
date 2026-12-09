const assert = require("node:assert/strict");
const test = require("node:test");
const { EventEmitter } = require("node:events");
const { createWorker, replayUrl, rosterIsSeated, sides, lobbyDefaults, countDownLobby, lobbyChatType, watchSteamConnection } = require("./worker.cjs");

const roster = Array.from({ length: 10 }, (_, i) => ({ accountId: 50 + i, team: i < 5 ? "RADIANT" : "DIRE" }));
const id64 = id => (76561197960265728n + BigInt(id)).toString();
const members = roster.map(player => ({ id: id64(player.accountId), team: sides[player.team] }));

test("a terminal Steam login error stops the worker instead of leaving it silently idle", () => {
  const client = new EventEmitter();
  const dota = new EventEmitter();
  const connection = watchSteamConnection(client, dota);
  dota.emit("ready");
  assert.equal(connection.ready(), true);
  client.emit("error", Object.assign(new Error("details stay private"), { eresult: 6 }));
  dota.emit("ready");
  assert.equal(connection.ready(), false);
  assert.throws(() => connection.assertHealthy(), /^Error: Steam прервал вход \(код Steam 6\)/);
});

test("a brief coordinator outage recovers, but repeated timeouts cannot postpone restart", () => {
  const client = new EventEmitter();
  const dota = new EventEmitter();
  let time = 0;
  const connection = watchSteamConnection(client, dota, () => time);
  assert.equal(connection.ready(), false);
  dota.emit("ready");
  dota.emit("unready");
  time = 60_000;
  connection.assertHealthy();
  dota.emit("ready");
  assert.equal(connection.ready(), true);
  time = 120_000;
  client.emit("disconnected");
  time = 220_000;
  dota.emit("hellotimeout");
  connection.assertHealthy();
  time = 240_000;
  assert.throws(() => connection.assertHealthy(), /недоступен 2 минуты/);
});

test("a lobby starts only with the intended ten Steam accounts on their teams", () => {
  assert.equal(rosterIsSeated(roster, members), true);
  assert.equal(rosterIsSeated(roster, members.slice(1)), false);
  assert.equal(rosterIsSeated(roster, members.map((member, i) => i === 0 ? { ...member, team: sides.DIRE } : member)), false);
  assert.equal(rosterIsSeated(roster, [{ id: id64(4), team: 3 }, ...members]), true);
});

test("the replay URL requires the tracked Dota match ID", () => {
  const match = { match_id: "9108977906", cluster: 236, replay_salt: 42 };
  assert.equal(replayUrl(match, "9108977906").href, "http://replay236.valve.net/570/9108977906_42.dem.bz2");
  assert.equal(replayUrl(match, "9109090841"), null);
  assert.equal(replayUrl({ ...match, cluster: "foo.example.com" }, "9108977906"), null);
});

test("worker creates a closed lobby, invites the roster, tracks the game and streams its demo", async () => {
  const invitations = [];
  let launched = 0;
  let opened = 0;
  let coached = 0;
  let upload = 0;
  let status = "QUEUED";
  let lobbyId = null;
  let dotaMatchId = null;
  const job = { id: "job1", sessionId: "session1", gameNumber: 1, roster, session: { status: "IN_PROGRESS", games: [] } };
  const countdown = [];
  const dota = Object.assign(new EventEmitter(), {
    Lobby: null,
    chatChannels: [{ channel_name: "Lobby_123", channel_type: lobbyChatType }],
    createPracticeLobby(options) {
      assert.ok(options.pass_key);
      assert.equal(options.server_region, 8);
      assert.equal(options.game_mode, 16);
      opened++;
      this.Lobby = { lobby_id: "123", game_name: options.game_name, state: 0, all_members: [{ id: id64(1), team: 0, coach_team: 5 }] };
    },
    sendToGC() {
      coached++;
      this.Lobby.all_members[0] = { id: id64(1), team: 3, coach_team: 0 };
    },
    inviteToLobby(id) { invitations.push(String(id)); },
    sendMessage(message) { countdown.push(message); },
    launchPracticeLobby() { launched++; },
    leavePracticeLobby() { this.Lobby = null; },
    requestMatchDetails(id, callback) { callback(null, { match: { match_id: id, cluster: 236, replay_salt: 42 } }); },
  });
  const tick = createWorker({ site: new URL("https://site.test"), token: "mock", ...lobbyDefaults, inviteDelay: 0, countdownWait: async () => {} },
    { dota, ready: () => true, client: { steamID: { getSteamID64: () => id64(1) } } }, async (url, options) => {
      if (url.hostname === "replay236.valve.net") return new Response("demo");
      assert.equal(options.headers.Authorization, "Bearer mock");
      if (url.pathname.endsWith("/replay")) {
        assert.equal(await new Response(options.body).text(), "demo");
        assert.equal(url.searchParams.get("sessionId"), "session1");
        assert.equal(url.searchParams.get("gameNumber"), "1");
        status = "IMPORTED";
        upload++;
        return Response.json({ ok: true });
      }
      if (options.method === "PATCH") {
        const update = JSON.parse(options.body);
        status = update.status;
        lobbyId = update.lobbyId ?? lobbyId;
        dotaMatchId = update.dotaMatchId ?? dotaMatchId;
        return Response.json({ ok: true });
      }
      const current = { ...job, status, lobbyId, dotaMatchId };
      return Response.json({ lobby: ["QUEUED", "OPEN", "RUNNING"].includes(status) ? current : null,
        imports: status === "DEMO_PENDING" ? [current] : [] });
    });
  await tick();
  await tick();
  assert.equal(coached, 1);
  assert.equal(invitations.length, 0);
  await tick();
  assert.equal(opened, 1);
  assert.deepEqual(invitations, roster.map(player => id64(player.accountId)));
  dota.Lobby.all_members = [...dota.Lobby.all_members, ...members];
  await tick();
  assert.equal(launched, 1);
  assert.deepEqual(countdown, Array.from({ length: 10 }, (_, i) => `Матч стартует через ${10 - i} с`));
  dota.Lobby = { ...dota.Lobby, state: 2, match_id: "9108977906" };
  await tick();
  assert.equal(status, "RUNNING");
  dota.Lobby = { ...dota.Lobby, state: 3, match_outcome: 2 };
  await tick();
  assert.equal(status, "DEMO_PENDING");
  assert.equal(upload, 0);
  await tick();
  await tick();
  assert.equal(status, "IMPORTED");
  assert.equal(upload, 1);
});

test("a player briefly leaving a side cancels the countdown", async () => {
  const sent = [];
  let seated = true;
  const dota = Object.assign(new EventEmitter(), {
    Lobby: { lobby_id: "123", state: 0 },
    chatChannels: [{ channel_name: "Lobby_123", channel_type: lobbyChatType }],
    sendMessage(message) { sent.push(message); },
    launchPracticeLobby() { assert.fail("Should not launch after a player leaves"); },
  });
  const result = await countDownLobby(dota, "123", () => seated, async () => {
    seated = false;
    dota.emit("practiceLobbyUpdate");
    seated = true;
  });
  assert.equal(result, false);
  assert.equal(sent.length, 2);
  assert.match(sent[1], /Отсчёт отменён/);
});
