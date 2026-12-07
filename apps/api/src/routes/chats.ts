import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { schema } from "@dairis/db";
import { AirisPanel, CheckDraft, CheckDraftResponse, ChatAction, ChatActionResponse, ChatDetail, ChatList, CloseChat, CloseChatResponse, Intervention, Journey, OpenCase, OpenCaseResponse, RevealField as RevealFieldBody, RevealResponse, SendMessage, SendMessageResponse } from "@dairis/contracts";
import { caseCheckFromScenario } from "../airis/caseCheck.js";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { getChatDetail, listChats, scenarioForCustomer } from "../chats/views.js";

export async function chatRoutes(app: FastifyInstance, ctx: AppContext) {
  const mustChat = (id: string) => {
    const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, id)).get();
    if (!chat) throw new HttpError(404, `Chat ${id} not found`);
    return chat;
  };

  app.get("/v1/chats", async (req) => {
    const { agent } = parseInput(z.object({ agent: z.string().min(1).optional() }), req.query, "query");
    return ChatList.parse({ chats: listChats(ctx.db, agent) });
  });

  app.get<{ Params: { id: string } }>("/v1/chats/:id", async (req) => {
    const chat = getChatDetail(ctx.db, req.params.id, ctx.scenarios);
    if (!chat) throw new HttpError(404, `Chat ${req.params.id} not found`);
    return ChatDetail.parse(chat);
  });

  app.post<{ Params: { id: string } }>("/v1/chats/:id/messages", async (req) => {
    const body = parseInput(SendMessage, req.body);
    const chat = mustChat(req.params.id);
    if (!chat.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
    if (chat.section === "ended") throw new HttpError(409, "This chat has ended");
    return SendMessageResponse.parse(await ctx.engine.send(chat.id, body, chat.agentId));
  });

  app.post<{ Params: { id: string } }>("/v1/chats/:id/messages/check", async (req) => {
    const body = parseInput(CheckDraft, req.body);
    const chat = mustChat(req.params.id);
    if (!chat.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
    if (chat.section === "ended") throw new HttpError(409, "This chat has ended");
    return CheckDraftResponse.parse(await ctx.engine.checkDraft(chat.id, body.text, chat.agentId));
  });

  app.post<{ Params: { id: string } }>("/v1/chats/:id/actions", async (req) => {
    const body = parseInput(ChatAction, req.body);
    const chat = mustChat(req.params.id);
    const panel = await ctx.engine.action(chat.id, body.type, chat.agentId ?? "unassigned", body.auto ?? false);
    return ChatActionResponse.parse({ chatId: chat.id, panel });
  });

  app.post<{ Params: { id: string } }>("/v1/chats/:id/reveal", async (req) => {
    const { field } = parseInput(RevealFieldBody, req.body);
    const chat = mustChat(req.params.id);
    return RevealResponse.parse(await ctx.engine.reveal(chat.id, field, chat.agentId ?? "unassigned"));
  });

  app.post<{ Params: { id: string } }>("/v1/chats/:id/interventions", async (req) => {
    const body = parseInput(Intervention, req.body);
    const chat = mustChat(req.params.id);
    const panel = await ctx.engine.intervene(chat.id, body.number, chat.agentId ?? "unassigned");
    return ChatActionResponse.parse({ chatId: chat.id, panel });
  });

  app.post<{ Params: { id: string } }>("/v1/chats/:id/case", async (req) => {
    const body = parseInput(OpenCase, req.body);
    const chat = mustChat(req.params.id);
    if (!chat.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
    if (chat.section === "ended") throw new HttpError(409, "This chat has ended");
    return OpenCaseResponse.parse(await ctx.engine.openCase(chat.id, body.action, chat.agentId));
  });

  app.post<{ Params: { id: string } }>("/v1/chats/:id/close", async (req) => {
    const body = parseInput(CloseChat, req.body);
    const chat = mustChat(req.params.id);
    return CloseChatResponse.parse(await ctx.engine.close(chat.id, body.reason, chat.agentId ?? "unassigned"));
  });

  app.get<{ Params: { id: string } }>("/v1/chats/:id/airis", async (req) => AirisPanel.parse(ctx.engine.panel(mustChat(req.params.id).id)));

  app.get<{ Params: { id: string } }>("/v1/customers/:id/journey", async (req) => {
    const customer = ctx.db.select().from(schema.customers).where(eq(schema.customers.id, req.params.id)).get();
    if (!customer) throw new HttpError(404, `Customer ${req.params.id} not found`);
    const sc = scenarioForCustomer(ctx, customer.id);
    const contacts = ctx.db.select().from(schema.contacts).where(eq(schema.contacts.customerId, customer.id)).all().sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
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
