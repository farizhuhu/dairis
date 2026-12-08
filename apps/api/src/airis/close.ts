import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { schema } from "@dairis/db";
import { CloseChatResponse, type CloseChat } from "@dairis/contracts";
import type { z } from "zod";
import { writeAudit } from "../audit/index.js";
import { announceHeld, HELD_DEFAULT, sendSurveyEmail } from "../caira/index.js";
import { assignWaitingChats } from "../chats/assign.js";
import { HttpError, type AppContext } from "../context.js";
import { applyCaseAction, caseCheckOf, setTicketStatus } from "./cases.js";
import { scenarioOf } from "./panel.js";
import { parseTicketDraft, ticketStepIndex } from "./scripts.js";
import { patchState, stateOf } from "./state.js";

type Reason = z.infer<typeof CloseChat>["reason"];

/**
 * Closes a chat: applies the case action (new ticket, reopen or follow-up), logs an incident for the abuse policy,
 * creates the survey (sent when the case is resolved, held while it stays open), frees the slot and fills it
 * from the queue. Called with the chat's lock held (see Engine).
 */
export async function closeChat(ctx: AppContext, chatId: string, reason: Reason, actor: string, trigger: "agent" | "abuse_policy" | "no_response"): Promise<z.infer<typeof CloseChatResponse>> {
  const db = ctx.db;
  const chat = db.select().from(schema.chats).where(eq(schema.chats.id, chatId)).get();
  if (!chat) throw new HttpError(404, `Chat ${chatId} not found`);
  if (!chat.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
  if (chat.section === "ended") throw new HttpError(409, "This chat has already ended");

  const sc = scenarioOf(ctx, chat);
  const state = stateOf(chat);
  const check = await caseCheckOf(ctx, chat);
  const draft = sc ? parseTicketDraft(sc) : null;
  const now = new Date().toISOString();
  const resolved = reason === "resolved";
  const noResponse = reason === "no_response";

  // ---- case action ----
  // No Response never resolves, opens or creates a case: an opened case stays as it is, a Reopen or Follow-Up attaches to its linked ticket,
  // and a chat with no case gets no ticket (ticketId is null and no survey row is written).
  const opened = state.openedCase;
  const applied = noResponse
    ? opened
      ? { ticketId: opened.ticketId, linkedTicket: opened.linkedTicket }
      : check.action === "new"
        ? { ticketId: null as string | null, linkedTicket: null }
        : applyCaseAction(ctx, { customerId: chat.customerId, agentId: chat.agentId }, check, draft, "unchanged", now)
    : opened
      ? { ticketId: opened.ticketId, linkedTicket: opened.linkedTicket, ...setTicketStatus(ctx, opened.ticketId, resolved ? "resolved" : "open", now) }
      : applyCaseAction(ctx, { customerId: chat.customerId, agentId: chat.agentId }, check, draft, resolved ? "resolved" : "open", now);
  const { ticketId, linkedTicket } = applied;

  // ---- incident (abuse policy) ----
  let incidentId: string | null = null;
  if (reason === "abuse_policy") {
    const taken = (id: string) => !!db.select().from(schema.incidents).where(eq(schema.incidents.id, id)).get();
    let id = draft?.incidentId ?? "";
    if (!id || taken(id)) {
      let n = db.select({ n: sql<number>`count(*)` }).from(schema.incidents).get()!.n + 1;
      while (taken(`INC-2026-${String(n).padStart(4, "0")}`)) n++;
      id = `INC-2026-${String(n).padStart(4, "0")}`;
    }
    incidentId = id;
    db.insert(schema.incidents).values({ id, chatId, kind: "abuse", supervisorAlerted: true, evidenceRef: `transcript:${chatId}`, at: now }).run();
    db.insert(schema.interventions).values({ id: `int-${randomUUID()}`, chatId, kind: "policy_close", number: null, original: null, rewrite: null, at: now }).run();
    if (!state.supervisorAlerted) {
      ctx.bus.publish({ type: "airis.supervisor_alerted", chatId, reason: "abuse_policy" });
      writeAudit(db, { actor: "airis", action: "airis.supervisor_alerted", target: chatId, payload: { reason: "abuse_policy", incidentId } });
    }
  }

  // ---- survey ----
  const scripted = ticketId && chat.world !== "ewallet" ? ctx.scenarios.surveys.surveys.find((v) => v.caseRef === ticketId && v.date === "Today") : undefined;
  // No case and no response: no ticket, so no survey row either (surveys.ticket_id is required). The close reports "not_sent".
  const noSurvey = !ticketId;
  const ewallet = chat.world === "ewallet";
  const status = resolved ? "sent" : "held";
  let surveyId = scripted?.id ?? `S-${chatId}`;
  if (db.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId)).get()) surveyId = `${surveyId}-${randomUUID().slice(0, 4)}`;
  // Live (docs/live-ewallet.md): the same rules, with the held reason from live-ewallet.yaml.
  const heldReason = status === "held" ? (ewallet ? ctx.scenarios.live.brand.survey.heldReason : noResponse ? ctx.scenarios.reminders.surveyHeldReason : (scripted?.heldReason ?? HELD_DEFAULT)) : null;
  if (!noSurvey) db.insert(schema.surveys).values({ id: surveyId, ticketId, customerId: chat.customerId, status, heldReason, sentAt: status === "sent" ? now : null }).run();

  // ---- the chat ----
  const step = sc && !noResponse ? Math.max(chat.step, ticketStepIndex(sc)) : chat.step;
  db.update(schema.chats).set({ section: "ended", closeReason: reason, caseAction: check.action, step }).where(eq(schema.chats.id, chatId)).run();
  patchState(db, chatId, { policyPending: false, suggestion: null, close: { ticketId, linkedTicket, incidentId, surveyStatus: noSurvey ? "not_sent" : status, surveyReason: heldReason } });

  ctx.bus.publish({ type: "chat.closed", chatId, reason, ...(incidentId ? { incidentId } : {}) });
  if (noSurvey) void 0;
  else if (status === "sent") await sendSurveyEmail(ctx, surveyId, actor);
  else announceHeld(ctx, surveyId, actor);

  // the slot is free: fill it from the queue
  const assigned = assignWaitingChats(db, undefined, chat.world);
  for (const e of assigned) ctx.bus.publish(e);
  const assignedChatIds = assigned.flatMap((e) => (e.type === "chat.assigned" ? [e.chatId] : []));

  writeAudit(db, { actor, action: "chat.closed", target: chatId, payload: { reason, trigger, caseAction: check.action, ticketId, linkedTicket, incidentId, survey: noSurvey ? { id: null, status: "not_sent" } : { id: surveyId, status }, assignedChatIds } });
  return CloseChatResponse.parse({ chatId, caseAction: check.action, ticketId, linkedTicket, incidentId, survey: noSurvey ? { status: "not_sent", surveyId: null, reason: heldReason } : { status, surveyId, reason: heldReason }, assignedChatIds });
}
