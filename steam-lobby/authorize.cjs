const { writeFile, stat } = require("node:fs/promises");
const { resolve } = require("node:path");
const qr = require("qrcode-terminal");
const { EAuthTokenPlatformType, LoginSession } = require("steam-session");

async function authorize() {
  const target = resolve(process.argv[2] || "steam-token.txt");
  if (await stat(target).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  })) throw new Error("Файл входа уже существует. Выберите другое имя для нового входа.");
  const session = new LoginSession(EAuthTokenPlatformType.SteamClient, { machineFriendlyName: "START+ Lobby Bot" });
  const completion = new Promise((resolve, reject) => {
    session.once("authenticated", resolve);
    session.once("timeout", () => reject(new Error("Время ожидания подтверждения Steam истекло")));
    session.once("error", () => reject(new Error("Steam не подтвердил вход")));
  });
  await Promise.all([completion, session.startWithQR().then(challenge => {
    console.log("Отсканируйте QR в приложении Steam под аккаунтом бота и подтвердите вход.");
    qr.generate(challenge.qrChallengeUrl, { small: true });
  })]);
  await writeFile(target, session.refreshToken, { flag: "wx", mode: 0o600 });
  console.log("Вход Steam подтверждён. Файл авторизации сохранён локально.");
}

authorize().catch(error => { console.error(error.message); process.exitCode = 1; });
