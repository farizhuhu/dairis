import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { schema } from "@dairis/db";
import { CloseChatResponse, type CloseChat } from "@dairis/contracts";
import type { z } from "zod";
import { CaseCheckOut } from "../ai/types.js";
import { writeAudit } from "../audit/index.js";
import { sendSurveyEmail } from "../caira/index.js";
import { assignWaitingChats } from "../chats/assign.js";
import { HttpError, type AppContext } from "../context.js";
import { scenarioOf } from "./panel.js";
import { parseTicketDraft, ticketStepIndex } from "./scripts.js";
import { patchState, stateOf } from "./state.js";

type Reason = z.infer<typeof CloseChat>["reason"];

const HELD_DEFAULT = "Held. The case is open until it is resolved, so no survey is sent yet. The survey sends when the case is resolved.";

/**
 * Closes a chat: applies the case action (new ticket, reopen or follow-up), logs an incident for the abuse policy,
 * creates the survey (sent when the case is resolved, held while it stays open), frees the slot and fills it
 * from the queue. Called with the chat's lock held (see Engine).
 */
export async function closeChat(ctx: AppContext, chatId: string, reason: Reason, actor: string, trigger: "agent" | "abuse_policy"): Promise<z.infer<typeof CloseChatResponse>> {
  const db = ctx.db;
  const chat = db.select().from(schema.chats).where(eq(schema.chats.id, chatId)).get();
  if (!chat) throw new HttpError(404, `Chat ${chatId} not found`);
  if (!chat.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
  if (chat.section === "ended") throw new HttpError(409, "This chat has already ended");

  const sc = scenarioOf(ctx, chat);
  const state = stateOf(chat);
  const check =
    state.caseCheck ??
    (await ctx.ai.run("case_check", { scenarioId: sc?.id ?? null, step: chat.step }, CaseCheckOut, { chatId })).output;
  const draft = sc ? parseTicketDraft(sc) : null;
  const now = new Date().toISOString();
  const resolved = reason === "resolved";

  // ---- case action ----
  let ticketId: string;
  let linkedTicket: string | null = null;
  const ticketRow = (id: string) => db.select().from(schema.tickets).where(eq(schema.tickets.id, id)).get();
  if (check.action === "new") {
    const count = db.select({ n: sql<number>`count(*)` }).from(schema.tickets).get()!.n;
    ticketId = draft?.ticketId ?? `DEMO-${104300 + count}`;
    linkedTicket = draft?.linkedTicket ?? check.linkedTicket ?? null;
    if (ticketRow(ticketId)) db.update(schema.tickets).set({ status: resolved ? "resolved" : "open", closedAt: resolved ? now : null }).where(eq(schema.tickets.id, ticketId)).run();
    else db.insert(schema.tickets).values({ id: ticketId, customerId: chat.customerId, status: resolved ? "resolved" : "open", category: draft?.category ?? "General › Enquiry", assignedTo: chat.agentId, openedAt: now, closedAt: resolved ? now : null }).run();
  } else {
    ticketId = check.linkedTicket ?? draft?.ticketId ?? "";
    if (!ticketId) throw new HttpError(409, "No ticket to attach this chat to");
    // reopen puts the ticket back to open; follow-up keeps it open. Only an explicit "resolved" close resolves it.
    db.update(schema.tickets).set({ status: resolved ? "resolved" : "open", closedAt: resolved ? now : null }).where(eq(schema.tickets.id, ticketId)).run();
  }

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
  const scripted = ctx.scenarios.surveys.surveys.find((v) => v.caseRef === ticketId && v.date === "Today");
  const status = resolved ? "sent" : "held";
  let surveyId = scripted?.id ?? `S-${chatId}`;
  if (db.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId)).get()) surveyId = `${surveyId}-${randomUUID().slice(0, 4)}`;
  const heldReason = status === "held" ? (scripted?.heldReason ?? HELD_DEFAULT) : null;
  db.insert(schema.surveys).values({ id: surveyId, ticketId, customerId: chat.customerId, status, heldReason, sentAt: status === "sent" ? now : null }).run();

  // ---- the chat ----
  const step = sc ? Math.max(chat.step, ticketStepIndex(sc)) : chat.step;
  db.update(schema.chats).set({ section: "ended", closeReason: reason, caseAction: check.action, step }).where(eq(schema.chats.id, chatId)).run();
  patchState(db, chatId, { policyPending: false, suggestion: null, close: { ticketId, linkedTicket, incidentId, surveyStatus: status, surveyReason: heldReason } });

  ctx.bus.publish({ type: "chat.closed", chatId, reason, ...(incidentId ? { incidentId } : {}) });
  if (status === "sent") await sendSurveyEmail(ctx, surveyId);

  // the slot is free: fill it from the queue
  const assigned = assignWaitingChats(db);
  for (const e of assigned) ctx.bus.publish(e);
  const assignedChatIds = assigned.flatMap((e) => (e.type === "chat.assigned" ? [e.chatId] : []));

  writeAudit(db, { actor, action: "chat.closed", target: chatId, payload: { reason, trigger, caseAction: check.action, ticketId, linkedTicket, incidentId, survey: { id: surveyId, status }, assignedChatIds } });
  return CloseChatResponse.parse({ chatId, caseAction: check.action, ticketId, linkedTicket, incidentId, survey: { status, surveyId, reason: heldReason }, assignedChatIds });
}
