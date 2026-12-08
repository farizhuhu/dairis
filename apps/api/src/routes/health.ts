import type { FastifyInstance } from "fastify";
import { API_VERSION, Health, Meta } from "@dairis/contracts";
import type { AppContext } from "../context.js";
import { freeTextOn } from "../ai/service.js";

export async function healthRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/health", async () => Health.parse({ ok: true, service: "airis-api", version: API_VERSION }));
  app.get("/v1/meta", async () => {
    const ai = ctx.ai.info;
    return Meta.parse({
      version: API_VERSION,
      dataMode: "simulated",
      liveProductionEnabled: ctx.env.LIVE_PRODUCTION_ENABLED === "true",
      // The provider in use (mock when a real one fell back); aiProviderRequested says what was asked for.
      aiProvider: ai.active,
      aiProviderRequested: ai.requested,
      aiProviderReady: ai.ready,
      ...(ai.note ? { aiProviderNote: ai.note } : {}),
      freeTextMode: freeTextOn(ctx.env),
      liveAi: ctx.ai.liveInfo,
    });
  });
}
