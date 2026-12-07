import { buildApp } from "./app.js";
import { startScheduler } from "./chats/scheduler.js";

const port = Number(process.env.API_PORT ?? 4000);
const app = await buildApp({ logger: { level: process.env.LOG_LEVEL ?? "info" } });
await app.listen({ port, host: "127.0.0.1" });
// The reminder and waiting scheduler runs here only: tests call tick() themselves with explicit times.
const stopScheduler = startScheduler(app.ctx);
app.addHook("onClose", async () => stopScheduler());
app.log.info(`Airis API on http://localhost:${port} (AI provider: ${process.env.AI_PROVIDER ?? "mock"})`);
