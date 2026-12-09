const { randomBytes } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const { setTimeout: sleep } = require("node:timers/promises");
const SteamUser = require("steam-user");
const Dota = require("dota2-fork");
const Long = require("long");

const steamBase = 76561197960265728n;
const decimal = value => /^\d{1,20}$/.test(String(value ?? ""));
const steamId = accountId => (steamBase + BigInt(accountId)).toString();
const enumTeam = Dota.schema.DOTA_GC_TEAM;
const state = Dota.schema.CSODOTALobby.State;
const outcomes = Dota.schema.EMatchOutcome;
const sides = { RADIANT: enumTeam.DOTA_GC_TEAM_GOOD_GUYS, DIRE: enumTeam.DOTA_GC_TEAM_BAD_GUYS };
const lobbyDefaults = { region: Dota.ServerRegion.STOCKHOLM, mode: Dota.schema.DOTA_GameMode.DOTA_GAMEMODE_CD };
const lobbyChatType = Dota.schema.DOTAChatChannelType_t.DOTAChannelType_Lobby;
const lobbyChatName = id => `Lobby_${id}`;
const STEAM_RECOVERY_MS = 120_000;

async function countDownLobby(dota, lobbyId, ready, wait = sleep) {
  const channel = lobbyChatName(lobbyId);
  const connected = () => dota.chatChannels.some(row => row.channel_name === channel && row.channel_type === lobbyChatType);
  let interrupted = false;
  const observe = () => { if (!ready()) interrupted = true; };
  dota.on("practiceLobbyUpdate", observe);
  dota.on("practiceLobbyCleared", observe);
  try {
    for (let seconds = 10; seconds > 0; seconds--) {
      if (interrupted || !connected() || !ready()) break;
      dota.sendMessage(`Матч стартует через ${seconds} с`, channel, lobbyChatType);
      await wait(1000);
    }
    if (interrupted || !connected() || !ready()) {
      if (connected() && String(dota.Lobby?.lobby_id) === lobbyId && dota.Lobby.state === state.UI) {
        dota.sendMessage("Отсчёт отменён. Ждём, пока все займут свои слоты.", channel, lobbyChatType);
      }
      return false;
    }
    dota.launchPracticeLobby();
    return true;
  } finally {
    dota.off("practiceLobbyUpdate", observe);
    dota.off("practiceLobbyCleared", observe);
  }
}

function rosterIsSeated(roster, members) {
  if (!Array.isArray(roster) || roster.length !== 10) return false;
  const playing = members.filter(member => Object.values(sides).includes(member.team));
  return playing.length === 10 && new Set(playing.map(member => String(member.id))).size === 10 &&
    roster.every(player => playing.some(member => String(member.id) === steamId(player.accountId) && member.team === sides[player.team]));
}

function replayUrl(match, expectedId) {
  if (!decimal(expectedId) || String(match?.match_id) !== expectedId ||
    !Number.isInteger(match.cluster) || match.cluster <= 0 || match.cluster > 999 ||
    !Number.isInteger(match.replay_salt) || match.replay_salt <= 0 || match.replay_salt > 4294967295) return null;
  return new URL(`http://replay${match.cluster}.valve.net/570/${expectedId}_${match.replay_salt}.dem.bz2`);
}

function requestDetails(dota, id) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Steam не вернул данные карты")), 15_000);
    dota.requestMatchDetails(Long.fromString(id, true), (error, response) => {
      clearTimeout(timer);
      if (error) reject(new Error("Steam отклонил запрос карты"));
      else resolve(response?.match ?? null);
    });
  });
}

function watchSteamConnection(client, dota, now = () => performance.now()) {
  let unavailableSince = now();
  let loginError;
  const unavailable = () => { unavailableSince ??= now(); };
  client.on("loggedOn", () => dota.launch());
  client.on("disconnected", unavailable);
  client.on("error", error => {
    unavailable();
    const code = Number.isInteger(error?.eresult) ? ` (код Steam ${error.eresult})` : "";
    loginError ??= new Error(`Steam прервал вход${code}. Требуется перезапуск бота.`);
  });
  dota.on("ready", () => {
    if (loginError) return;
    unavailableSince = null;
    console.log("Dota Game Coordinator подключён");
  });
  dota.on("unready", unavailable);
  dota.on("hellotimeout", unavailable);
  return {
    ready: () => unavailableSince === null,
    assertHealthy() {
      if (loginError) throw loginError;
      if (unavailableSince !== null && now() - unavailableSince >= STEAM_RECOVERY_MS) {
        throw new Error("Dota Game Coordinator недоступен 2 минуты. Требуется перезапуск бота.");
      }
    },
  };
}

