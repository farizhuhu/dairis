import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { MailpitClient, customerEmail, sendMail, type SmtpConfig } from "@dairis/mail";
import type { World } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { worldOfCustomerId, worldOfSurvey } from "../live/world.js";

/** Default reason when a survey is held and surveys.yaml has no text for the ticket. */
export const HELD_DEFAULT = "Held. The case is open until it is resolved, so no survey is sent yet. The survey sends when the case is resolved.";

export interface MailSetup {
  /** Undefined when sending is switched off (empty SMTP_HOST). */
  smtp?: SmtpConfig;
  mailpit: MailpitClient;
  from: string;
}

/**
 * Mail settings from the environment: SMTP_HOST, SMTP_PORT, MAILPIT_API, SURVEY_FROM. Nothing here is a secret.
 * Live (ewallet) surveys go out from their own address (live-ewallet.yaml brand.survey.from), so each world's mailbox read only sees its own replies.
 */
export function mailOf(ctx: AppContext, world: World = "telco"): MailSetup {
  const { SMTP_HOST, SMTP_PORT, MAILPIT_API, SURVEY_FROM } = ctx.env;
  const host = SMTP_HOST ?? "localhost";
  return {
    smtp: host === "" ? undefined : { host, port: Number(SMTP_PORT ?? 1025) },
    mailpit: new MailpitClient(MAILPIT_API || "http://localhost:8025"),
    from: world === "ewallet" ? ctx.scenarios.live.brand.survey.from : SURVEY_FROM || "caira-survey@kirana.demo",
  };
}

type SurveyRow = typeof schema.surveys.$inferSelect;
type CustomerRow = typeof schema.customers.$inferSelect;

/** The Live chat a survey came from (a Live customer has one chat). Undefined for a Simulator survey: its AI runs are not tied to a chat. */
export const liveChatOfSurvey = (ctx: AppContext, survey: { customerId: string }) =>
  worldOfSurvey(survey) === "ewallet" ? ctx.db.select().from(schema.chats).where(eq(schema.chats.customerId, survey.customerId)).get() : undefined;

/** "Mei Ling T." gives "Mei Ling". Only the masked name is used. */
export const firstNameOf = (nameMasked: string) => nameMasked.replace(/\s+[A-Z]\.$/, "").trim();

/**
 * How the survey screens name a customer: "Nadia A." from surveys.yaml for the scripted cases, the masked name otherwise.
 * Only masked forms are used; the synthetic email address is built from this, never from the full name.
 */
export const displayName = (ctx: AppContext, ticketId: string | null | undefined, customer: { id: string; nameMasked: string }) =>
  (ticketId && worldOfCustomerId(customer.id) === "telco" ? ctx.scenarios.surveys.surveys.find((v) => v.caseRef === ticketId)?.customer : undefined) ?? customer.nameMasked;

/** The scripted survey (surveys.yaml) for this id, or today's scripted one for the same case. */
export const scriptedSurvey = (ctx: AppContext, id: string, ticketId?: string) =>
  ctx.scenarios.surveys.surveys.find((v) => v.id === id) ?? (ticketId ? ctx.scenarios.surveys.surveys.find((v) => v.caseRef === ticketId && v.date === "Today") : undefined);

/** The survey ask from surveys.yaml, filled in. The recipient is a synthetic address that only Mailpit sees. */
export function composeSurveyEmail(ctx: AppContext, survey: SurveyRow, customer: CustomerRow) {
  const world = worldOfSurvey(survey);
  const first = (world === "telco" ? ctx.scenarios.surveys.surveys.find((v) => v.caseRef === survey.ticketId && v.firstName)?.firstName : undefined) ?? firstNameOf(customer.nameMasked);
  const template = world === "ewallet" ? ctx.scenarios.live.brand.survey.ask : ctx.scenarios.surveys.askTemplate;
  const filled = template.replaceAll("{case}", survey.ticketId).replaceAll("{first}", first);
  const [head, ...rest] = filled.split("\n");
  const from = mailOf(ctx, world).from;
  return {
    to: customerEmail(displayName(ctx, survey.ticketId, customer)),
    subject: head.replace(/^Subject:\s*/, "").trim(),
    body: rest.join("\n").trim(),
    messageId: `<survey-${survey.id}@${from.split("@")[1] ?? "kirana.demo"}>`,
  };
}

/**
 * Caira's survey email: sends the ask through SMTP to Mailpit, records the outcome and announces survey.sent.
 * Called by closeChat (Phase 4 seam) and by POST /v1/surveys. Never throws: if Mailpit is down the survey stays "sent"
 * with an error note (surveys.send_error) so the demo carries on.
 */
export async function sendSurveyEmail(ctx: AppContext, surveyId: string, actor = "caira", trigger = "case_resolved"): Promise<{ auditId: string; delivered: boolean; error: string | null }> {
  const survey = ctx.db.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId)).get();
  if (!survey || survey.status === "held") throw new HttpError(409, "A held survey is not sent");
  const customer = ctx.db.select().from(schema.customers).where(eq(schema.customers.id, survey.customerId)).get();
  if (!customer) throw new HttpError(404, `Customer ${survey.customerId} not found`);
  const email = composeSurveyEmail(ctx, survey, customer);
  const mail = mailOf(ctx, worldOfSurvey(survey));
  let error: string | null = null;
  if (!mail.smtp) error = "Mail is not configured (SMTP_HOST is empty)";
  else {
    try {
      await sendMail(mail.smtp, { from: mail.from, to: email.to, subject: email.subject, text: email.body, messageId: email.messageId });
    } catch (e) {
      error = (e as Error).message;
    }
  }
  ctx.db.update(schema.surveys).set({ messageId: error ? null : email.messageId, sendError: error }).where(eq(schema.surveys.id, surveyId)).run();
  const auditId = writeAudit(ctx.db, { actor, action: "survey.sent", target: surveyId, payload: { surveyId, ticketId: survey.ticketId, trigger, to: email.to, delivered: !error, ...(error ? { error } : {}) } });
  ctx.bus.publish({ type: "survey.sent", surveyId, ticketId: survey.ticketId, world: worldOfSurvey(survey) });
  return { auditId, delivered: !error, error };
}

/** A survey held while its case is open: audit row and survey.held event (no email). */
export function announceHeld(ctx: AppContext, surveyId: string, actor = "caira", trigger = "case_resolved"): string {
  const survey = ctx.db.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId)).get();
  if (!survey) throw new HttpError(404, `Survey ${surveyId} not found`);
  const reason = survey.heldReason ?? (worldOfSurvey(survey) === "ewallet" ? ctx.scenarios.live.brand.survey.heldReason : HELD_DEFAULT);
  const auditId = writeAudit(ctx.db, { actor, action: "survey.held", target: surveyId, payload: { surveyId, ticketId: survey.ticketId, trigger, reason } });
  ctx.bus.publish({ type: "survey.held", surveyId, ticketId: survey.ticketId, reason });
  return auditId;
}
