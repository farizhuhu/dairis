import { and, desc, eq, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import { SurveyInsightsView, SurveyItem, type SendSurvey, type SendSurveyResponse, type World } from "@dairis/contracts";
import type { z } from "zod";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { dayMonth, isToday, whenLabel } from "../quality/format.js";
import { evaluationView, NOT_TRIGGERED_NOTE, TRIGGERED_NOTE } from "../quality/evaluations.js";
import { announceHeld, composeSurveyEmail, displayName, firstNameOf, HELD_DEFAULT, sendSurveyEmail } from "./index.js";
import { livePersonaOf, worldOfCustomerId, worldOfSurvey } from "../live/world.js";
import { mailboxTarget, unreadReplies } from "./mailbox.js";

type SurveyRow = typeof schema.surveys.$inferSelect;
const WAITING = "No reply read yet for this survey.";
const NOT_SENT = "Nothing to read: the survey has not been sent.";

function nextSurveyId(ctx: AppContext): string {
  const max = ctx.db.select({ id: schema.surveys.id }).from(schema.surveys).all().reduce((m, r) => Math.max(m, Number(r.id.replace(/^S-(\d+).*$/, "$1")) || 0), 2045);
  return `S-${max + 1}`;
}

/** POST /v1/surveys: send when the ticket is resolved, hold while it is open or disputed. One live survey per ticket. */
export async function createSurvey(ctx: AppContext, body: SendSurvey, actor: string, world: World = "telco"): Promise<{ status: 201 | 200; response: z.infer<typeof SendSurveyResponse> }> {
  const ticket = ctx.db.select().from(schema.tickets).where(eq(schema.tickets.id, body.ticketId)).get();
  if (!ticket) throw new HttpError(404, `Ticket ${body.ticketId} not found`);
  const customer = ctx.db.select().from(schema.customers).where(eq(schema.customers.id, ticket.customerId)).get();
  if (!customer || worldOfCustomerId(customer.id) !== world) throw new HttpError(404, `Customer ${ticket.customerId} not found`);
  const existing = ctx.db.select().from(schema.surveys).where(eq(schema.surveys.ticketId, ticket.id)).orderBy(desc(sql`rowid`)).all();
  const open = existing.find((s) => s.status !== "replied") ?? existing[0];
  const resolved = ticket.status === "resolved";

  let surveyId: string;
  let auditId: string;
  let duplicate = false;
  if (open && !(open.status === "held" && resolved)) {
    // Already asked (or still held while the case is open): nothing changes.
    duplicate = true;
    surveyId = open.id;
    auditId = writeAudit(ctx.db, { actor, action: "survey.duplicate_ignored", target: open.id, payload: { surveyId: open.id, ticketId: ticket.id, status: open.status } });
  } else if (open) {
    // The case was held and is now resolved: send the held survey.
    surveyId = open.id;
    ctx.db.update(schema.surveys).set({ status: "sent", heldReason: null, sentAt: new Date().toISOString() }).where(eq(schema.surveys.id, surveyId)).run();
    auditId = (await sendSurveyEmail(ctx, surveyId, actor, body.trigger)).auditId;
  } else {
    const scripted = ctx.scenarios.surveys.surveys.find((v) => v.caseRef === ticket.id && v.date === "Today");
    surveyId = scripted && !ctx.db.select().from(schema.surveys).where(eq(schema.surveys.id, scripted.id)).get() ? scripted.id : nextSurveyId(ctx);
    const heldReason = resolved ? null : (scripted?.heldReason ?? HELD_DEFAULT);
    ctx.db.insert(schema.surveys).values({ id: surveyId, ticketId: ticket.id, customerId: customer.id, status: resolved ? "sent" : "held", heldReason, sentAt: resolved ? new Date().toISOString() : null }).run();
    auditId = resolved ? (await sendSurveyEmail(ctx, surveyId, actor, body.trigger)).auditId : announceHeld(ctx, surveyId, actor, body.trigger);
  }
  const row = ctx.db.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId)).get()!;
  const email = row.status === "held" ? null : composeSurveyEmail(ctx, row, customer);
  return {
    status: duplicate ? 200 : 201,
    response: {
      surveyId,
      ticketId: ticket.id,
      customerId: customer.id,
      status: row.status === "held" ? "held" : "sent",
      heldReason: row.heldReason,
      sentAt: row.sentAt,
      email: email && { to: email.to, subject: email.subject, body: email.body, messageId: row.messageId },
      duplicate,
      auditId,
    },
  };
}

