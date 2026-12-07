import Fastify from "fastify";
import cors from "@fastify/cors";
import { healthRoutes } from "./routes/health.js";
import { eventRoutes } from "./routes/events.js";

const port = Number(process.env.API_PORT ?? 4000);
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

await app.register(cors, { origin: [`http://localhost:${process.env.WEB_PORT ?? 5173}`] });
await app.register(healthRoutes);
await app.register(eventRoutes);

await app.listen({ port, host: "127.0.0.1" });
app.log.info(`Airis API on http://localhost:${port} (AI provider: ${process.env.AI_PROVIDER ?? "mock"})`);
