import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import type { Event } from "@dairis/contracts";
import { HttpError, type AppContext } from "../context.js";
import { tokenFromCookie } from "../auth/sessions.js";

/** Which agent (if any) an event concerns. Undefined means the event is global. */
function agentOf(ctx: AppContext, e: Event): string | null | undefined {
  if ("agentId" in e) return e.agentId;
  if ("chatId" in e) return ctx.db.select({ a: schema.chats.agentId }).from(schema.chats).where(eq(schema.chats.id, e.chatId)).get()?.a ?? null;
  return undefined;
}

/**
 * GET /v1/events — SSE stream of every contract event.
 * Auth: browsers' EventSource cannot send headers, so the session token from POST /v1/auth/demo
 * is accepted as ?token= or as the airis_session cookie it also sets. No valid token → 401.
 * Optional ?agent=<id> keeps only that agent's events, plus global events and events for unassigned chats.
 */
export async function eventRoutes(app: FastifyInstance, ctx: AppContext) {
  const open = new Set<{ end: () => void }>();
  app.addHook("onClose", async () => {
    for (const c of [...open]) c.end();
  });

  app.get<{ Querystring: { token?: string; agent?: string } }>("/v1/events", (req, reply) => {
    const token = req.query.token ?? tokenFromCookie(req.headers.cookie);
    if (!ctx.sessions.get(token)) throw new HttpError(401, "Sign in first (POST /v1/auth/demo) and pass ?token=");
    const agent = req.query.agent;

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "access-control-allow-origin": `http://localhost:${ctx.env.WEB_PORT ?? 5173}`,
    });
    const send = (type: string, data: unknown) => {
      if (!raw.writableEnded) raw.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    send("hello", { at: new Date().toISOString() });

    const unsubscribe = ctx.bus.subscribe((e) => {
      if (agent) {
        const a = agentOf(ctx, e);
        if (a !== undefined && a !== null && a !== agent) return;
      }
      send(e.type, e);
    });
    const timer = setInterval(() => send("heartbeat", { at: new Date().toISOString() }), ctx.env.HEARTBEAT_MS ?? 15000);
    timer.unref();

    const handle = { end: () => raw.end() };
    open.add(handle);
    const cleanup = () => {
      clearInterval(timer);
      unsubscribe();
      open.delete(handle);
    };
    req.raw.on("close", cleanup);
    raw.on("close", cleanup);
  });
}
