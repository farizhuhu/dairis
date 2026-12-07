import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { DisplaySettings, DisplaySettingsUpdate } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import type { AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { tokenFromCookie } from "../auth/sessions.js";

const KEYS = { blinkEnabled: true, apiActivityVisible: false } as const;

function readSettings(ctx: AppContext) {
  const rows = new Map(ctx.db.select().from(schema.settings).all().map((r) => [r.key, r.value]));
  const read = (k: keyof typeof KEYS) => (rows.has(k) ? rows.get(k) === "true" : KEYS[k]);
  return DisplaySettings.parse({ blinkEnabled: read("blinkEnabled"), apiActivityVisible: read("apiActivityVisible") });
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
    const next = parseInput(DisplaySettingsUpdate, req.body);
    const before = readSettings(ctx);
    const actor = signedInAgent(ctx, req) ?? "admin";
    for (const key of Object.keys(KEYS) as Array<keyof typeof KEYS>) {
      const to = next[key];
      if (to === undefined) continue;
      ctx.db.insert(schema.settings).values({ key, value: String(to) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: String(to) } }).run();
      if (to !== before[key]) writeAudit(ctx.db, { actor, action: "settings.updated", target: key, payload: { from: before[key], to } });
    }
    return readSettings(ctx);
  });
}
