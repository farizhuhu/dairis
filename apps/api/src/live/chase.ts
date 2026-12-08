import { and, asc, eq, ne } from "drizzle-orm";
import type { z } from "zod";
import { schema } from "@dairis/db";
import { LiveChaseResponse } from "@dairis/contracts";
import { PlayCustomerOut } from "../ai/types.js";
import { recentTranscript } from "../airis/check.js";
import { patchState, stateOf } from "../airis/state.js";
import { redact, writeAudit } from "../audit/index.js";
import { messagesOf } from "../chats/views.js";
import { isCustomerFacing } from "../chats/waiting.js";
import type { AppContext } from "../context.js";
import { playCustomerInput } from "./arrivals.js";
import { customerTurns, MAX_CUSTOMER_TURNS } from "./turn.js";
import { findScenario, livePersonaOf } from "./world.js";

/**
 * Live chasing (live-ewallet.yaml chase). When the agent leaves a Live customer unanswered, the customer writes again on
 * their own: chase.firstAfterSeconds after their unanswered message, then every chase.everySeconds, at most chase.max times.
 * Any agent (or Airis-to-customer) message ends the wait, so the count starts again from the next unanswered message.
 * A customer still waiting for a free slot chases once, everySeconds after the second Kept Warm message.
 * The API decides and writes the text; the simulator posts it through the WhatsApp webhook like any customer message,
 * so the emotion, abuse checks and audit run as usual.
 */

type ChatRow = typeof schema.chats.$inferSelect;
type Due = { chat: ChatRow; anchor: string; number: number; waitedSeconds: number; queued: boolean };

const QUEUE = "queue";

/** The chase due for this chat at `now`, or null. */
export function chaseDue(ctx: AppContext, chat: ChatRow, now: Date): Due | null {
  const c = ctx.scenarios.live.chase;
  if (chat.world !== "ewallet" || chat.section === "ended") return null;
  const state = stateOf(chat);
  if (state.quiet || customerTurns(ctx, chat.id) >= MAX_CUSTOMER_TURNS) return null;
  const at = (ms: number) => now.getTime() >= ms;

  if (!chat.agentId) {
    const kept = state.keptWarm;
    if (!kept || kept.followUps < 1 || state.liveChase?.anchor === QUEUE) return null;
    const followUpAt = Date.parse(kept.firstAt) + ctx.scenarios.reminders.keepWarm.followUpAfterSeconds * 1000;
    if (!at(followUpAt + c.everySeconds * 1000)) return null;
    return { chat, anchor: QUEUE, number: 1, waitedSeconds: Math.round((now.getTime() - Date.parse(kept.firstAt)) / 1000), queued: true };
  }

  // The agent owes a reply while a held reply has not gone out yet: that counts as answered.
  if (state.hold) return null;
  const facing = messagesOf(ctx.db, chat.id).filter(isCustomerFacing);
  if (facing.at(-1)?.sender !== "customer") return null;
  let i = facing.length - 1;
  while (i > 0 && facing[i - 1].sender === "customer") i--;
  const anchor = facing[i].sentAt;
  const sent = state.liveChase?.anchor === anchor ? state.liveChase.sent : 0;
  if (sent >= c.max) return null;
  if (!at(Date.parse(anchor) + (c.firstAfterSeconds + sent * c.everySeconds) * 1000)) return null;
  return { chat, anchor, number: sent + 1, waitedSeconds: Math.round((now.getTime() - Date.parse(anchor)) / 1000), queued: false };
}

/** The text of one chase: the model plays the persona (told how long the customer has waited); the YAML line when the call fails. */
async function chaseText(ctx: AppContext, d: Due): Promise<{ text: string; source: "model" | "fallback" }> {
  const c = ctx.scenarios.live.chase;
  const fallback = d.queued ? c.queueLine.text : c.mockLines[Math.min(d.number - 1, c.mockLines.length - 1)].text;
  const sc = findScenario(ctx, d.chat);
  const persona = livePersonaOf(ctx, d.chat.scenarioId);
  if (!sc || !persona) return { text: fallback, source: "fallback" };
  const input = playCustomerInput(ctx, persona, sc.customer, customerTurns(ctx, d.chat.id), recentTranscript(ctx, d.chat.id));
  try {
    const run = await ctx.ai.run("play_customer", { ...input, step: d.chat.step, chase: { number: d.number, of: d.queued ? 1 : c.max, waitedSeconds: d.waitedSeconds, queued: d.queued } }, PlayCustomerOut, { chatId: d.chat.id, actor: "simulator" });
    return { text: run.output.text, source: "model" };
  } catch {
    return { text: fallback, source: "fallback" };
  }
}

/**
 * POST /v1/simulator/live/chase: the first Live chat with a chase due. Claims it (so the next poll does not send it again),
 * audits live.customer_chased and returns what the customer says, or null when none is due.
 */
export async function nextChase(ctx: AppContext, now: Date = new Date()): Promise<z.infer<typeof LiveChaseResponse> | null> {
  const chats = ctx.db.select().from(schema.chats).where(and(eq(schema.chats.world, "ewallet"), ne(schema.chats.section, "ended"))).orderBy(asc(schema.chats.createdAt)).all();
  for (const row of chats) {
    if (!chaseDue(ctx, row, now)) continue;
    const out = await ctx.engine.exclusive(row.id, async () => {
      const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, row.id)).get();
      const d = chat && chaseDue(ctx, chat, now);
      if (!d) return null;
      patchState(ctx.db, d.chat.id, { liveChase: { anchor: d.anchor, sent: d.number } });
      const { text, source } = await chaseText(ctx, d);
      const sc = findScenario(ctx, d.chat);
      if (!sc) return null;
      const clean = redact(text).trim().slice(0, 1000) || "Hello?";
      writeAudit(ctx.db, { actor: "simulator", action: "live.customer_chased", target: d.chat.id, payload: { number: d.number, queued: d.queued, waitedSeconds: d.waitedSeconds, source } });
      return LiveChaseResponse.parse({ chatId: d.chat.id, text: clean, from: sc.customer.phoneFull.replace(/\D/g, ""), name: sc.customer.fullName, number: d.number, queued: d.queued });
    });
    if (out) return out;
  }
  return null;
}
