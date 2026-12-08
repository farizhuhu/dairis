import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { ReplyConsolidationSettings, ReplyConsolidationSettingsUpdate, ChatTimingSettings, ChatTimingSettingsUpdate, DisplaySettings, DisplaySettingsUpdate } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import type { AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { tokenFromCookie } from "../auth/sessions.js";
import { readChatTiming, TIMING_KEYS, TIMING_PREFIX } from "../chats/timing.js";
import { RC_PREFIX, readReplySettings, settingsUpdateKeys } from "../replies/settings.js";
import { HttpError } from "../context.js";
import { nextStepDefault } from "../airis/nextStep.js";

const KEYS = ["blinkEnabled", "apiActivityVisible", "turnArrowsAnimated", "nextStepCheck"] as const;

/** nextStepCheck defaults to true, or false when NEXT_STEP_CHECK=off. */
function defaultsOf(ctx: AppContext): Record<(typeof KEYS)[number], boolean> {
  return { blinkEnabled: true, apiActivityVisible: false, turnArrowsAnimated: true, nextStepCheck: nextStepDefault(ctx.env) };
}

function readSettings(ctx: AppContext) {
  const rows = new Map(ctx.db.select().from(schema.settings).all().map((r) => [r.key, r.value]));
  const defaults = defaultsOf(ctx);
  const read = (k: (typeof KEYS)[number]) => (rows.has(k) ? rows.get(k) === "true" : defaults[k]);
  return DisplaySettings.parse({ blinkEnabled: read("blinkEnabled"), apiActivityVisible: read("apiActivityVisible"), turnArrowsAnimated: read("turnArrowsAnimated"), nextStepCheck: read("nextStepCheck") });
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
    for (const key of KEYS) {
      const to = next[key];
      if (to === undefined) continue;
      ctx.db.insert(schema.settings).values({ key, value: String(to) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: String(to) } }).run();
      if (to !== before[key]) writeAudit(ctx.db, { actor, action: "settings.updated", target: key, payload: { from: before[key], to } });
    }
    return readSettings(ctx);
  });

  /** Chat timing (reminders, auto-close, the agent wait alert). Same access as /v1/settings. Values sit in the settings table under "chatTiming.". */
  app.get("/v1/settings/chat-timing", async () => ChatTimingSettings.parse(readChatTiming(ctx)));

  app.put("/v1/settings/chat-timing", async (req) => {
    const next = parseInput(ChatTimingSettingsUpdate, req.body);
    const before = readChatTiming(ctx);
    const actor = signedInAgent(ctx, req) ?? "admin";
    for (const key of TIMING_KEYS) {
      const to = next[key];
      if (to === undefined) continue;
      const stored = TIMING_PREFIX + key;
      ctx.db.insert(schema.settings).values({ key: stored, value: String(to) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: String(to) } }).run();
      if (to !== before[key]) writeAudit(ctx.db, { actor, action: "settings.updated", target: stored, payload: { from: before[key], to } });
    }
    return ChatTimingSettings.parse(readChatTiming(ctx));
  });

  /** Reply consolidation (docs/reply-consolidation.md section 8). Same access as /v1/settings. Each changed key is audited settings.updated. */
  app.get("/v1/settings/reply-consolidation", async () => ReplyConsolidationSettings.parse(readReplySettings(ctx)));

  app.put("/v1/settings/reply-consolidation", async (req) => {
    const next = parseInput(ReplyConsolidationSettingsUpdate, req.body);
    const before = readReplySettings(ctx);
    const actor = signedInAgent(ctx, req) ?? "admin";
    const merged = { ...before, ...next };
    // Exceptions and queues are merged by kind and queue name, so a request can change one of them.
    if (next.exceptions) {
      const kinds = new Set(next.exceptions.map((e) => e.kind));
      if (kinds.size !== next.exceptions.length) throw new HttpError(400, "Invalid request. body.exceptions: each exception kind may appear once");
      merged.exceptions = before.exceptions.map((e) => next.exceptions!.find((n) => n.kind === e.kind) ?? e);
    }
    if (next.queues) {
      const known = new Set(before.queues.map((q) => q.queue));
      const unknown = next.queues.find((q) => !known.has(q.queue));
      if (unknown) throw new HttpError(400, `Invalid request. body.queues: unknown queue "${unknown.queue}"`);
      merged.queues = before.queues.map((q) => next.queues!.find((n) => n.queue === q.queue) ?? q);
    }
    if (merged.waitingNoteMaxHoldSeconds < merged.holdSeconds) throw new HttpError(400, "Invalid request. body.waitingNoteMaxHoldSeconds: must be at least the hold timer");
    for (const key of settingsUpdateKeys(next)) {
      const to = merged[key];
      if (JSON.stringify(to) === JSON.stringify(before[key])) continue;
      ctx.db.insert(schema.settings).values({ key: RC_PREFIX + key, value: JSON.stringify(to) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify(to) } }).run();
      writeAudit(ctx.db, { actor, action: "settings.updated", target: RC_PREFIX + key, payload: { from: before[key], to } });
    }
    return ReplyConsolidationSettings.parse(readReplySettings(ctx));
  });
}
