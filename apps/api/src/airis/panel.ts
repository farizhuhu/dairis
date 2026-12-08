import { and, eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { AirisPanel, Emotion } from "@dairis/contracts";
import type { ChatScenario } from "@dairis/scenarios";
import type { AppContext } from "../context.js";
import { airisOf, DEFAULTS, expectedReplies, parseHandover, parseScen, splitPair, suggestedCloseReason } from "./scripts.js";
import { ticketStatusOf } from "./cases.js";
import { stateOf } from "./state.js";
import { nextStepEnabled } from "./nextStep.js";
import { buildBrief } from "../gold/brief.js";
import { buildReader } from "../articulator/service.js";
import { inquiryBrief, inquiryViews, panelInquiry } from "./inquiries.js";
import { findScenario } from "../live/world.js";

type ChatRow = typeof schema.chats.$inferSelect;

export const scenarioOf = (ctx: AppContext, chat: { id?: string; customerId?: string; scenarioId: string }) => findScenario(ctx, chat);

/** No Response closes hold the survey: there is no case outcome to ask about. */
const NO_RESPONSE_CARD = (reason: string, noCase: boolean) =>
  noCase ? { status: "Not Sent", tone: "neutral", explanation: `${reason}, and no case was opened.` } : { status: "Held · No Response", tone: "amber", explanation: `${reason}. Caira sends no survey for this chat.` };

const SURVEY_FALLBACK = {
  sent: { status: "Sent by Email", tone: "ok", explanation: "Case resolved, so Caira emailed the survey to the customer. Caira reads the reply from the survey mailbox and links the score and comments to this case." },
  held: { status: "Held · Case Open", tone: "amber", explanation: "No survey yet: the case is still open. Caira sends the survey when the case is resolved." },
} as const;

/** FR1: the customer's open tickets (status from the tickets table) and the last conversation line, from the scenario YAML. */
function handoverExtras(ctx: AppContext, chat: ChatRow, sc: ChatScenario | undefined) {
  return {
    openTickets: (sc?.handoverContext.openTickets ?? []).map((t) => ({ id: t.id, title: t.title, status: ticketStatusOf(ctx, t.id) ?? "open" })),
    lastConversation: sc?.handoverContext.lastConversation ?? null,
  };
}

/**
 * Everything the Airis column shows for one chat at its current step. A pure read of the chat row,
 * the scenario script and the chat's engine state: no provider call and no write.
 */
export function buildPanel(ctx: AppContext, chat: ChatRow): AirisPanel {
  const sc = scenarioOf(ctx, chat);
  const state = stateOf(chat);
  const ended = chat.section === "ended";
  const emotion = Emotion.safeParse(chat.emotion).data ?? null;

  const base: AirisPanel = {
    chatId: chat.id,
    step: chat.step,
    handover: state.handover ? { ...state.handover, ...handoverExtras(ctx, chat, sc) } : null,
    emotion,
    nextAgentAction: null,
    agentDraft: null,
    task: null,
    verification: { required: sc?.needsVerify ?? false, passed: state.verifyPassed, of: 3, verified: chat.verified },
    suggestedReply: null,
    block: state.lastBlock,
    scenario: null,
    abuse: null,
    support: null,
    ticketDraft: null,
    closed: null,
    surveyOnClose: null,
    suggestedCloseReason: sc ? suggestedCloseReason(sc) : null,
    brief: null,
    reader: null,
    inquiry: null,
    openedCase: state.openedCase ? { ticketId: state.openedCase.ticketId, action: state.openedCase.action, status: ticketStatusOf(ctx, state.openedCase.ticketId) ?? "open" } : null,
  };
  // An added inquiry (2 and up) is active: its card, and a brief from the topic. Inquiry 1 is read exactly as before.
  const added = state.activeInquiry >= 2 ? inquiryViews(ctx, chat, state).find((v) => v.number === state.activeInquiry) : undefined;
  const withBrief = (p: AirisPanel): AirisPanel => AirisPanel.parse({ ...p, reader: buildReader(ctx, chat), inquiry: added ? panelInquiry(added) : null, brief: added ? inquiryBrief(ctx, added) : buildBrief(ctx, chat, state, { handoverText: sc?.handoverSummary ?? "", briefTopics: sc?.briefTopics, airisNext: p.task?.title ?? p.nextAgentAction }) });
  if (!sc) return withBrief(base);

  const live = sc.steps[chat.step];
  const replied = state.replies >= expectedReplies(sc, chat.step);

  // Replay the script up to the current step, exactly as the canvas mock-up does: a step's cards appear
  // once its customer replies have arrived (the current step) or always (earlier steps).
  let task: string | null = null, ticket: string | null = null, scen: string | null = null, support: string | null = null;
  let abuse: string[] | null = null;
  for (let j = 0; j <= chat.step && j < sc.steps.length; j++) {
    const st = sc.steps[j];
    const a = airisOf(st);
    const isLive = j === chat.step;
    const done = !isLive || replied;
    if (typeof a.scen === "string" && done) scen = a.scen;
    if (typeof a.task === "string") task = a.task;
    if (typeof a.ticket === "string") ticket = a.ticket;
    if (Array.isArray(a.abuse) && (done || !st.customerReplies?.length)) abuse = a.abuse.map(String);
    if (typeof a.support === "string" && done) support = a.support;
  }
  if (!support && state.supervisorAlerted) support = DEFAULTS.support;

  const taskPair = splitPair(task);
  const scenPair = parseScen(scen);
  const turn = !ended && !!chat.agentId && replied && !!live?.nextAgentAction;

  const out: AirisPanel = {
    ...base,
    handover: { ...(state.handover ?? parseHandover(sc.handoverSummary)), ...handoverExtras(ctx, chat, sc) },
    // Live: Use Suggested Reply is offered only while there is a suggestion (it is cleared when the agent sends, and made again for the next customer message).
    nextAgentAction: turn ? liveAction(ctx, chat, state, live!.nextAgentAction!) : null,
    agentDraft: turn ? (live!.agentDraft ?? null) : null,
    task: taskPair ? { title: taskPair[0], detail: taskPair[1] } : null,
    suggestedReply: !ended && replied ? state.suggestion : null,
    scenario: scenPair,
    abuse: abuse && abuse.length >= 3 ? { title: abuse[0], status: abuse[1], detail: abuse[2], warnings: state.warnings, incidentId: state.close?.incidentId ?? incidentFor(ctx, chat.id) } : null,
    support,
    ticketDraft: ticket,
    closed: ended ? { label: chat.closeReason === "no_response" ? ctx.scenarios.reminders.closeLabel : chat.world === "ewallet" && chat.closeReason === "abuse_policy" ? ctx.scenarios.live.brand.closeLabels.abusePolicy : chat.world === "ewallet" && chat.closeReason !== "resolved" ? ctx.scenarios.live.brand.closeLabels.notResolved : sc.closeLabel, reason: (chat.closeReason ?? "resolved") as never, caseAction: (chat.caseAction ?? null) as never, ticketId: state.close?.ticketId ?? null, linkedTicket: state.close?.linkedTicket ?? null, incidentId: state.close?.incidentId ?? null } : null,
    surveyOnClose: ended ? (chat.world === "ewallet" ? liveSurveyCard(ctx, chat.closeReason, state.close) : chat.closeReason === "no_response" ? NO_RESPONSE_CARD(state.close?.surveyReason ?? ctx.scenarios.reminders.surveyHeldReason, state.close?.surveyStatus === "not_sent") : surveyCard(sc, state.close)) : null,
  };
  return withBrief(out);
}

const incidentFor = (ctx: AppContext, chatId: string) => ctx.db.select({ id: schema.incidents.id }).from(schema.incidents).where(eq(schema.incidents.chatId, chatId)).get()?.id ?? null;

/**
 * Live: once the customer is verified and the next step has been given (or, with the next-step check off, the agent has replied after verification),
 * the action is Close Chat in place of Use Suggested Reply, so the agent can close the chat and Caira can survey it.
 * Before that, Use Suggested Reply shows only while a suggestion exists. Simulator chats keep the scripted action.
 */
function liveAction(ctx: AppContext, chat: ChatRow, state: ReturnType<typeof stateOf>, scripted: string): string | null {
  if (chat.world !== "ewallet" || scripted !== "Use Suggested Reply") return scripted;
  const agentReplied = !!ctx.db.select({ id: schema.messages.id }).from(schema.messages).where(and(eq(schema.messages.chatId, chat.id), eq(schema.messages.sender, "agent"))).get();
  const given = state.nextStepGiven || (!nextStepEnabled(ctx) && agentReplied);
  if (chat.verified && given) return "Close Chat";
  return state.suggestion?.trim() ? scripted : null;
}

/** Live: the Survey On Close card from what the close really did, worded by live-ewallet.yaml. Sent, held while the case is open, or not sent (no case, so no ticket to survey). */
function liveSurveyCard(ctx: AppContext, closeReason: string | null, close: ReturnType<typeof stateOf>["close"]) {
  const survey = ctx.scenarios.live.brand.survey;
  if (close?.surveyStatus === "sent") return { status: "Sent by Email", tone: "ok", explanation: survey.sent };
  if (close?.surveyStatus === "held") return { status: "Held · Case Open", tone: "amber", explanation: close.surveyReason ?? survey.heldReason };
  return { status: "Not Sent", tone: "neutral", explanation: closeReason === "no_response" ? "The customer did not reply and no case was opened, so Caira sends no survey for this chat." : "No case was opened for this chat, so there is no ticket to send a survey about." };
}

/** The scenario's survey card, unless the real outcome (sent or held) differs from what the script assumed. */
function surveyCard(sc: ChatScenario, close: ReturnType<typeof stateOf>["close"]) {
  const scripted = sc.surveyOnClose;
  if (!close) return scripted;
  const scriptedSent = /^sent/i.test(scripted.status);
  if (scriptedSent === (close.surveyStatus === "sent")) return scripted;
  return close.surveyStatus === "sent" ? SURVEY_FALLBACK.sent : { ...SURVEY_FALLBACK.held, explanation: close.surveyReason ?? SURVEY_FALLBACK.held.explanation };
}
