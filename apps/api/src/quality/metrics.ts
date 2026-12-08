import { and, eq, inArray, isNull, like, not, or } from "drizzle-orm";
import { schema } from "@dairis/db";
import { CoverageMetrics, ImprovementsMetrics, RoutingMetrics, SpendMetrics } from "@dairis/contracts";
import type { z } from "zod";
import { priceRmPer1K } from "../ai/prices.js";
import { HttpError, type AppContext } from "../context.js";
import { isLiveEvaluation, worldOfEvaluation } from "./evaluations.js";
import { fmt, monthLabel, round } from "./format.js";

const SIM_USAGE = "use-sim-";
/** WhatsApp cost history rows (pilot and December): kept out of the Quality and ROI figures, which must not change. */
const WA_USAGE_PREFIX = "use-wa-";
/** Per-evaluation usage rows seeded with the four earlier evaluations: already inside the simulated month's totals. */
const SEEDED_EVALUATION_USAGE = "use-EV-";

/** The simulated month only; any other month has no data. */
function checkMonth(ctx: AppContext, month?: string) {
  const m = ctx.scenarios.metricsData.month;
  if (month && month !== m) throw new HttpError(404, `No data for ${month}. The simulated month is ${m}.`);
  return m;
}

/** Evaluations made through the API in the Simulator. A Live (ewallet) evaluation is never part of the simulated month, so Quality and ROI does not move for it. */
const liveEvaluationCount = (ctx: AppContext) => ctx.db.select({ id: schema.evaluations.id, surveyId: schema.evaluations.surveyId, chatId: schema.evaluations.chatId }).from(schema.evaluations).all().filter((e) => isLiveEvaluation(e.id) && worldOfEvaluation(ctx, e) === "telco");

/** Evaluations the month covers: the simulated count plus the ones made live. */
function totalEvaluations(ctx: AppContext) {
  return ctx.scenarios.metricsData.simulated.evaluations + liveEvaluationCount(ctx).length;
}

export function coverageMetrics(ctx: AppContext, month?: string): z.infer<typeof CoverageMetrics> {
  const m = checkMonth(ctx, month);
  const d = ctx.scenarios.metricsData;
  const n = totalEvaluations(ctx);
  return CoverageMetrics.parse({
    month: m,
    monthLabel: `Simulated Month · ${monthLabel(m)}`,
    inScope: n,
    evaluated: n,
    coverage: 1,
    manualCoverage: 0.05,
    evaluationsPerMonth: d.headline.evaluationsPerMonth,
    qaTeam: d.headline.qaTeam,
    heads: [
      { key: "qa_coverage", label: "QA Coverage", value: `${d.headline.qaCoverage.before} to ${d.headline.qaCoverage.after}`, note: "Manual sampling to AI monitoring of every interaction in scope", accent: false },
      { key: "evaluations_per_month", label: "Evaluations per Month", value: `About ${fmt(d.headline.evaluationsPerMonth)}`, note: "Scale Airis runs at in Daythree operations", accent: false },
      { key: "qa_team", label: "Dedicated QA Team", value: `${d.headline.qaTeam.before} to ${d.headline.qaTeam.after}`, note: `${d.headline.qaTeam.redirected} roles redirected; the ${d.headline.qaTeam.after} calibrate AI and coach agents`, accent: true },
      { key: "voice_and_digital", label: "Voice and Digital", value: "Post-Call + Live", note: "Calls evaluated after completion; chats monitored in real time", accent: false },
    ],
    disclosure: `Top row: results stated in the ${d.headline.source}. Everything below it is simulated data for this demonstration.`,
  });
}

const LINE_KEYS = ["input_tokens", "output_tokens", "voice_transcription", "infrastructure"] as const;

