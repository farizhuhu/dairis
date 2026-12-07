import { desc, eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import type { z } from "zod";
import type { GoldSourceList as GoldSourceListSchema } from "@dairis/contracts";
import type { GoldPrefill } from "@dairis/contracts";
import { HttpError, type AppContext } from "../context.js";
import { dayMonth } from "../quality/format.js";
import { scenarioByTicketCategory } from "./taxonomy.js";

type EvalRow = typeof schema.evaluations.$inferSelect;
const NO_EVIDENCE = { qaScore: null, maxScore: null, reviewerNotes: null };

const mapTicket = (ctx: AppContext, category: string | null | undefined) => {
  const hit = category ? scenarioByTicketCategory(ctx, category) : null;
  return { categoryId: hit?.category.id ?? null, scenarioId: hit?.scenario.id ?? null };
};

const reviewOf = (ctx: AppContext, evaluationId: string) => ctx.db.select().from(schema.reviews).where(eq(schema.reviews.evaluationId, evaluationId)).get();

function ticketOfEvaluation(ctx: AppContext, row: EvalRow): string | null {
  const voice = ctx.scenarios.quality.voiceEvaluation;
  if (row.id === voice.id) return voice.ticket;
  if (row.surveyId) return ctx.db.select({ t: schema.surveys.ticketId }).from(schema.surveys).where(eq(schema.surveys.id, row.surveyId)).get()?.t ?? null;
  return null;
}
const ticketCategory = (ctx: AppContext, ticketId: string | null) => (ticketId ? ctx.db.select({ c: schema.tickets.category }).from(schema.tickets).where(eq(schema.tickets.id, ticketId)).get()?.c : undefined);

/** An evaluation has a QA result when it is the post-call voice evaluation (scored by the rubric) or a human review of it is complete. */
const hasQaResult = (ctx: AppContext, row: EvalRow) => row.id === ctx.scenarios.quality.voiceEvaluation.id || !!reviewOf(ctx, row.id);

/** GET /v1/gold-cases/sources: what can be nominated. Resolved tickets newest first; evaluations that have a QA result. */
export function listSources(ctx: AppContext, sourceType: "qa_interaction" | "resolved_case"): z.infer<typeof GoldSourceListSchema> {
  if (sourceType === "resolved_case") {
    const rows = ctx.db.select().from(schema.tickets).where(eq(schema.tickets.status, "resolved")).orderBy(desc(schema.tickets.closedAt), desc(schema.tickets.id)).all();
    return { sources: rows.map((t) => ({ ref: t.id, label: `${t.id} · ${t.category}`, ...mapTicket(ctx, t.category), date: t.closedAt ?? t.openedAt })) };
  }
  const voice = ctx.scenarios.quality.voiceEvaluation;
  const rows = ctx.db.select().from(schema.evaluations).orderBy(desc(schema.evaluations.createdAt), desc(schema.evaluations.id)).all().filter((r) => hasQaResult(ctx, r));
  return {
    sources: rows.map((r) => {
      const ticket = ticketOfEvaluation(ctx, r);
      const label = r.id === voice.id ? `${r.id} · Voice · Agent ${voice.agent} · QA ${voice.score}/100` : `${r.id} · ${r.channel} · ${r.finding}`;
      return { ref: r.id, label, ...mapTicket(ctx, ticketCategory(ctx, ticket)), date: r.createdAt };
    }),
  };
}

/** GET /v1/gold-cases/prefill: what the form starts with. 404 unknown ref; 409 not resolved / no QA result. */
export function prefill(ctx: AppContext, sourceType: "qa_interaction" | "resolved_case", sourceRef: string): GoldPrefill {
  if (sourceType === "resolved_case") {
    const t = ctx.db.select().from(schema.tickets).where(eq(schema.tickets.id, sourceRef)).get();
    if (!t) throw new HttpError(404, `Ticket ${sourceRef} not found`);
    if (t.status !== "resolved") throw new HttpError(409, "Only a resolved case can be nominated");
    const closed = t.closedAt ? ` · Closed ${dayMonth(new Date(t.closedAt))}` : "";
    return { sourceType, sourceRef, sourceLabel: `Resolved Case ${t.id} · ${t.category}${closed}`, ...mapTicket(ctx, t.category), turns: [], evidence: NO_EVIDENCE };
  }
  const row = ctx.db.select().from(schema.evaluations).where(eq(schema.evaluations.id, sourceRef)).get();
  if (!row) throw new HttpError(404, `Evaluation ${sourceRef} not found`);
  if (!hasQaResult(ctx, row)) throw new HttpError(409, "Only a reviewed interaction can be nominated");
  const voice = ctx.scenarios.quality.voiceEvaluation;
  const ticket = ticketOfEvaluation(ctx, row);
  const scope = mapTicket(ctx, ticketCategory(ctx, ticket));
  if (row.id === voice.id) {
    return {
      sourceType,
      sourceRef,
      sourceLabel: `Voice · Agent ${voice.agent} · ${voice.ticket} · QA ${voice.score}/100`,
      ...scope,
      turns: voice.transcript.map((l, i) => ({ id: `L${i}`, time: l.t, who: l.who === "Agent" ? "Agent" : "Customer", text: l.text })),
      evidence: { qaScore: voice.score, maxScore: 100, reviewerNotes: null },
    };
  }
  const review = reviewOf(ctx, row.id)!;
  return { sourceType, sourceRef, sourceLabel: `${row.channel} · ${row.agentName ? `Agent ${row.agentName} · ` : ""}${ticket ?? row.id} · QA review ${review.outcome}`, ...scope, turns: [], evidence: { qaScore: null, maxScore: null, reviewerNotes: review.reason } };
}
