import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import type { AppContext } from "../context.js";
import { recordServiceMessage } from "../replies/history.js";

/**
 * Inserts one message row and publishes message.received. Airis messages and agent messages both go through here.
 * It also writes the outbound service-message row (docs/reply-consolidation.md section 6). `at` defaults to now; tests pass an explicit time.
 */
export function postMessage(ctx: AppContext, chatId: string, sender: "agent" | "airis", text: string, tag: string | null, checkResult: "passed" | "blocked" | null = null, at: string = new Date().toISOString(), inquiry: number | null = null) {
  const msg = { id: `msg-${randomUUID()}`, chatId, sender, text, tag, checkResult, sentAt: at, inquiry };
  ctx.db.insert(schema.messages).values(msg).run();
  const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, chatId)).get();
  if (chat) recordServiceMessage(ctx, chat, sender, text, at);
  ctx.bus.publish({ type: "message.received", chatId, from: sender, text });
  return msg;
}
