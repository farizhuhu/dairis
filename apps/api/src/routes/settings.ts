import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { DisplaySettings } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import type { AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { tokenFromCookie } from "../auth/sessions.js";

const KEY = "blinkEnabled";

function readSettings(ctx: AppContext) {
  const row = ctx.db.select().from(schema.settings).where(eq(schema.settings.key, KEY)).get();
  return DisplaySettings.parse({ blinkEnabled: row ? row.value === "true" : true });
}

/** The signed-in agent if the request carries a session (Bearer token, cookie or ?token=), else null. */
function signedInAgent(ctx: AppContext, req: FastifyRequest): string | null {
  const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const token = bearer ?? (req.query as { token?: string } | undefined)?.token ?? tokenFromCookie(req.headers.cookie);
  return ctx.sessions.get(token)?.agentId ?? null;
}

export async function settingsRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/v1/settings", async () => readSettings(ctx));

  app.put("/v1/settings", async (req) => {
    const next = parseInput(DisplaySettings, req.body);
    const before = readSettings(ctx);
    ctx.db.insert(schema.settings).values({ key: KEY, value: String(next.blinkEnabled) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: String(next.blinkEnabled) } }).run();
    writeAudit(ctx.db, { actor: signedInAgent(ctx, req) ?? "admin", action: "settings.updated", target: KEY, payload: { from: before.blinkEnabled, to: next.blinkEnabled } });
    return readSettings(ctx);
  });
}
