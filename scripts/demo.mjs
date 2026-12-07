#!/usr/bin/env node
// pnpm demo: reset the demo database, check Mailpit, then start the API, simulator and web app (pnpm dev).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

/** Values for the Mailpit check: the environment first, then .env, then the defaults. Only these three keys are read from .env here. */
function setting(key, fallback) {
  if (process.env[key]) return process.env[key];
  if (existsSync(".env")) {
    const m = readFileSync(".env", "utf8").match(new RegExp(`^\\s*${key}\\s*=\\s*(.*?)\\s*$`, "m"));
    if (m && m[1]) return m[1].replace(/^["']|["']$/g, "");
  }
  return fallback;
}

const say = (s = "") => console.log(s);
const smtpHost = setting("SMTP_HOST", "localhost");
const smtpPort = Number(setting("SMTP_PORT", "1025"));
const mailpitApi = setting("MAILPIT_API", "http://localhost:8025").replace(/\/$/, "");
const apiPort = process.env.API_PORT ?? "4000";
const simPort = process.env.SIM_PORT ?? "4100";
const webPort = 5173; // fixed in apps/web: vite --port 5173 --strictPort

// 1. Reset: the start state, ready for the next judge
const started = Date.now();
const reset = spawnSync("pnpm", ["-s", "db:reset"], { stdio: "inherit" });
if (reset.status !== 0) {
  say("The database reset failed. Fix the error above and run pnpm demo again.");
  process.exit(reset.status ?? 1);
}
say(`Demo reset done in ${((Date.now() - started) / 1000).toFixed(1)} s.`);

// 2. Mailpit: Caira sends and reads survey email through it
const smtpUp = () => new Promise((resolve) => {
  const s = net.connect({ host: smtpHost === "localhost" ? "127.0.0.1" : smtpHost, port: smtpPort });
  const done = (ok) => { s.destroy(); resolve(ok); };
  s.setTimeout(1500, () => done(false));
  s.on("connect", () => done(true));
  s.on("error", () => done(false));
});
const apiUp = async () => {
  try { return (await fetch(`${mailpitApi}/api/v1/messages?limit=1`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
};
const [smtpOk, mailOk] = [await smtpUp(), await apiUp()];
if (smtpOk && mailOk) {
  say(`Mailpit is running: SMTP on port ${smtpPort}, mailbox at ${mailpitApi}.`);
} else {
  say(`Mailpit is not reachable (${[!smtpOk && `SMTP on port ${smtpPort}`, !mailOk && `the mailbox at ${mailpitApi}`].filter(Boolean).join(" and ")}).`);
  say("Start Mailpit with docker compose up -d");
  say("Continuing without it: chats, Quality and ROI work, but Caira cannot send or read survey email until Mailpit is up.");
}

// 3. Everything else
say();
say("Starting the API, the chat simulator and the web app. Press Ctrl+C to stop.");
say(`  Web app          http://localhost:${webPort}`);
say(`  Airis API        http://localhost:${apiPort}/health`);
say(`  Chat simulator   http://localhost:${simPort}/health`);
say(`  Mailpit          ${mailpitApi}`);
say();

const dev = spawn("pnpm", ["dev"], { stdio: "inherit" });
const stop = (sig) => () => { dev.kill(sig); };
process.on("SIGINT", stop("SIGINT"));
process.on("SIGTERM", stop("SIGTERM"));
dev.on("exit", (code, signal) => process.exit(code ?? (signal ? 0 : 1)));