const HISTORICAL = (ctx: AppContext) => new Set(ctx.scenarios.surveys.surveys.filter((v) => v.date !== "Today" && v.status === "sent").map((v) => v.id));

export function surveyItem(ctx: AppContext, s: SurveyRow, now = new Date()): z.infer<typeof SurveyItem> {
  const db = ctx.db;
  const scripted = ctx.scenarios.surveys.surveys.find((v) => v.id === s.id);
  const historical = !!scripted && scripted.date !== "Today";
  const customer = db.select().from(schema.customers).where(eq(schema.customers.id, s.customerId)).get()!;
  const ticket = db.select().from(schema.tickets).where(eq(schema.tickets.id, s.ticketId)).get();
  const chat = db.select().from(schema.chats).where(eq(schema.chats.customerId, s.customerId)).orderBy(desc(sql`rowid`)).get();
  const evalRow = db.select().from(schema.evaluations).where(eq(schema.evaluations.surveyId, s.id)).get();
  const evaluation = evalRow ? evaluationView(ctx, evalRow) : null;
  const email = s.status === "held" ? null : composeSurveyEmail(ctx, s, customer);

  const sentDate = s.sentAt ? new Date(s.sentAt) : null;
  const sentLabel = s.status === "held" ? null : historical && scripted?.sent ? scripted.sent : `Sent ${sentDate ? whenLabel(s.sentAt!, now) : "today"}, when the case was resolved`;
  const dateLabel = historical ? scripted!.date : sentDate && !isToday(sentDate, now) ? dayMonth(sentDate) : "Today";
  // A Live survey's topic is the persona's label ("Unauthorised Payment · WhatsApp"), not the ticket category.
  const persona = chat && worldOfSurvey(s) === "ewallet" ? livePersonaOf(ctx, chat.scenarioId) : undefined;
  const topic = scripted?.topic ?? (persona ? `${persona.label} · WhatsApp` : `${(ticket?.category ?? "Case").replace(/\s*›\s*/g, " ")} · WhatsApp`);

  const replied = s.status === "replied" && s.score != null;
  const score = s.score ?? 0;
  const tone = replied ? (score >= 4 ? "positive" : score === 3 ? "mixed" : "negative") : s.status === "held" ? "held" : "info";
  const statusLabel = s.status === "held" ? "Held · Case Open" : replied ? `Replied · Score ${score}` : "Sent · Awaiting Reply";
  const repliedAt = s.repliedAt ?? null;
  const receivedLabel = historical && scripted?.replied ? scripted.replied : repliedAt ? `Reply received ${whenLabel(repliedAt, now)}` : "Reply received";

  const triggered = !!evalRow;
  return SurveyItem.parse({
    id: s.id,
    ticketId: s.ticketId,
    customerId: s.customerId,
    customerName: displayName(ctx, s.ticketId, customer),
    firstName: scripted?.firstName ?? firstNameOf(customer.nameMasked),
    dateLabel,
    topic,
    status: s.status,
    statusLabel,
    statusTone: tone,
    heldReason: s.status === "held" ? (s.heldReason ?? HELD_DEFAULT) : null,
    sentAt: s.sentAt,
    sentLabel,
    email: email && { to: email.to, subject: email.subject, body: email.body, messageId: s.messageId },
    reply: replied ? { text: s.replyText ?? "", receivedAt: repliedAt ?? s.sentAt ?? new Date().toISOString(), receivedLabel, mailMessageId: s.replyMessageId } : null,
    waitingNote: s.status === "sent" ? (s.sendError ? `The survey email could not be delivered to Mailpit (${s.sendError}).` : WAITING) : s.status === "held" ? NOT_SENT : null,
    insight: replied
      ? {
          surveyId: s.id,
          score,
          sentiment: s.sentiment ?? "Neutral",
          themes: (s.themes ?? "").split(" · ").filter(Boolean),
          effort: { level: ((s.effort ?? "").split(":")[0].trim().toLowerCase() || "medium") as "low" | "medium" | "high", text: s.effort ?? "" },
          tone,
          createdAt: repliedAt ?? s.sentAt ?? new Date().toISOString(),
        }
      : null,
    caseLink: { ticketId: s.ticketId, ticketStatus: ticket?.status ?? "open", explanation: scripted?.link ?? (persona ? `Matched to ticket ${s.ticketId} by the case id in the subject line. The chat was ${chat!.id}, ${persona.label}.` : null), chatId: chat?.id ?? null },
    action: scripted?.action ?? (persona && replied ? (evaluation?.recommendation ?? (score >= 4 ? "No follow-up needed. The customer is satisfied." : "Read the chat and the reply together, then decide on a follow-up.")) : null),
    evaluationTriggered: triggered,
    evaluationNote: !replied ? null : triggered ? TRIGGERED_NOTE : NOT_TRIGGERED_NOTE,
    evaluation,
  });
}

