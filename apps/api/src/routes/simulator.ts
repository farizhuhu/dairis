import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { CustomerTurnRequest, CustomerTurnResponse } from "@dairis/contracts";
import { PlayCustomerOut, type PlayCustomerInput } from "../ai/types.js";
import { freeTextOn } from "../ai/service.js";
import { writeAudit, redact } from "../audit/index.js";
import { recentTranscript } from "../airis/check.js";
import { scenarioOf } from "../airis/panel.js";
import { parseHandover } from "../airis/scripts.js";
import { stateOf } from "../airis/state.js";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";

/**
 * POST /v1/simulator/customer-turn: free-text mode only. The simulator asks what the customer says next and posts it
 * through the WhatsApp webhook like any other customer message. The model runs here, so the key never reaches the simulator.
 * The persona carries masked identifiers only. Identity answers stay tokens ("[answer: ...]") and need no model call.
 */
export async function simulatorRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/v1/simulator/customer-turn", async (req) => {
    const { chatId } = parseInput(CustomerTurnRequest, req.body);
    if (!freeTextOn(ctx.env)) throw new HttpError(409, "Free-text mode is off. Set FREE_TEXT_MODE=true to let the model play the customer.");
    const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, chatId)).get();
    if (!chat) throw new HttpError(404, `Chat ${chatId} not found`);
    if (!chat.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
    if (chat.section === "ended") throw new HttpError(409, "This chat has ended");
    const sc = scenarioOf(ctx, chat);
    if (!sc) throw new HttpError(409, "This chat has no scenario persona");
    const state = stateOf(chat);

    let text: string;
    let source: "token" | "model";
    let route: string | null = null;
    if (state.verifyRequested && !chat.verified) {
      const tokens = sc.steps.flatMap((s) => s.customerReplies ?? []).filter((m) => m.from === "customer_token").map((m) => m.text);
      text = tokens[state.verifyPassed] ?? "[answer: ok]";
      source = "token";
    } else {
      const handover = parseHandover(sc.handoverSummary);
      const input: PlayCustomerInput = {
        scenarioId: sc.id,
        step: chat.step,
        customerName: sc.customer.maskedName,
        phoneMasked: sc.customer.phoneMasked,
        nricMasked: sc.customer.nricMasked,
        intent: handover.intent,
        handoverSummary: sc.handoverSummary,
        journey: `${sc.journey.headline}. ${sc.journey.contacts.map((c) => `${c.date} ${c.channel}: ${c.summary}`).join(" | ")}`,
        repliesSoFar: state.replies,
        transcript: recentTranscript(ctx, chat.id),
      };
      const run = await ctx.ai.run("play_customer", input, PlayCustomerOut, { chatId: chat.id, actor: "simulator" });
      text = run.output.text;
      source = "model";
      route = run.route;
    }
    text = redact(text).trim().slice(0, 1000) || "Okay.";
    writeAudit(ctx.db, { actor: "simulator", action: "simulator.customer_turn", target: chat.id, payload: { source, route, length: text.length, step: chat.step } });
    return CustomerTurnResponse.parse({ text });
  });
}
