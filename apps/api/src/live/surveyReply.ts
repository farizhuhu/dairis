import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { SurveyReplyResponse } from "@dairis/contracts";
import { SurveyReplyOut, type SurveyReplyInput } from "../ai/types.js";
import { recentTranscript } from "../airis/check.js";
import { redact, writeAudit } from "../audit/index.js";
import { composeSurveyEmail, liveChatOfSurvey, mailOf } from "../caira/index.js";
import { HttpError, type AppContext } from "../context.js";
import { livePersonaOf, worldOfSurvey } from "./world.js";

/**
 * POST /v1/simulator/survey-reply for a Live survey: what the AI customer writes back to Caira's survey email.
 * The persona answers in their own voice, judging how the chat really went (the model sees the persona, the masked recent transcript and how the chat closed).
 * The Mock provider, a failed or low-confidence answer and a spent Live budget all use the persona's surveyReply from live-ewallet.yaml, so the demo never stalls.
 * The answer starts with the score, which is how Caira reads it. Personal values are redacted; the call is audited.
 */
export async function liveSurveyReply(ctx: AppContext, surveyId: string) {
  const survey = ctx.db.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId)).get();
  if (!survey) throw new HttpError(404, `Survey ${surveyId} not found`);
  if (worldOfSurvey(survey) !== "ewallet") throw new HttpError(409, "Only a Live survey is answered by an AI customer");
  if (survey.status !== "sent") throw new HttpError(409, "This survey has not been sent");
  const customer = ctx.db.select().from(schema.customers).where(eq(schema.customers.id, survey.customerId)).get();
  const chat = liveChatOfSurvey(ctx, survey);
  const persona = chat ? livePersonaOf(ctx, chat.scenarioId) : undefined;
  if (!customer || !chat || !persona) throw new HttpError(409, "This survey has no Live chat behind it");

  const email = composeSurveyEmail(ctx, survey, customer);
  const input: SurveyReplyInput = {
    personaId: persona.id,
    world: "ewallet",
    customerName: customer.nameMasked,
    persona: { label: persona.label, type: persona.type, goal: persona.goal, temperament: persona.temperament, facts: persona.facts, brand: ctx.scenarios.live.brand.name, wallet: persona.tier },
    closeReason: chat.closeReason ?? "resolved",
    ticketId: survey.ticketId,
    ask: email.body,
    transcript: recentTranscript(ctx, chat.id, 12),
  };

  let reply = { score: persona.surveyReply.score, text: persona.surveyReply.text };
  let source: "model" | "fallback" = "fallback";
  let route: string | null = null;
  // A spent Live budget or the Mock provider (which only reads the YAML) makes no model call that matters; any failure falls back to the YAML.
  if (!ctx.live.budgetReached()) {
    try {
      const run = await ctx.ai.run("survey_reply", input, SurveyReplyOut, { chatId: chat.id, actor: "simulator" });
      route = run.route;
      if (run.confidence > 0 && run.output.text.trim()) {
        reply = run.output;
        source = ctx.ai.providerFor(chat.id) === "mock" ? "fallback" : "model";
      }
    } catch {
      // keep the YAML reply
    }
  }
  const score = Math.min(5, Math.max(1, Math.round(reply.score)));
  const body = (redact(reply.text) as string).replace(/^\s*[1-5]\s*[.:)\-–]?\s+/, "").trim();
  const text = `${score}. ${body}`.slice(0, 1200);
  const to = mailOf(ctx, "ewallet").from;
  writeAudit(ctx.db, { actor: "simulator", action: "simulator.survey_reply", target: survey.id, payload: { surveyId: survey.id, chatId: chat.id, persona: persona.id, source, route, score, length: text.length, world: "ewallet" } });
  return SurveyReplyResponse.parse({ to, from: email.to, subject: `Re: ${email.subject}`, text, inReplyTo: survey.messageId ?? email.messageId, score, source });
}
