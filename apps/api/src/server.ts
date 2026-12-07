import { buildApp } from "./app.js";

const port = Number(process.env.API_PORT ?? 4000);
const app = await buildApp({ logger: { level: process.env.LOG_LEVEL ?? "info" } });
await app.listen({ port, host: "127.0.0.1" });
app.log.info(`Airis API on http://localhost:${port} (AI provider: ${process.env.AI_PROVIDER ?? "mock"})`);
