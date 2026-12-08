import { schema } from "@dairis/db";
import { CHAT_TIMING_DEFAULTS, ChatTimingSettings } from "@dairis/contracts";
import type { AppContext } from "../context.js";

/** Chat timing settings live in the settings key/value table under this prefix ("chatTiming.reminderCount"). */
export const TIMING_PREFIX = "chatTiming.";
export const TIMING_KEYS = Object.keys(CHAT_TIMING_DEFAULTS) as Array<keyof ChatTimingSettings>;

/** One setting minute lasts this long, in ms, for a chat set to Customer Goes Quiet while demoSpeed is on (10 s instead of 60 s). */
export const DEMO_MINUTE_MS = 10_000;

const isOff = (v: string | undefined) => String(v ?? "").trim().toLowerCase() === "off";

/** The defaults. CHAT_REMINDERS=off makes remindersEnabled default to false, SEND_PAUSE=off makes sendPauseSec default to 0; everything else is CHAT_TIMING_DEFAULTS. */
export function timingDefaults(env: AppContext["env"]): ChatTimingSettings {
  return { ...CHAT_TIMING_DEFAULTS, remindersEnabled: !isOff(env.CHAT_REMINDERS), sendPauseSec: isOff(env.SEND_PAUSE) ? 0 : CHAT_TIMING_DEFAULTS.sendPauseSec };
}

const parseStored = (key: keyof ChatTimingSettings, raw: string): unknown => {
  if (typeof CHAT_TIMING_DEFAULTS[key] === "boolean") return raw === "true" ? true : raw === "false" ? false : undefined;
  const n = Number(raw);
  return raw.trim() !== "" && Number.isFinite(n) ? n : undefined;
};

/** Stored values over the defaults. A stored value that no longer validates falls back to its default. */
export function readChatTiming(ctx: Pick<AppContext, "db" | "env">): ChatTimingSettings {
  const defaults = timingDefaults(ctx.env);
  const rows = new Map(ctx.db.select().from(schema.settings).all().map((r) => [r.key, r.value]));
  const out: Record<string, unknown> = { ...defaults };
  for (const key of TIMING_KEYS) {
    const raw = rows.get(TIMING_PREFIX + key);
    if (raw === undefined) continue;
    const v = parseStored(key, raw);
    if (v !== undefined && ChatTimingSettings.shape[key].safeParse(v).success) out[key] = v;
  }
  return ChatTimingSettings.parse(out);
}

/** The length of one setting minute for a chat, in ms. */
export const minuteMs = (timing: ChatTimingSettings, quiet: boolean) => (timing.demoSpeed && quiet ? DEMO_MINUTE_MS : 60_000);
