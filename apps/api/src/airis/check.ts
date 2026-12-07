import { asc, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { schema } from "@dairis/db";
import type { MessageCheck } from "@dairis/contracts";
import { MessageCheckOut } from "../ai/types.js";
import { redact } from "../audit/index.js";
import type { AppContext } from "../context.js";
import { parseHandover } from "./scripts.js";
import { scenarioOf } from "./panel.js";

/** The last few messages of a chat, oldest first, with personal values redacted. Shared by the message check and the customer persona. */
export function recentTranscript(ctx: AppContext, chatId: string, limit = 8): Array<{ sender: "customer" | "agent" | "airis"; text: string }> {
  const rows = ctx.db.select().from(schema.messages).where(eq(schema.messages.chatId, chatId)).orderBy(asc(schema.messages.sentAt), sql`rowid`).all();
  return rows.slice(-limit).map((m) => ({ sender: m.sender as "customer" | "agent" | "airis", text: redact(m.text) }));
}

/**
 * Airis' check of an agent draft before it reaches the customer, through the AI provider (one metered call).
 * Blocked means an unconfirmed promise or unprofessional language; the rewrite comes from the scenario script on the Mock provider
 * for the scripted draft, and from the model for anything typed freely.
 * A real provider also gets the handover summary and recent transcript, so the check and the rewrite fit the conversation.
 */
export async function checkMessage(ctx: AppContext, chat: { id: string; scenarioId: string; step: number }, text: string): Promise<z.infer<typeof MessageCheck> & { confidence: number }> {
  const sc = scenarioOf(ctx, chat);
  const base = { scenarioId: sc?.id ?? null, step: chat.step, text };
  // The Mock provider's input (and so its token count and cost) stays exactly as it was.
  const input = ctx.ai.provider === "mock" ? base : { ...base, intent: sc ? parseHandover(sc.handoverSummary).intent : null, customerName: sc?.customer.maskedName ?? null, transcript: recentTranscript(ctx, chat.id) };
  const run = await ctx.ai.run("message_check", input, MessageCheckOut, { chatId: chat.id });
  return { ...run.output, confidence: run.confidence };
}
