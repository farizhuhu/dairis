import { existsSync } from "node:fs";
import { buildApp } from "./app.js";
import { startScheduler } from "./chats/scheduler.js";

// The repository's .env (written by pnpm live:setup, or copied from .env.example) is read here. A variable already set in the environment wins.
// Test stacks set DAIRIS_NO_DOTENV=1, so the owner's keys and Live sign-in never reach a test run.
const envFile = new URL("../../../.env", import.meta.url);
if (process.env.DAIRIS_NO_DOTENV !== "1" && existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.API_PORT ?? 4000);
// 127.0.0.1 on a laptop; the container sets API_HOST=0.0.0.0 so the tunnel can reach it.
const host = process.env.API_HOST || "127.0.0.1";
const app = await buildApp({
  logger: { level: process.env.LOG_LEVEL ?? "info" },
  webDistDir: process.env.WEB_DIST_DIR || undefined,
  demoPassword: process.env.DEMO_PASSWORD || undefined,
  demoUser: process.env.DEMO_USER || undefined,
});
// The reminder and waiting scheduler runs here only: tests call tick() themselves with explicit times.
let stopScheduler = () => {};
app.addHook("onClose", async () => stopScheduler());
await app.listen({ port, host });
stopScheduler = startScheduler(app.ctx);
app.log.info(`Airis API on http://${host}:${port} (AI provider: ${process.env.AI_PROVIDER ?? "mock"})`);
