import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { DemoSignIn, Session } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { SESSION_COOKIE } from "../auth/sessions.js";

const DEMO_AGENT = "chiew";

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/v1/auth/demo", async (req, reply) => {
    const body = parseInput(DemoSignIn, req.body);
    if (body.mode === "production" && ctx.env.LIVE_PRODUCTION_ENABLED !== "true") {
      writeAudit(ctx.db, { actor: "anonymous", action: "auth.demo_denied", target: DEMO_AGENT, payload: { mode: body.mode } });
      throw new HttpError(403, "Live Production is not enabled. Use Simulator mode.");
    }
    const agent = ctx.db.select().from(schema.agents).where(eq(schema.agents.id, DEMO_AGENT)).get();
    if (!agent) throw new HttpError(404, "Demo agent not found");
    const s = ctx.sessions.create(agent.id, body.mode);
    writeAudit(ctx.db, { actor: agent.id, action: "auth.demo_signed_in", target: agent.id, payload: { mode: body.mode } });
    reply.header("set-cookie", `${SESSION_COOKIE}=${s.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${8 * 3600}`);
    return Session.parse({ token: s.token, agentId: agent.id, agentName: agent.name, mode: s.mode, expiresAt: new Date(s.expiresAt).toISOString() });
  });
}
