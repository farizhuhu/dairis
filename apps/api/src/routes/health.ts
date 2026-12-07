import type { FastifyInstance } from "fastify";
import { API_VERSION } from "@dairis/contracts";

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async () => ({ ok: true, service: "airis-api", version: API_VERSION }));
  app.get("/v1/meta", async () => ({
    version: API_VERSION,
    dataMode: "simulated",
    liveProductionEnabled: process.env.LIVE_PRODUCTION_ENABLED === "true",
    aiProvider: process.env.AI_PROVIDER ?? "mock",
  }));
}