/** The surveys of one world. The Simulator never sees a Live survey and Live never sees a Simulator one. */
export async function surveyInsights(ctx: AppContext, status?: SurveyRow["status"], world: World = "telco") {
  const db = ctx.db;
  const rows = db.select().from(schema.surveys).orderBy(sql`rowid`).all().filter((r) => worldOfSurvey(r) === world);
  const inWorld = new Set(rows.map((r) => r.id));
  const hist = HISTORICAL(ctx);
  // Newest first: surveys made live (latest first), then the earlier ones in the order surveys.yaml lists them.
  const sorted = [...rows.filter((r) => !hist.has(r.id)).reverse(), ...rows.filter((r) => hist.has(r.id))];
  const now = new Date();
  const items = sorted.filter((r) => !status || r.status === status).map((r) => surveyItem(ctx, r, now));
  const all = rows.map((r) => r.status);
  const sent = all.filter((x) => x !== "held").length;
  const held = all.filter((x) => x === "held").length;
  const replied = all.filter((x) => x === "replied").length;
  const evals = db.select().from(schema.evaluations).where(sql`${schema.evaluations.surveyId} IS NOT NULL`).all().filter((e) => inWorld.has(e.surveyId!));
  const toModel = evals.filter((e) => e.route === "reference_model").length;
  const toHuman = evals.filter((e) => e.route === "human_reviewer").length;
  const mailbox = await unreadReplies(ctx, world);
  const lastRead = db.select({ at: schema.auditEvents.at }).from(schema.auditEvents).where(and(eq(schema.auditEvents.action, "survey.mailbox_read"), eq(schema.auditEvents.target, mailboxTarget(world)))).orderBy(desc(sql`rowid`)).get();
  const unread = mailbox.unread;
  return SurveyInsightsView.parse({
    tiles: [
      { key: "sent", label: "Surveys Sent by Email", value: `${sent} sent · ${held} held`, note: "Held while the case is still open" },
      { key: "replies_read", label: "Replies Read From Mailbox", value: `${replied} of ${sent}`, note: unread === 0 ? "No replies waiting in the mailbox" : unread === 1 ? "One reply waiting in the mailbox" : `${unread} replies waiting in the mailbox` },
      { key: "evaluations_triggered", label: "Airis Evaluations Triggered", value: `${evals.length} of ${replied} replies`, note: "Score of 3 or below, or issue reported as unresolved" },
      { key: "escalations", label: "Escalations on Low Confidence", value: `${toModel} to model · ${toHuman} to human`, note: `Below the ${ctx.ai.threshold.toFixed(2)} confidence threshold` },
    ],
    counts: { sent: sent, held, replied, awaitingReply: all.filter((x) => x === "sent").length, unreadInMailbox: unread, evaluationsTriggered: evals.length, escalatedToReferenceModel: toModel, escalatedToHumanReviewer: toHuman },
    confidenceThreshold: ctx.ai.threshold,
    mailbox: { unread, lastReadAt: lastRead?.at ?? null },
    items,
  });
}

export const surveyById = (ctx: AppContext, id: string, world: World = "telco") => {
  const row = ctx.db.select().from(schema.surveys).where(eq(schema.surveys.id, id)).get();
  if (!row || worldOfSurvey(row) !== world) throw new HttpError(404, `Survey ${id} not found`);
  return surveyItem(ctx, row);
};
