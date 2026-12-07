import type { FastifyInstance } from "fastify";
import { CoverageMetrics, ImprovementsMetrics, MetricsQuery, RoutingMetrics, SpendMetrics, SpendQuery } from "@dairis/contracts";
import type { AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { coverageMetrics, improvementsMetrics, routingMetrics, spendMetrics } from "../quality/metrics.js";

/** GET /v1/metrics/coverage, /spend, /routing, /improvements. Read only; always recomputed from the database and metrics.yaml. */
export async function metricsRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/v1/metrics/coverage", async (req) => CoverageMetrics.parse(coverageMetrics(ctx, parseInput(MetricsQuery, req.query, "query").month)));
  app.get("/v1/metrics/spend", async (req) => SpendMetrics.parse(spendMetrics(ctx, parseInput(SpendQuery, req.query, "query"))));
  app.get("/v1/metrics/routing", async (req) => RoutingMetrics.parse(routingMetrics(ctx, parseInput(MetricsQuery, req.query, "query").month)));
  app.get("/v1/metrics/improvements", async (req) => ImprovementsMetrics.parse(improvementsMetrics(ctx, parseInput(MetricsQuery, req.query, "query").month)));
}
