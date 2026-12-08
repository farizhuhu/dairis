import type { FastifyInstance } from "fastify";
import { eq, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import { WebhookResponse, WhatsAppWebhook } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { tryAssign } from "../chats/assign.js";
import { digits, openChatOf, scenarioForCustomer } from "../chats/views.js";
import { worldOfCustomerId } from "../live/world.js";
import { keepWarmOnQueue } from "../chats/keepWarm.js";

export async function webhookRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/v1/channels/whatsapp/webhook", async (req) => {
    const body = parseInput(WhatsAppWebhook, req.body);
    const customers = ctx.db.select().from(schema.customers).all();
    const results: Array<{ messageId: string; chatId: string; duplicate: boolean; assignedTo: string | null }> = [];
    const unknown: string[] = [];

    for (const value of body.entry.flatMap((e) => e.changes.map((c) => c.value))) {
      for (const m of value.messages) {
        const from = digits(m.from || value.contacts[0]?.wa_id || "");
        const customer = customers.find((c) => digits(c.phoneFull) === from);
        if (!customer) {
          unknown.push(`***${from.slice(-4)}`);
          continue;
        }

        const dup = ctx.db.select().from(schema.messages).where(eq(schema.messages.id, m.id)).get();
        if (dup) {
          const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, dup.chatId)).get();
          results.push({ messageId: m.id, chatId: dup.chatId, duplicate: true, assignedTo: chat?.agentId ?? null });
          continue;
        }

        const now = new Date().toISOString();
        let chat = openChatOf(ctx.db, customer.id);
        let created = false;
        if (!chat) {
          const sc = scenarioForCustomer(ctx, customer.id);
          let id = sc?.chatId ?? "";
          const taken = (x: string) => !!ctx.db.select().from(schema.chats).where(eq(schema.chats.id, x)).get();
          if (!id || taken(id)) {
            let n = ctx.db.select({ n: sql<number>`count(*)` }).from(schema.chats).get()!.n + 1001;
            while (taken(`C-${n}`)) n++;
            id = `C-${n}`;
          }
          const emotion = (sc?.steps.find((s) => s.step === 0)?.airis as { emotion?: string } | undefined)?.emotion ?? null;
          ctx.db.insert(schema.chats).values({ id, customerId: customer.id, agentId: null, scenarioId: sc?.id ?? "adhoc", world: worldOfCustomerId(customer.id), section: "warm", step: 0, verified: false, emotion, closeReason: null, caseAction: null, createdAt: now }).run();
          chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, id)).get()!;
          created = true;
        }

        ctx.db.insert(schema.messages).values({ id: m.id, chatId: chat.id, sender: "customer", text: m.text.body, tag: null, checkResult: null, sentAt: now }).run();
        ctx.bus.publish({ type: "message.received", chatId: chat.id, from: "customer", text: m.text.body });

        const assigned = chat.agentId ? null : tryAssign(ctx.db, chat.id);
        if (assigned) ctx.bus.publish(assigned);
        const assignedTo = assigned?.type === "chat.assigned" ? assigned.agentId : chat.agentId;
        // Airis counts the reply, checks it for abuse and moves the scripted step on.
        await ctx.engine.onCustomerMessage(chat.id, m.text.body, m.id);
        // Every slot is busy: Airis tells the customer they are in the queue (once; the scheduler sends the one follow-up).
        if (assignedTo === null) await ctx.engine.exclusive(chat.id, () => keepWarmOnQueue(ctx, chat!.id));

        writeAudit(ctx.db, {
          actor: "channel:whatsapp",
          action: "webhook.message_received",
          target: chat.id,
          payload: { messageId: m.id, customerId: customer.id, phone: customer.phoneMasked, chatCreated: created, assignedTo, queued: assignedTo === null },
        });
        results.push({ messageId: m.id, chatId: chat.id, duplicate: false, assignedTo });
      }
    }

    if (results.length === 0 && unknown.length > 0) {
      writeAudit(ctx.db, { actor: "channel:whatsapp", action: "webhook.unknown_customer", target: null, payload: { senders: unknown } });
      throw new HttpError(404, "No customer matches that WhatsApp number");
    }
    return WebhookResponse.parse({ accepted: results.filter((r) => !r.duplicate).length, results });
  });
}
