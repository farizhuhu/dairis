import type { FastifyInstance } from "fastify";
import { DemoSignIn, DemoUsers, Session } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { SESSION_COOKIE } from "../auth/sessions.js";
import { allPeople, personById } from "../gold/people.js";

const DEFAULT_AGENT = "chiew";

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  /** Signs in as a seeded demo person (default chiew). Live Production stays closed: 403 before anything else. */
  app.post("/v1/auth/demo", async (req, reply) => {
    const body = parseInput(DemoSignIn, req.body);
    const agentId = body.agentId ?? DEFAULT_AGENT;
    if (body.mode === "production" && ctx.env.LIVE_PRODUCTION_ENABLED !== "true") {
      writeAudit(ctx.db, { actor: "anonymous", action: "auth.demo_denied", target: agentId, payload: { mode: body.mode } });
      throw new HttpError(403, "Live Production is not enabled. Use Simulator mode.");
    }
    const person = personById(ctx, agentId);
    if (!person) throw new HttpError(404, body.agentId ? `Demo user ${agentId} not found` : "Demo agent not found");
    const s = ctx.sessions.create(person.id, body.mode);
    writeAudit(ctx.db, { actor: person.id, action: "auth.demo_signed_in", target: person.id, payload: { mode: body.mode, agentId: person.id } });
    reply.header("set-cookie", `${SESSION_COOKIE}=${s.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${8 * 3600}`);
    return Session.parse({ token: s.token, agentId: person.id, agentName: person.name, mode: s.mode, expiresAt: new Date(s.expiresAt).toISOString(), role: person.role, team: person.team, permissions: person.permissions });
  });

  /** The people the header's Switch Demo User offers. */
  app.get("/v1/auth/demo-users", async () => DemoUsers.parse({ users: allPeople(ctx).map((p) => ({ id: p.id, name: p.name, role: p.role, team: p.team, permissions: p.permissions })) }));
}
