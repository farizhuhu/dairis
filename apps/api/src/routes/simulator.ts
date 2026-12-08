import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { CustomerTurnRequest, CustomerTurnResponse, SurveyReplyRequest, SimulatorAnotherAccountResponse, SimulatorArticulatorTurn, SimulatorAuthoriseResponse, SimulatorInquiryTurn, SimulatorQuiet, SimulatorQuietResponse, WebhookResponse } from "@dairis/contracts";
import { PlayCustomerOut, type PlayCustomerInput } from "../ai/types.js";
import { freeTextOn } from "../ai/service.js";
import { writeAudit, redact } from "../audit/index.js";
import { recentTranscript } from "../airis/check.js";
import { scenarioOf } from "../airis/panel.js";
import { parseHandover } from "../airis/scripts.js";
import { patchState, stateOf } from "../airis/state.js";
import { randomUUID } from "node:crypto";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { actorOf, sessionOf } from "../quality/format.js";
import { liveCustomerTurn } from "../live/turn.js";
import { liveSurveyReply } from "../live/surveyReply.js";

/**
 * POST /v1/simulator/customer-turn: free-text mode only. The simulator asks what the customer says next and posts it
 * through the WhatsApp webhook like any other customer message. The model runs here, so the key never reaches the simulator.
 * The persona carries masked identifiers only. Identity answers stay tokens ("[answer: ...]") and need no model call.
 */
