import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import type { AppContext } from "../context.js";

/**
 * Seam for Caira's survey email. Phase 4: announces the survey on the event stream and nothing more.
 * Phase 5 replaces the body with a real SMTP send through Mailpit; callers and the event stay the same.
 */
export async function sendSurveyEmail(ctx: AppContext, surveyId: string): Promise<void> {
  const survey = ctx.db.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId)).get();
  if (!survey || survey.status !== "sent") return;
  ctx.bus.publish({ type: "survey.sent", surveyId: survey.id, ticketId: survey.ticketId });
}
