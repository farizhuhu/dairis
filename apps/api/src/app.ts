import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { ZodError } from "zod";
import { loadScenarios } from "@dairis/scenarios";
import { openDb } from "@dairis/db";
import { HttpError, type AppContext, type AppEnv, type Db, type Sqlite } from "./context.js";
import { EventBus } from "./events/bus.js";
import { Sessions } from "./auth/sessions.js";
import { healthRoutes } from "./routes/health.js";
import { eventRoutes } from "./routes/events.js";
import { authRoutes } from "./routes/auth.js";
import { agentRoutes } from "./routes/agents.js";
import { webhookRoutes } from "./routes/webhook.js";
import { chatRoutes } from "./routes/chats.js";
import { settingsRoutes } from "./routes/settings.js";
import { surveyRoutes } from "./routes/surveys.js";
import { evaluationRoutes } from "./routes/evaluations.js";
import { reviewRoutes } from "./routes/reviews.js";
import { metricsRoutes } from "./routes/metrics.js";
import { AiService, createModels, thresholdFrom } from "./ai/service.js";
import { Engine } from "./airis/engine.js";

export type App = FastifyInstance & { ctx: AppContext };

export interface BuildOptions {
  db?: Db;
  sqlite?: Sqlite;
  env?: AppEnv;
  logger?: boolean | { level: string };
}

/** Builds the Airis API without listening, so tests can use app.inject. */
export async function buildApp(opts: BuildOptions = {}): Promise<App> {
  const opened = opts.db ? undefined : openDb();
  const ctx: AppContext = {
    db: opts.db ?? opened!.db,
    sqlite: opts.sqlite ?? opened?.sqlite,
    bus: new EventBus(),
    env: opts.env ?? {
      LIVE_PRODUCTION_ENABLED: process.env.LIVE_PRODUCTION_ENABLED,
      AI_PROVIDER: process.env.AI_PROVIDER,
      WEB_PORT: process.env.WEB_PORT,
      AI_CONFIDENCE_THRESHOLD: process.env.AI_CONFIDENCE_THRESHOLD,
      AIRIS_AUTO_DELAY_MS: process.env.AIRIS_AUTO_DELAY_MS,
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      MAILPIT_API: process.env.MAILPIT_API,
      SURVEY_FROM: process.env.SURVEY_FROM,
    },
    sessions: new Sessions(),
    scenarios: loadScenarios(),
  } as AppContext;
  // Fails fast on a provider that is not configured (openai, anthropic) instead of calling out.
  ctx.ai = new AiService(ctx.db, createModels(ctx.env, ctx.scenarios.chats, ctx.scenarios.surveys), thresholdFrom(ctx.env));
  ctx.engine = new Engine(ctx);

  const app = Fastify({ logger: opts.logger ?? false, forceCloseConnections: true });
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.message });
    if (err instanceof ZodError) return reply.status(500).send({ error: "Response did not match its contract" });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    return reply.status(status).send({ error: status < 500 ? (err as Error).message : "Something went wrong" });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: "Not found" }));

  await app.register(cors, { origin: [`http://localhost:${ctx.env.WEB_PORT ?? 5173}`], methods: ["GET", "HEAD", "POST", "PUT", "OPTIONS"] });
  await app.register(healthRoutes, ctx);
  await app.register(authRoutes, ctx);
  await app.register(agentRoutes, ctx);
  await app.register(webhookRoutes, ctx);
  await app.register(chatRoutes, ctx);
  await app.register(settingsRoutes, ctx);
  await app.register(surveyRoutes, ctx);
  await app.register(evaluationRoutes, ctx);
  await app.register(reviewRoutes, ctx);
  await app.register(metricsRoutes, ctx);
  await app.register(eventRoutes, ctx);

  app.addHook("onClose", async () => {
    ctx.engine.stop();
    if (!opts.db) ctx.sqlite?.close();
  });
  return Object.assign(app, { ctx }) as unknown as App;
}
