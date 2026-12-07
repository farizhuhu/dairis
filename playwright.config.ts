import { defineConfig } from "@playwright/test";

/** Single constant: the orchestrator moves the suite to tests/e2e once it passes. */
const TEST_DIR = "tests/e2e-draft";

const API_PORT = 4020;
const SIM_PORT = 4120;
const WEB_PORT = 5183;
const DB = "/tmp/claude-0/s/415688884659/scratchpad/e2e.db";
const env = {
  API_PORT: String(API_PORT),
  SIM_PORT: String(SIM_PORT),
  WEB_PORT: String(WEB_PORT),
  API_URL: `http://127.0.0.1:${API_PORT}`,
  DATABASE_PATH: DB,
  SIM_ARRIVAL_SECONDS: "2",
  SIM_REPLY_MIN_MS: "300",
  SIM_REPLY_MAX_MS: "600",
  LOG_LEVEL: "warn",
};

export default defineConfig({
  testDir: TEST_DIR,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: "/tmp/claude-0/s/415688884659/scratchpad/e2e-results",
  use: { baseURL: `http://127.0.0.1:${WEB_PORT}`, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, screenshot: "only-on-failure" },
  webServer: [
    { command: "pnpm db:reset && pnpm --filter @dairis/api exec tsx src/server.ts", url: `http://127.0.0.1:${API_PORT}/health`, env, reuseExistingServer: false, timeout: 60_000 },
    { command: "pnpm --filter @dairis/simulator exec tsx src/index.ts", url: `http://127.0.0.1:${SIM_PORT}/health`, env, reuseExistingServer: false, timeout: 60_000 },
    { command: `pnpm --filter @dairis/web exec vite --port ${WEB_PORT} --strictPort`, url: `http://127.0.0.1:${WEB_PORT}/`, env, reuseExistingServer: false, timeout: 60_000 },
  ],
});