export async function simulatorRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/v1/simulator/customer-turn", async (req) => {
    const { chatId } = parseInput(CustomerTurnRequest, req.body);
    const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, chatId)).get();
    // Live (e-wallet) chats always use the model-played customer, whatever FREE_TEXT_MODE says.
    if (chat?.world === "ewallet") return liveCustomerTurn(ctx, chat);
    if (!freeTextOn(ctx.env)) throw new HttpError(409, "Free-text mode is off. Set FREE_TEXT_MODE=true to let the model play the customer.");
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
      text = tokens[state.verifyPassed] ?? "[Answer: ok]";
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

  /** POST /v1/simulator/survey-reply: the Live customer's answer to Caira's survey email (Live surveys only). The simulator sends it by email to Mailpit. */
  app.post("/v1/simulator/survey-reply", async (req) => liveSurveyReply(ctx, parseInput(SurveyReplyRequest, req.body).surveyId));

  /**
   * POST /v1/simulator/chats/:id/quiet: Customer Goes Quiet (a demo control). While quiet the simulator sends no replies for the chat,
   * and with demo speed on the reminders run fast. Simulator mode only: a Live Production session is refused.
   */
  app.post<{ Params: { id: string } }>("/v1/simulator/chats/:id/quiet", async (req) => {
    const { quiet } = parseInput(SimulatorQuiet, req.body);
    const session = sessionOf(ctx, req);
    if (session?.mode === "production" || (!session && ctx.env.LIVE_PRODUCTION_ENABLED === "true")) throw new HttpError(403, "Customer Goes Quiet is a demo control. Use Simulator mode.");
    const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, req.params.id)).get();
    if (!chat) throw new HttpError(404, `Chat ${req.params.id} not found`);
    if (chat.section === "ended") throw new HttpError(409, "This chat has ended");
    const before = stateOf(chat).quiet;
    patchState(ctx.db, chat.id, { quiet });
    writeAudit(ctx.db, { actor: actorOf(ctx, req), action: "simulator.customer_quiet", target: chat.id, payload: { quiet, previous: before } });
    // Open Workbenches refetch the chat, and the simulator picks up a chat that may talk again.
    if (quiet !== before) ctx.bus.publish({ type: "airis.updated", chatId: chat.id });
    return SimulatorQuietResponse.parse({ chatId: chat.id, quiet });
  });
  /** Simulator mode only: a Live Production session (or a server with Live Production on and no session) is refused. */
  const simulatorOnly = (req: Parameters<typeof sessionOf>[1], what: string) => {
    const session = sessionOf(ctx, req);
    if (session?.mode === "production" || (!session && ctx.env.LIVE_PRODUCTION_ENABLED === "true")) throw new HttpError(403, `${what} is a demo control. Use Simulator mode.`);
  };

  /**
   * POST /v1/simulator/chats/:id/another-account: Customer Asks About Another Account (Demo). The simulated customer sends the scenario's
   * anotherAccount line through the same WhatsApp webhook as every other simulated message. Offline-safe: nothing leaves the API process.
   */
  app.post<{ Params: { id: string } }>("/v1/simulator/chats/:id/another-account", async (req) => {
    simulatorOnly(req, "Customer Asks About Another Account");
    const chat = ctx.db.select().from(schema.chats).where(eq(schema.chats.id, req.params.id)).get();
    if (!chat) throw new HttpError(404, `Chat ${req.params.id} not found`);
    if (!chat.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
    if (chat.section === "ended") throw new HttpError(409, "This chat has ended");
    const sc = scenarioOf(ctx, chat);
    if (!sc?.anotherAccount) throw new HttpError(409, "This customer has no other account to ask about");
    const from = sc.customer.phoneFull.replace(/\D/g, "");
    const messageId = `sim-another-${chat.id}-${randomUUID()}`;
    const payload = { entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: sc.customer.fullName } }], messages: [{ id: messageId, from, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: sc.anotherAccount.text } }] } }] }] };
    const res = await app.inject({ method: "POST", url: "/v1/channels/whatsapp/webhook", payload });
    if (res.statusCode !== 200) throw new HttpError(res.statusCode === 404 ? 409 : 502, "The simulated message was not accepted");
    WebhookResponse.parse(res.json());
    writeAudit(ctx.db, { actor: actorOf(ctx, req), action: "simulator.another_account", target: chat.id, payload: { messageId, length: sc.anotherAccount.text.length } });
    return SimulatorAnotherAccountResponse.parse({ chatId: chat.id, messageId });
  });

  /** GET /v1/simulator/chats/:id/inquiry-turn: what the simulated customer does next for an added inquiry. Tokens only; changes nothing. */
  app.get<{ Params: { id: string } }>("/v1/simulator/chats/:id/inquiry-turn", async (req) => {
    simulatorOnly(req, "The inquiry simulator");
    if (!ctx.db.select({ id: schema.chats.id }).from(schema.chats).where(eq(schema.chats.id, req.params.id)).get()) throw new HttpError(404, `Chat ${req.params.id} not found`);
    return SimulatorInquiryTurn.parse(ctx.engine.inquiryTurn(req.params.id));
  });

  /** GET /v1/simulator/chats/:id/articulator-turn: whether the simulated customer is confused by the last agent message (Articulator AI). Changes nothing. */
  app.get<{ Params: { id: string } }>("/v1/simulator/chats/:id/articulator-turn", async (req) => {
    simulatorOnly(req, "The Articulator AI simulator");
    if (!ctx.db.select({ id: schema.chats.id }).from(schema.chats).where(eq(schema.chats.id, req.params.id)).get()) throw new HttpError(404, `Chat ${req.params.id} not found`);
    return SimulatorArticulatorTurn.parse(ctx.engine.articulatorTurn(req.params.id));
  });

  /** POST /v1/simulator/chats/:id/inquiries/:number/authorise: the simulated account holder approves. Audited inquiry.authorisation_granted. */
  app.post<{ Params: { id: string; number: string } }>("/v1/simulator/chats/:id/inquiries/:number/authorise", async (req) => {
    simulatorOnly(req, "Account holder approval");
    const number = Number(req.params.number);
    if (!Number.isInteger(number)) throw new HttpError(400, "Invalid request. params.number: must be a whole number");
    await ctx.engine.grantAuthorisation(req.params.id, number, "simulator");
    return SimulatorAuthoriseResponse.parse({ chatId: req.params.id, number, authorisation: "granted" });
  });
}
