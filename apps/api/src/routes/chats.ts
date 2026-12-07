import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { schema } from "@dairis/db";
import { ChatDetail, ChatList, Journey, SendMessage, SendMessageResponse } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import { checkMessage } from "../airis/check.js";
import { caseCheckFromScenario } from "../airis/caseCheck.js";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { getChatDetail, listChats, scenarioForCustomer } from "../chats/views.js";

export async function chatRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/v1/chats", async (req) => {
    const { agent } = parseInput(z.object({ agent: z.string().min(1).optional() }), req.query, "query");
    return ChatList.parse({ chats: listChats(ctx.db, agent) });
  });

  app.get<{ Params: { id: string } }>("/v1/chats/:id", async (req) => {
    const chat = getChatDetail(ctx.db, req.params.id);
    if (!chat) throw new HttpError(404, `Chat ${req.params.id} not found`);
    return ChatDetail.parse(chat);
  });

  app.post<{ Params: { id: string } }>("/v1/chats/:id/messages", async (req) => {
    const body = parseInput(SendMessage, req.body);
    const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, req.params.id)).get();
    if (!chat) throw new HttpError(404, `Chat ${req.params.id} not found`);
    if (!chat.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
    if (chat.section === "ended") throw new HttpError(409, "This chat has ended");

    const check = await checkMessage(chat, body.text);
    let message: { id: string; sender: "agent"; text: string; tag: null; sentAt: string } | null = null;
    if (check.result === "passed") {
      message = { id: `msg-${randomUUID()}`, sender: "agent", text: body.text, tag: null, sentAt: new Date().toISOString() };
      ctx.db.insert(schema.messages).values({ id: message.id, chatId: chat.id, sender: "agent", text: body.text, tag: null, checkResult: check.result, sentAt: message.sentAt }).run();
    }
    ctx.bus.publish({ type: "airis.check", chatId: chat.id, check });
    if (message) ctx.bus.publish({ type: "message.received", chatId: chat.id, from: "agent", text: body.text });

    writeAudit(ctx.db, { actor: chat.agentId, action: "chat.message_sent", target: chat.id, payload: { messageId: message?.id ?? null, check: check.result, length: body.text.length, useRewrite: body.useRewrite ?? false } });
    return SendMessageResponse.parse({ message, check });
  });

  app.get<{ Params: { id: string } }>("/v1/customers/:id/journey", async (req) => {
    const customer = ctx.db.select().from(schema.customers).where(eq(schema.customers.id, req.params.id)).get();
    if (!customer) throw new HttpError(404, `Customer ${req.params.id} not found`);
    const sc = scenarioForCustomer(ctx, customer.id);
    const contacts = ctx.db.select().from(schema.contacts).where(eq(schema.contacts.customerId, customer.id)).all().sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id));
    const chats = ctx.db.select().from(schema.chats).where(eq(schema.chats.customerId, customer.id)).all().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const chat = chats.find((c) => c.section !== "ended") ?? chats[0];
    const todaySummary = sc?.journey.contacts.find((c) => c.date === "Today")?.summary ?? null;
    return Journey.parse({
      customerId: customer.id,
      headline: sc?.journey.headline ?? null,
      contacts: contacts.map((c) => ({ id: c.id, date: c.startedAt, channel: c.channel, summary: c.summary, ticketId: c.ticketId ?? null })),
      today: chat ? { chatId: chat.id, channel: "whatsapp", startedAt: chat.createdAt, summary: todaySummary } : null,
      caseCheck: sc ? caseCheckFromScenario(sc) : null,
    });
  });
}