/** AI spend and the business case. Every figure is recomputed from the ai_usage totals and the QA cost per person. */
export function spendMetrics(ctx: AppContext, query: { month?: string; qaCostPerPersonRm: number }): z.infer<typeof SpendMetrics> {
  const m = checkMonth(ctx, query.month);
  const sim = ctx.scenarios.metricsData.simulated;
  const headline = ctx.scenarios.metricsData.headline;
  // Usage of Live chats (their customers, checks, surveys and evaluations) is the Live budget's, not the simulated month's.
  const ewalletChats = ctx.db.select({ id: schema.chats.id }).from(schema.chats).where(eq(schema.chats.world, "ewallet"));
  const rows = ctx.db.select().from(schema.aiUsage).where(and(not(like(schema.aiUsage.id, `${SEEDED_EVALUATION_USAGE}%`)), not(like(schema.aiUsage.id, `${WA_USAGE_PREFIX}%`)), or(isNull(schema.aiUsage.chatId), not(inArray(schema.aiUsage.chatId, ewalletChats))))).all();

  // The month's lines: aggregate rows for the simulated month, plus the cost of rows made live, split into input, output and transcription.
  const cost = { input_tokens: 0, output_tokens: 0, voice_transcription: 0, infrastructure: 0 };
  let tokensIn = 0;
  let tokensOut = 0;
  let minutes = 0;
  const live = { rows: 0, tokensIn: 0, tokensOut: 0, transcriptionMin: 0, costRm: 0 };
  const voiceRate = sim.spend[2].costRm / (Number.parseFloat(sim.spend[2].volume.replace(/,/g, "")) || 1);
  for (const r of rows) {
    tokensIn += r.tokensIn;
    tokensOut += r.tokensOut;
    minutes += r.transcriptionMin;
    if (r.id.startsWith(SIM_USAGE)) {
      if ((LINE_KEYS as readonly string[]).includes(r.model)) cost[r.model as (typeof LINE_KEYS)[number]] += r.costRm;
      continue;
    }
    const price = priceRmPer1K(r.model);
    const transcription = r.transcriptionMin * voiceRate;
    const inCost = price ? (r.tokensIn / 1000) * price.in : r.tokensIn + r.tokensOut > 0 ? ((r.costRm - transcription) * r.tokensIn) / (r.tokensIn + r.tokensOut) : 0;
    cost.input_tokens += inCost;
    cost.output_tokens += Math.max(0, r.costRm - transcription - inCost);
    cost.voice_transcription += transcription;
    live.rows++;
    live.tokensIn += r.tokensIn;
    live.tokensOut += r.tokensOut;
    live.transcriptionMin += r.transcriptionMin;
    live.costRm += r.costRm;
  }
  const mil = (n: number) => `${(n / 1e6).toFixed(1)} M`;
  const lines = [
    { key: "input_tokens", item: "Input tokens", volume: mil(tokensIn), volumeValue: tokensIn, costRm: round(cost.input_tokens, 6) },
    { key: "output_tokens", item: "Output tokens", volume: mil(tokensOut), volumeValue: tokensOut, costRm: round(cost.output_tokens, 6) },
    { key: "voice_transcription", item: "Voice transcription", volume: `${fmt(Math.round(minutes))} min`, volumeValue: minutes, costRm: round(cost.voice_transcription, 6) },
    { key: "infrastructure", item: "Infrastructure", volume: "", volumeValue: null, costRm: round(cost.infrastructure, 6) },
  ] as const;
  const totalAiCostRm = round(lines.reduce((a, l) => a + l.costRm, 0), 6);
  const evaluations = totalEvaluations(ctx);

  const q = query.qaCostPerPersonRm;
  const manualStaff = sim.manualBaseline.qaStaff;
  const manualMonthly = manualStaff * q;
  const manualPer = round(manualMonthly / sim.manualBaseline.interactionsPerMonth, 2);
  const staff = headline.qaTeam.after;
  const withMonthly = staff * q + totalAiCostRm;
  const withPer = round(withMonthly / evaluations, 2);
  const rm = (n: number, d = 0) => `RM ${fmt(n, d)}`;

  return SpendMetrics.parse({
    month: m,
    qaCostPerPersonRm: q,
    lines,
    totalAiCostRm,
    evaluations,
    aiUsage: { rows: live.rows, evaluations: liveEvaluationCount(ctx).length, tokensIn: live.tokensIn, tokensOut: live.tokensOut, transcriptionMin: live.transcriptionMin, costRm: round(live.costRm, 6) },
    manual: { qaStaff: manualStaff, interactionsPerMonth: sim.manualBaseline.interactionsPerMonth, monthlyCostRm: manualMonthly, costPerEvaluationRm: manualPer },
    withAiris: { qaStaff: staff, evaluations, qaCostRm: staff * q, aiCostRm: totalAiCostRm, monthlyCostRm: round(withMonthly, 6), costPerEvaluationRm: withPer },
    qaStaffRedirected: headline.qaTeam.redirected,
    saving: { monthlyRm: round(manualMonthly - withMonthly, 6), perEvaluationRm: round(manualPer - withPer, 2), percent: round((manualMonthly - withMonthly) / manualMonthly, 4) },
    table: [
      { key: "interactions_evaluated", measure: "Interactions evaluated per month", manual: `About ${fmt(sim.manualBaseline.interactionsPerMonth)}`, withAiris: fmt(evaluations) },
      { key: "monthly_cost", measure: "Monthly cost (QA staff + AI)", manual: rm(manualMonthly), withAiris: rm(withMonthly) },
      { key: "cost_per_evaluation", measure: "Cost per evaluation", manual: rm(manualPer, 2), withAiris: rm(withPer, 2) },
      { key: "qa_staff_redirected", measure: "QA staff redirected to other roles", manual: "—", withAiris: fmt(headline.qaTeam.redirected) },
    ],
    totalRow: { label: "Total AI Cost", volume: `${fmt(evaluations)} evaluations`, cost: fmt(totalAiCostRm) },
    footnote: `Manual baseline: ${manualStaff} QA staff reviewing about ${fmt(sim.manualBaseline.interactionsPerMonth)} interactions a month. With Airis: ${staff} QA staff plus the AI cost on the left.`,
  });
}

