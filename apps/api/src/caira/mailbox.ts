import { and, eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { caseIdFromSubject, type MailpitSummary } from "@dairis/mail";
import { SurveyInsight, type MailboxReadResponse, type World } from "@dairis/contracts";
import type { z } from "zod";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { serialQueue } from "../quality/format.js";
import { shouldEvaluate, startSurveyEvaluation } from "../quality/evaluations.js";
import { worldOfSurvey } from "../live/world.js";
import { displayName, liveChatOfSurvey, mailOf } from "./index.js";

/** Only mail addressed to this world's survey address. The Live address is not the Simulator one, so neither mailbox read sees the other's replies. */
const toSurveyMailbox = (ctx: AppContext, world: World) => {
  const from = mailOf(ctx, world).from.toLowerCase();
  return (m: MailpitSummary) => m.To.some((t) => t.Address.toLowerCase() === from);
};

/** Replies waiting unread in the survey mailbox. Never throws: a Mailpit that is down counts as zero unread. */
export async function unreadReplies(ctx: AppContext, world: World = "telco"): Promise<{ unread: number; available: boolean }> {
  try {
    const all = await mailOf(ctx, world).mailpit.list();
    return { unread: all.filter(toSurveyMailbox(ctx, world)).filter((m) => !m.Read).length, available: true };
  } catch {
    return { unread: 0, available: false };
  }
}

/** The customer's own words: stops at the quoted original ("> ..." or "On ... wrote:"). */
export function replyBody(text: string): string {
  const out: string[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    if (/^>/.test(line) || /^On .+ wrote:\s*$/i.test(line) || /^-{2,}\s*Original Message/i.test(line)) break;
    out.push(line);
  }
  return out.join("\n").trim();
}

const queue = serialQueue();

/** The audit target of a mailbox read: "mailbox" for the Simulator (as always), "mailbox:ewallet" for Live. */
export const mailboxTarget = (world: World) => (world === "ewallet" ? "mailbox:ewallet" : "mailbox");

/**
 * POST /v1/surveys/mailbox/read: reads new replies from Mailpit, matches each to its survey by the case id in the subject,
 * stores the reply and the insight, and starts an evaluation when the score is 3 or below or the reply says the issue is unresolved.
 * One read at a time. A Mailpit that is down gives 503 and changes nothing.
 */
export function readMailbox(ctx: AppContext, unreadOnly: boolean, actor: string, world: World = "telco"): Promise<z.infer<typeof MailboxReadResponse>> {
  return queue(async () => {
    const mail = mailOf(ctx, world);
    const isSurveyMail = toSurveyMailbox(ctx, world);
    let listed: MailpitSummary[];
    try {
      listed = (await mail.mailpit.list()).filter(isSurveyMail);
    } catch (e) {
      throw new HttpError(503, `The survey mailbox is not reachable (${(e as Error).message}). Start Mailpit with docker compose up -d and try again.`);
    }
    const unreadBefore = listed.filter((m) => !m.Read).length;
    const todo = listed.filter((m) => !unreadOnly || !m.Read).sort((a, b) => a.Created.localeCompare(b.Created));

    const replies: z.infer<typeof MailboxReadResponse>["replies"] = [];
    const insights: z.infer<typeof MailboxReadResponse>["insights"] = [];
    const evaluationsStarted: z.infer<typeof MailboxReadResponse>["evaluationsStarted"] = [];
    let unmatched = 0;
    const handled: string[] = [];

    for (const m of todo) {
      const caseId = caseIdFromSubject(m.Subject);
      const survey = caseId ? ctx.db.select().from(schema.surveys).where(and(eq(schema.surveys.ticketId, caseId), eq(schema.surveys.status, "sent"))).get() : undefined;
      handled.push(m.ID);
      // A reply to a survey of the other world is not this mailbox's to read.
      if (!survey || worldOfSurvey(survey) !== world) {
        unmatched++;
        continue;
      }
      let full;
      try {
        full = await mail.mailpit.get(m.ID);
      } catch (e) {
        throw new HttpError(503, `The survey mailbox stopped answering (${(e as Error).message}).`);
      }
      const text = replyBody(full.Text ?? "");
      if (!text) {
        unmatched++;
        continue;
      }
      // A Live survey runs on the Live provider (and is metered against the Live budget): the AI service picks it by the chat.
      const chatId = world === "ewallet" ? liveChatOfSurvey(ctx, survey)?.id : undefined;
      const ai = await ctx.ai.run("survey_insight", { surveyId: survey.id, text }, SurveyInsight, { actor, ...(chatId ? { chatId } : {}) });
      const leading = Number(text.match(/^\s*([1-5])\b/)?.[1]);
      const insight = { ...ai.output, score: Number.isInteger(leading) && leading >= 1 ? leading : ai.output.score };
      const receivedAt = new Date().toISOString();
      const mailMessageId = (m.MessageID || m.ID).replace(/^<|>$/g, "");
      ctx.db
        .update(schema.surveys)
        .set({ status: "replied", score: insight.score, replyText: text, sentiment: insight.sentiment, themes: insight.themes.join(" · "), effort: insight.effort.text, repliedAt: receivedAt, replyMessageId: mailMessageId })
        .where(eq(schema.surveys.id, survey.id))
        .run();
      const customer = ctx.db.select().from(schema.customers).where(eq(schema.customers.id, survey.customerId)).get();
      const tone = insight.score >= 4 ? "positive" : insight.score === 3 ? "mixed" : "negative";
      replies.push({ surveyId: survey.id, ticketId: survey.ticketId, customerName: customer ? displayName(ctx, survey.ticketId, customer) : "", mailMessageId, receivedAt, score: insight.score as 1 | 2 | 3 | 4 | 5, text });
      insights.push({ ...insight, surveyId: survey.id, tone, createdAt: receivedAt });
      writeAudit(ctx.db, { actor, action: "survey.reply_read", target: survey.id, payload: { surveyId: survey.id, ticketId: survey.ticketId, mailMessageId, score: insight.score } });
      ctx.bus.publish({ type: "survey.replied", surveyId: survey.id, score: insight.score });

      let evaluationId: string | null = null;
      if (shouldEvaluate(insight.score, text)) {
        const started = await startSurveyEvaluation(ctx, survey.id, actor);
        evaluationId = started.row.id;
        if (!started.duplicate) evaluationsStarted.push({ evaluationId, surveyId: survey.id, finding: started.row.finding, route: started.row.route, risk: started.row.risk, approvalRequired: started.row.risk === "high" });
      }
      writeAudit(ctx.db, { actor, action: "insight.created", target: survey.id, payload: { surveyId: survey.id, score: insight.score, sentiment: insight.sentiment, themes: insight.themes, effort: insight.effort.level, evaluationId } });
      ctx.bus.publish({ type: "insight.created", surveyId: survey.id, score: insight.score, sentiment: insight.sentiment, evaluationId });
    }

    try {
      await mail.mailpit.markRead(handled);
    } catch {
      // a reply already stored is not stored twice (its survey is "replied"), so a failed mark is harmless
    }
    const after = await unreadReplies(ctx, world);
    const readAt = new Date().toISOString();
    const auditId = writeAudit(ctx.db, { actor, action: "survey.mailbox_read", target: mailboxTarget(world), payload: { world, read: replies.length, insights: insights.length, evaluations: evaluationsStarted.length, unmatched, unreadBefore } });
    ctx.bus.publish({ type: "survey.mailbox_read", read: replies.length, insights: insights.length, evaluations: evaluationsStarted.length, world });
    return { readAt, mailbox: { unreadBefore, unreadAfter: after.available ? after.unread : 0 }, replies, insights, evaluationsStarted, unmatched, auditId };
  });
}
