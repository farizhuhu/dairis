import type { FastifyInstance } from "fastify";
import { ArticulatorQuality, CoverageMetrics, ImprovementsMetrics, MetricsQuery, RoutingMetrics, SpendMetrics, SpendQuery } from "@dairis/contracts";
import type { AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { articulatorQuality } from "../articulator/quality.js";
import { coverageMetrics, improvementsMetrics, routingMetrics, spendMetrics } from "../quality/metrics.js";

/** GET /v1/metrics/coverage, /spend, /routing, /improvements. Read only; always recomputed from the database and metrics.yaml. */
export async function metricsRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/v1/metrics/coverage", async (req) => CoverageMetrics.parse(coverageMetrics(ctx, parseInput(MetricsQuery, req.query, "query").month)));
  app.get("/v1/metrics/spend", async (req) => SpendMetrics.parse(spendMetrics(ctx, parseInput(SpendQuery, req.query, "query"))));
  app.get("/v1/metrics/routing", async (req) => RoutingMetrics.parse(routingMetrics(ctx, parseInput(MetricsQuery, req.query, "query").month)));
  app.get("/v1/metrics/improvements", async (req) => ImprovementsMetrics.parse(improvementsMetrics(ctx, parseInput(MetricsQuery, req.query, "query").month)));
  /** GET /v1/quality/articulator: today's Articulator AI counts, from audit_events. */
  app.get("/v1/quality/articulator", async () => ArticulatorQuality.parse(articulatorQuality(ctx)));
}
