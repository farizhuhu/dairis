import type { FastifyInstance } from "fastify";
import { API_VERSION, Health, Meta } from "@dairis/contracts";
import type { AppContext } from "../context.js";

export async function healthRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/health", async () => Health.parse({ ok: true, service: "airis-api", version: API_VERSION }));
  app.get("/v1/meta", async () =>
    Meta.parse({ version: API_VERSION, dataMode: "simulated", liveProductionEnabled: ctx.env.LIVE_PRODUCTION_ENABLED === "true", aiProvider: ctx.env.AI_PROVIDER ?? "mock" }),
  );
}
