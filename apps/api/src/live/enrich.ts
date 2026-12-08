import { and, asc, desc, eq, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import { matchArticles, type KbArticle } from "@dairis/scenarios";
import { redact } from "../audit/index.js";
import type { AppContext } from "../context.js";
import type { LiveEnrich } from "../ai/service.js";
import { livePersonaOf } from "./world.js";

const TOKEN = /^\[answer:/i;

/** The last customer messages of a chat, oldest first (identity answers left out, personal values redacted). */
export function lastCustomerTexts(ctx: AppContext, chatId: string, n = 3): string[] {
  const rows = ctx.db
    .select({ t: schema.messages.text })
    .from(schema.messages)
    .where(and(eq(schema.messages.chatId, chatId), eq(schema.messages.sender, "customer")))
    .orderBy(desc(schema.messages.sentAt), desc(sql`rowid`))
    .limit(n + 3)
    .all();
  return rows.map((r) => r.t).filter((t) => !TOKEN.test(t.trim())).slice(0, n).reverse().map((t) => redact(t) as string);
}

/**
 * The knowledge articles that fit an e-wallet chat, best first. The persona's own articles come first; after that rules pick by keyword overlap
 * with the latest customer messages. There is no model call.
 */
export function articlesForChat(ctx: AppContext, chat: { id: string; scenarioId: string }, n = 2): KbArticle[] {
  const persona = livePersonaOf(ctx, chat.scenarioId);
  return matchArticles(ctx.scenarios.kb, lastCustomerTexts(ctx, chat.id), persona?.kbArticles ?? [], n);
}

/** What the AI service adds to an input for an e-wallet chat: the world, and per task the policy articles or the customer's latest words. */
export function makeEnrich(ctx: AppContext): LiveEnrich {
  return (task, input, chatId) => {
    const base = { ...(input as object), world: "ewallet" as const };
    const chat = ctx.db.select({ id: schema.chats.id, scenarioId: schema.chats.scenarioId }).from(schema.chats).where(eq(schema.chats.id, chatId)).get();
    if (!chat) return base;
    if (task === "message_check" || task === "suggest_reply") return { ...base, articles: articlesForChat(ctx, chat, 2).map((a) => ({ id: a.id, title: a.title, body: a.body, agentAnswer: a.agentAnswer })) };
    if (task === "emotion") return { ...base, lastCustomer: lastCustomerTexts(ctx, chat.id, 1)[0] ?? "" };
    return base;
  };
}

/** For the transcript in tests and the Agent Brief. */
export const customerMessageTexts = (ctx: AppContext, chatId: string) =>
  ctx.db.select({ t: schema.messages.text }).from(schema.messages).where(and(eq(schema.messages.chatId, chatId), eq(schema.messages.sender, "customer"))).orderBy(asc(schema.messages.sentAt), asc(sql`rowid`)).all().map((r) => r.t);
