import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { rmSync } from "node:fs";
import { SCRATCH } from "./helpers";

/**
 * A private stack (API, simulator, web) for the Live mode spec (docs/live-ewallet.md section 5): its own ports and database, the Mock provider
 * (no key, no network), Live switched on with a throwaway username and password whose hash is made here, quick arrivals and replies,
 * SEND_PAUSE and NEXT_STEP_CHECK off. The same network guard and fake Mailpit settings as the other stacks. Every process is started here and stopped by PID.
 * The owner's real Live password is never used or written anywhere in the tests.
 */
export const PORTS = { api: 4029, sim: 4129, web: 5192 };
export const LIVE_WEB = `http://127.0.0.1:${PORTS.web}`;
export const LIVE_USER = "e2e-owner";
export const LIVE_PASSWORD = "e2e-throwaway-password-1";
const DB = `${SCRATCH}/e2e-live.db`;
const GUARD = `${SCRATCH}/e2e-live-network-guard.log`;

/** scrypt$<saltHex>$<hashHex>, the format the API checks (N 16384, r 8, p 1, key length 32, 16 byte salt). */
const hashOf = (password: string) => {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex")}`;
};

const env = (hash: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
  ...process.env,
  API_PORT: String(PORTS.api),
  SIM_PORT: String(PORTS.sim),
  WEB_PORT: String(PORTS.web),
  API_URL: `http://127.0.0.1:${PORTS.api}`,
  DATABASE_PATH: DB,
  AI_PROVIDER: "mock",
  // Test stacks never read the owner's .env (keys, Live sign-in, providers).
  DAIRIS_NO_DOTENV: "1",
  AI_PROVIDER_LIVE: "",
  ANTHROPIC_API_KEY: "",
  OPENAI_API_KEY: "",
  LIVE_PERSONA_ORDER: "",
  CHAT_REMINDERS: "off",
  REPLY_CONSOLIDATION: "off",
  SEND_PAUSE: "off",
  NEXT_STEP_CHECK: "off",
  KEEP_WARM: "off",
  LIVE_PRODUCTION_ENABLED: "true",
  LIVE_USERNAME: LIVE_USER,
  LIVE_PASSWORD_HASH: hash,
  LIVE_MAX_CUSTOMERS: "12",
  LIVE_DAILY_BUDGET_RM: "10",
  LIVE_ARRIVAL_MIN_SECONDS: "1",
  LIVE_ARRIVAL_MAX_SECONDS: "2",
  SIM_LIVE_POLL_SECONDS: "0.5",
  SIM_ARRIVAL_SECONDS: "2",
  SIM_REPLY_MIN_SECONDS: "0.3",
  SIM_REPLY_MAX_SECONDS: "0.6",
  SIM_LINE_GAP_SECONDS: "0.4",
  SIM_SURVEY_REPLY_MS: "1500",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1125",
  MAILPIT_API: "http://127.0.0.1:8125",
  LOG_LEVEL: "warn",
  HTTP_PROXY: "http://127.0.0.1:9",
  HTTPS_PROXY: "http://127.0.0.1:9",
  NO_PROXY: "127.0.0.1,localhost",
  NETWORK_GUARD_LOG: GUARD,
  NODE_OPTIONS: `--import ${process.cwd()}/tests/support/network-guard.mjs`,
  ...extra,
});

async function waitFor(url: string, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await fetch(url)).status < 500) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${url} did not come up`);
}

export interface Stack { stop: () => void }

/** extra overrides the environment of every process (the gaps spec turns No Next Step on and sets LIVE_PERSONA_ORDER). */
export async function startStack(extra: Record<string, string> = {}): Promise<Stack> {
  for (const f of [DB, `${DB}-wal`, `${DB}-shm`, GUARD]) rmSync(f, { force: true });
  const e = env(hashOf(LIVE_PASSWORD), extra);
  const reset = spawnSync("pnpm", ["-s", "db:reset"], { env: e, encoding: "utf8" });
  if (reset.status !== 0) throw new Error(`db:reset failed: ${reset.stderr}`);
  const procs: ChildProcess[] = [];
  const run = (args: string[]) => {
    const p = spawn("pnpm", args, { env: e, detached: true, stdio: "ignore" });
    procs.push(p);
  };
  const stop = () => { for (const p of procs) { if (p.pid) { try { process.kill(-p.pid, "SIGTERM"); } catch { /* already gone */ } } } };
  try {
    run(["--filter", "@dairis/api", "exec", "tsx", "src/server.ts"]);
    await waitFor(`http://127.0.0.1:${PORTS.api}/health`);
    run(["--filter", "@dairis/simulator", "exec", "tsx", "src/index.ts"]);
    run(["--filter", "@dairis/web", "exec", "vite", "--port", String(PORTS.web), "--strictPort"]);
    await waitFor(`http://127.0.0.1:${PORTS.sim}/health`);
    await waitFor(`${LIVE_WEB}/`);
  } catch (err) { stop(); throw err; }
  return { stop };
}
