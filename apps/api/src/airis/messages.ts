import { randomUUID } from "node:crypto";
import { schema } from "@dairis/db";
import type { AppContext } from "../context.js";

/** Inserts one message row and publishes message.received. Airis messages and agent messages both go through here. */
export function postMessage(ctx: AppContext, chatId: string, sender: "agent" | "airis", text: string, tag: string | null, checkResult: "passed" | "blocked" | null = null) {
  const msg = { id: `msg-${randomUUID()}`, chatId, sender, text, tag, checkResult, sentAt: new Date().toISOString() };
  ctx.db.insert(schema.messages).values(msg).run();
  ctx.bus.publish({ type: "message.received", chatId, from: sender, text });
  return msg;
}
