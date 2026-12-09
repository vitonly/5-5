const { spawnSync } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { parseEnv } = require("node:util");

const root = resolve(__dirname, "..");
const env = { ...process.env };
const envFiles = [".env", ".env.local", ".env.development", ".env.development.local", ".env.example"];

// Override application settings before Next.js loads dotenv files.
for (const name of envFiles) {
  const path = resolve(root, name);
  if (!existsSync(path)) continue;
  for (const key of Object.keys(parseEnv(readFileSync(path, "utf8")))) env[key] = "";
}

Object.assign(env, {
  NODE_ENV: "development",
  STARTDOTA_LOCAL_PREVIEW: "1",
  NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3100",
  DATABASE_URL: "postgresql://preview:preview@127.0.0.1:5432/startdota_preview",
});

const { status, error } = spawnSync(process.execPath, [
  require.resolve("next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "3100",
], { cwd: root, env, stdio: "inherit" });

if (error) console.error(error.message);
process.exitCode = status ?? 1;
