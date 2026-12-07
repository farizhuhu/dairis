import { and, asc, desc, eq, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import { ChatDetail, ChatSummary } from "@dairis/contracts";
import type { z } from "zod";
import type { AppContext, Db } from "../context.js";

type Summary = z.infer<typeof ChatSummary>;
type Detail = z.infer<typeof ChatDetail>;

export const digits = (s: string) => s.replace(/\D/g, "");

/** Scenario customers are seeded as cus-<first word of scenario id>. */
export const scenarioForCustomer = (ctx: AppContext, customerId: string) => ctx.scenarios.chats.find((s) => `cus-${s.id.split("-")[0]}` === customerId);

function messagesOf(db: Db, chatId: string) {
  return db.select().from(schema.messages).where(eq(schema.messages.chatId, chatId)).orderBy(asc(schema.messages.sentAt), sql`rowid`).all();
}

function toSummary(db: Db, chat: typeof schema.chats.$inferSelect, customerName: string): Summary {
  const msgs = messagesOf(db, chat.id);
  const last = msgs.at(-1);
  let unread = 0;
  for (let i = msgs.length - 1; i >= 0 && msgs[i].sender === "customer"; i--) unread++;
  return ChatSummary.parse({
    id: chat.id,
    customerId: chat.customerId,
    customerName,
    channel: "whatsapp",
    agentId: chat.agentId,
    section: chat.section,
    emotion: chat.emotion ?? null,
    queued: chat.agentId === null && chat.section !== "ended",
    unread,
    lastMessage: last ? { sender: last.sender, text: last.text, sentAt: last.sentAt } : null,
    createdAt: chat.createdAt,
  });
}

export function listChats(db: Db, agent?: string): Summary[] {
  const rows = db
    .select({ chat: schema.chats, name: schema.customers.nameMasked })
    .from(schema.chats)
    .innerJoin(schema.customers, eq(schema.customers.id, schema.chats.customerId))
    .where(agent ? eq(schema.chats.agentId, agent) : undefined)
    .orderBy(desc(schema.chats.createdAt), sql`${schema.chats}.rowid desc`)
    .all();
  return rows.map((r) => toSummary(db, r.chat, r.name));
}

export function getChatDetail(db: Db, id: string): Detail | null {
  const row = db
    .select({ chat: schema.chats, c: schema.customers })
    .from(schema.chats)
    .innerJoin(schema.customers, eq(schema.customers.id, schema.chats.customerId))
    .where(eq(schema.chats.id, id))
    .get();
  if (!row) return null;
  return ChatDetail.parse({
    ...toSummary(db, row.chat, row.c.nameMasked),
    verified: row.chat.verified,
    customer: { id: row.c.id, nameMasked: row.c.nameMasked, nricMasked: row.c.nricMasked, phoneMasked: row.c.phoneMasked, account: row.c.account },
    messages: messagesOf(db, id).map((m) => ({ id: m.id, sender: m.sender, text: m.text, tag: m.tag ?? null, sentAt: m.sentAt })),
  });
}

export const openChatOf = (db: Db, customerId: string) =>
  db
    .select()
    .from(schema.chats)
    .where(and(eq(schema.chats.customerId, customerId), sql`${schema.chats.section} != 'ended'`))
    .orderBy(desc(schema.chats.createdAt))
    .get();
