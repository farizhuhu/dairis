import { defineConfig } from "@playwright/test";
import { OUT_DIR } from "./tests/support/paths";

/**
 * Acceptance suite (tests/e2e) on the Mock provider, with the fake Mailpit and a network guard in every process.
 * RECORD_VIDEO=1 runs the 10-minute runbook recording in tests/video instead and saves a .webm.
 */
const RECORD = process.env.RECORD_VIDEO === "1";
const TEST_DIR = RECORD ? "tests/video" : "tests/e2e";

const SCRATCH = OUT_DIR;
const API_PORT = 4020;
const SIM_PORT = 4120;
const WEB_PORT = 5183;
const SMTP_PORT = 1125;
const MAILPIT_PORT = 8125;
const DB = `${SCRATCH}/e2e.db`;
const GUARD_LOG = `${SCRATCH}/e2e-network-guard.log`;
const env = {
  API_PORT: String(API_PORT),
  SIM_PORT: String(SIM_PORT),
  WEB_PORT: String(WEB_PORT),
  API_URL: `http://127.0.0.1:${API_PORT}`,
  DATABASE_PATH: DB,
  AI_PROVIDER: "mock",
  // Test stacks never read the owner's .env (keys, Live sign-in, providers).
  DAIRIS_NO_DOTENV: "1",
  // The owner may have a model key and a Live sign-in in the environment: a test never sees them.
  ANTHROPIC_API_KEY: "",
  OPENAI_API_KEY: "",
  AI_PROVIDER_LIVE: "",
  LIVE_PRODUCTION_ENABLED: "false",
  LIVE_USERNAME: "",
  LIVE_PASSWORD_HASH: "",
  LIVE_PERSONA_ORDER: "",
  CHAT_REMINDERS: "off",
  KEEP_WARM: "off",
  REPLY_CONSOLIDATION: "off",
  SEND_PAUSE: "off",
  NEXT_STEP_CHECK: "off",
  SIM_ARRIVAL_SECONDS: RECORD ? "6" : "2",
  // Record mode leaves the reply times unset so the backup video uses the realistic defaults (5 to 10 s for a normal customer).
  ...(RECORD ? {} : { SIM_REPLY_MIN_SECONDS: "0.3", SIM_REPLY_MAX_SECONDS: "0.6", SIM_LINE_GAP_SECONDS: "0.4" }),
  SIM_SURVEY_REPLY_MS: RECORD ? "4000" : "1500",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: String(SMTP_PORT),
  MAILPIT_API: `http://127.0.0.1:${MAILPIT_PORT}`,
  FAKE_MAILPIT_SMTP: String(SMTP_PORT),
  FAKE_MAILPIT_HTTP: String(MAILPIT_PORT),
  LOG_LEVEL: "warn",
  // Wi-Fi off: a dead proxy and a guard that refuses any non-loopback socket or DNS lookup in every Node process.
  HTTP_PROXY: "http://127.0.0.1:9",
  HTTPS_PROXY: "http://127.0.0.1:9",
  NO_PROXY: "127.0.0.1,localhost",
  NETWORK_GUARD_LOG: GUARD_LOG,
  NODE_OPTIONS: `--import ${process.cwd()}/tests/support/network-guard.mjs`,
};

export default defineConfig({
  testDir: TEST_DIR,
  testMatch: RECORD ? "*.video.ts" : "*.spec.ts",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: RECORD ? 1_500_000 : 180_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: `${SCRATCH}/${RECORD ? "backup-video-raw" : "e2e-results"}`,
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    screenshot: "only-on-failure",
    video: RECORD ? { mode: "on", size: { width: 1440, height: 900 } } : "off",
  },
  webServer: [
    { command: `rm -f ${GUARD_LOG} && pnpm exec tsx tests/support/run-fake-mailpit.ts`, url: `http://127.0.0.1:${MAILPIT_PORT}/api/v1/messages`, env, reuseExistingServer: false, timeout: 60_000 },
    { command: "pnpm db:reset && pnpm --filter @dairis/api exec tsx src/server.ts", url: `http://127.0.0.1:${API_PORT}/health`, env, reuseExistingServer: false, timeout: 60_000 },
    { command: "pnpm --filter @dairis/simulator exec tsx src/index.ts", url: `http://127.0.0.1:${SIM_PORT}/health`, env, reuseExistingServer: false, timeout: 60_000 },
    { command: `pnpm --filter @dairis/web exec vite --port ${WEB_PORT} --strictPort`, url: `http://127.0.0.1:${WEB_PORT}/`, env, reuseExistingServer: false, timeout: 60_000 },
  ],
});