const ROUTE_TEXT = {
  distilled_only: { label: "Distilled model only", tip: (t: string) => `Confidence at or above ${t} on first pass` },
  reference_model: { label: "Escalated to reference model", tip: (t: string) => `Below ${t} on the distilled model` },
  human_reviewer: { label: "Escalated to human reviewer", tip: (t: string) => `Still below ${t} on the reference model` },
} as const;

export function routingMetrics(ctx: AppContext, month?: string): z.infer<typeof RoutingMetrics> {
  const m = checkMonth(ctx, month);
  const sim = ctx.scenarios.metricsData.simulated;
  const t = ctx.ai.threshold.toFixed(2);
  const liveRoutes = ctx.db.select({ id: schema.evaluations.id, route: schema.evaluations.route, surveyId: schema.evaluations.surveyId, chatId: schema.evaluations.chatId }).from(schema.evaluations).all().filter((e) => isLiveEvaluation(e.id) && worldOfEvaluation(ctx, e) === "telco");
  const keys = ["distilled_only", "reference_model", "human_reviewer"] as const;
  const counts = keys.map((k) => (sim.routing.find((r) => r.route === k)?.count ?? 0) + liveRoutes.filter((e) => e.route === k).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const share = (i: number) => (total ? counts[i] / total : 0);
  const pct = (i: number) => `${(share(i) * 100).toFixed(1)}%`;
  const d = sim.distillation;
  return RoutingMetrics.parse({
    month: m,
    total,
    threshold: ctx.ai.threshold,
    routes: keys.map((k, i) => ({ route: k, label: ROUTE_TEXT[k].label, count: counts[i], share: share(i), shareLabel: pct(i), tooltip: ROUTE_TEXT[k].tip(t), valueLabel: `${fmt(counts[i])} · ${pct(i)}` })),
    distillation: {
      casesCompared: d.casesCompared,
      distilled: { agreement: d.distilledAgreement, costPerEvaluationRm: d.distilledCostRm, shareOfEvaluations: share(0) },
      reference: { agreement: d.referenceAgreement, costPerEvaluationRm: d.referenceCostRm, shareOfEvaluations: share(1) },
    },
    distillationTable: [
      { measure: "Agreement with human reviewer", distilled: `${(d.distilledAgreement * 100).toFixed(1)}%`, reference: `${(d.referenceAgreement * 100).toFixed(1)}%` },
      { measure: "Cost per evaluation", distilled: `RM ${d.distilledCostRm.toFixed(2)}`, reference: `RM ${d.referenceCostRm.toFixed(2)}` },
      { measure: "Share of evaluations handled", distilled: pct(0), reference: pct(1) },
    ],
    footnote: `Below the ${t} confidence threshold a result goes to the reference model, then to a human reviewer if still below.`,
  });
}

export function improvementsMetrics(ctx: AppContext, month?: string): z.infer<typeof ImprovementsMetrics> {
  const m = checkMonth(ctx, month);
  return ImprovementsMetrics.parse({
    month: m,
    improvements: ctx.scenarios.metricsData.simulated.improvements.map((i, n) => ({
      id: `imp-${n + 1}`,
      fix: i.fix,
      fromEvaluationId: i.from,
      measure: i.measure,
      before: i.before,
      after: i.after,
      status: i.status,
      statusLabel: i.status === "verified" ? "Verified" : "Measuring",
      tone: i.status === "verified" ? "positive" : "mixed",
    })),
    footnote: "A gain counts in ROI only after its 30-day measurement window shows the change.",
  });
}