function steamBot(settings) {
  const client = new SteamUser({ dataDirectory: settings.dataDir });
  const dota = new Dota.Dota2Client(client, false, false);
  const connection = watchSteamConnection(client, dota);
  client.logOn({ refreshToken: settings.refreshToken });
  return { dota, client, ...connection };
}

function createWorker(settings, bot, fetcher = fetch) {
  const launched = new Map();
  const invitations = new Map();
  const creation = new Map();
  const importAfter = new Map();
  const coachRequested = new Map();
  const chatRequested = new Map();
  const auth = { Authorization: `Bearer ${settings.token}` };
  const endpoint = "/api/internal/dota-lobby";
  const request = async (path, options, timeout = 15_000) => {
    const response = await fetcher(new URL(path, settings.site), {
      ...options, headers: { ...auth, ...options?.headers }, redirect: "error", signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) {
      const error = new Error(`Сайт вернул HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  };
  const report = (job, status, fields = {}) => request(endpoint, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: job.id, status, ...fields }),
  });

  async function syncLobby(job) {
    const { dota } = bot;
    const ownSteamId = bot.client.steamID.getSteamID64();
    if (job.roster.some(player => steamId(player.accountId) === ownSteamId)) {
      await report(job, "ERROR", { error: "Нужен отдельный Steam-аккаунт бота, которого нет в составе" });
      return;
    }
    const title = `START+ ${job.id} · ${job.gameNumber}`;
    const lobby = dota.Lobby;
    const own = lobby && lobby.game_name === title && (!job.lobbyId || String(lobby.lobby_id) === job.lobbyId);
    if (!own) {
      if (job.status === "RUNNING" && job.dotaMatchId) {
        const details = await requestDetails(dota, job.dotaMatchId);
        if (details && String(details.match_id) === job.dotaMatchId && [2, 3].includes(details.match_outcome)) {
          await report(job, "DEMO_PENDING", { dotaMatchId: job.dotaMatchId });
        }
        return;
      }
      if (job.status === "OPEN" && !lobby && Date.now() - Date.parse(job.updatedAt) > 90_000) {
        await report(job, "ERROR", { error: "Steam-лобби было закрыто до начала карты" });
      }
      if (lobby || job.status === "OPEN" || Date.now() - (creation.get(job.id) ?? 0) < 30_000) return;
      creation.set(job.id, Date.now());
      dota.createPracticeLobby({
        game_name: title, pass_key: randomBytes(10).toString("hex"),
        server_region: settings.region, game_mode: settings.mode, allow_cheats: false, fill_with_bots: false,
      });
      return;
    }
    const lobbyId = String(lobby.lobby_id);
    const matchId = String(lobby.match_id ?? "0");
    if (job.status === "QUEUED") await report(job, "OPEN", { lobbyId });
    if (matchId !== "0" && [state.RUN, state.POSTGAME].includes(lobby.state)) {
      await report(job, "RUNNING", { lobbyId, dotaMatchId: matchId });
      if (lobby.state === state.POSTGAME || [
        outcomes.k_EMatchOutcome_RadVictory, outcomes.k_EMatchOutcome_DireVictory,
      ].includes(lobby.match_outcome)) {
        if (lobby.match_outcome && ![2, 3].includes(lobby.match_outcome)) {
          await report(job, "ERROR", { error: "Карта завершилась без победителя" });
        } else {
          await report(job, "DEMO_PENDING", { lobbyId, dotaMatchId: matchId });
        }
        dota.leavePracticeLobby();
      }
      return;
    }
    if (lobby.state !== state.UI || job.status === "RUNNING") return;
    if (job.session.status === "COMPLETED" || job.session.games.some(game => game.gameNumber === job.gameNumber)) {
      await report(job, "ERROR", { error: "Карта уже записана вручную" });
      dota.leavePracticeLobby();
      return;
    }
    const members = lobby.all_members ?? lobby.members ?? [];
    const host = members.find(member => String(member.id) === ownSteamId);
    if (host?.coach_team !== sides.RADIANT || Object.values(sides).includes(host.team)) {
      if (host && Date.now() - (coachRequested.get(job.id) ?? 0) >= 10_000) {
        coachRequested.set(job.id, Date.now());
        dota.sendToGC(Dota.schema.EDOTAGCMsg.k_EMsgGCPracticeLobbySetCoach,
          new Dota.schema.CMsgPracticeLobbySetCoach({ team: sides.RADIANT }));
      }
      return;
    }
    if (rosterIsSeated(job.roster, members)) {
      const channel = lobbyChatName(lobbyId);
      if (!dota.chatChannels.some(row => row.channel_name === channel && row.channel_type === lobbyChatType)) {
        if (Date.now() - (chatRequested.get(job.id) ?? 0) >= 15_000) {
          chatRequested.set(job.id, Date.now());
          dota.joinChat(channel, lobbyChatType);
        }
        return;
      }
      const readyToLaunch = () => bot.ready() && String(dota.Lobby?.lobby_id) === lobbyId &&
        dota.Lobby.state === state.UI && rosterIsSeated(job.roster, dota.Lobby.all_members ?? dota.Lobby.members ?? []);
      if (Date.now() - (launched.get(job.id) ?? 0) >= 30_000 &&
        await countDownLobby(dota, lobbyId, readyToLaunch, settings.countdownWait)) launched.set(job.id, Date.now());
      return;
    }
    let delivery = invitations.get(job.id);
    if (delivery?.lobbyId !== lobbyId) {
      delivery = { lobbyId, sent: new Set(), complete: false };
      invitations.set(job.id, delivery);
    }
    if (!delivery.complete) {
      for (const player of job.roster) {
        if (!bot.ready() || String(dota.Lobby?.lobby_id) !== lobbyId) return;
        const id = steamId(player.accountId);
        if (delivery.sent.has(id) || members.some(member => String(member.id) === id)) continue;
        dota.inviteToLobby(Long.fromString(id, true));
        delivery.sent.add(id);
        if (settings.inviteDelay !== 0) await sleep(settings.inviteDelay ?? 250);
      }
      delivery.complete = true;
      console.log(`Steam-лобби ${lobbyId}: запросов на приглашение ${delivery.sent.size}`);
    }
  }

  async function fetchReplay(job) {
    if (Date.now() < (importAfter.get(job.id) ?? 0)) return;
    importAfter.set(job.id, Date.now() + 60_000);
    const match = await requestDetails(bot.dota, job.dotaMatchId);
    const url = replayUrl(match, job.dotaMatchId);
    if (!url) return;
    const response = await fetcher(url, { redirect: "error", signal: AbortSignal.timeout(240_000) });
    if (!response.ok || !response.body) return;
    const path = `/api/matches/replay?sessionId=${encodeURIComponent(job.sessionId)}&gameNumber=${job.gameNumber}`;
    try {
      await request(path, {
        method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: response.body, duplex: "half",
      }, 290_000);
      importAfter.delete(job.id);
    } catch (error) {
      if (error.status === 409) await report(job, "ERROR", { error: "Демка не прошла сверку. Проверьте ID матча, составы и победителя." });
      else throw error;
    }
  }

  return async function tick() {
    if (!bot.ready()) return;
    const { lobby, imports } = await request(endpoint);
    if (lobby) await syncLobby(lobby);
    for (const job of imports) {
      try { await fetchReplay(job); }
      catch (error) { console.error("Steam-бот: повторим получение демки", error.message); }
    }
  };
}

async function main() {
  const site = new URL(process.env.DOTA_LOBBY_SITE || "http://127.0.0.1:3000");
  const settings = {
    site, token: process.env.DOTA_LOBBY_TOKEN, refreshToken: process.env.STEAM_REFRESH_TOKEN ||
      (process.env.STEAM_TOKEN_FILE ? (await readFile(process.env.STEAM_TOKEN_FILE, "utf8")).trim() : undefined),
    dataDir: process.env.STEAM_DATA_DIR, region: Number(process.env.DOTA_SERVER_REGION || lobbyDefaults.region),
    mode: Number(process.env.DOTA_GAME_MODE || lobbyDefaults.mode),
  };
  if (!settings.token || settings.token.length < 32 || !settings.refreshToken || !Number.isInteger(settings.region) || settings.region < 1 ||
    !Number.isInteger(settings.mode) || settings.mode < 1) throw new Error("Укажите настройки сайта, Steam, региона и режима игры");
  if ((site.protocol !== "https:" && !(site.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname))) ||
    site.username || site.password) throw new Error("Для сайта нужен HTTPS или локальный HTTP");
  const bot = steamBot(settings);
  const tick = createWorker(settings, bot);
  let stop = false;
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => { stop = true; });
  try {
    while (!stop) {
      // Ошибку подключения обрабатывает systemd. Ошибки отдельной задачи повторяем в этом же процессе.
      bot.assertHealthy();
      try { await tick(); }
      catch (error) { console.error("Steam-бот: задача будет повторена", error.message); }
      if (!stop) await sleep(4_000);
    }
  } finally {
    bot.dota.exit();
    bot.client.logOff();
  }
}

if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { rosterIsSeated, replayUrl, createWorker, sides, lobbyDefaults, countDownLobby, lobbyChatName, lobbyChatType, watchSteamConnection };
