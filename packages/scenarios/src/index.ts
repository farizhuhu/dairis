import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";

/** Scenario content for the simulator, the seed and the tests. One source: packages/scenarios/data/*.yaml. */
export const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

const Msg = z.object({ from: z.enum(["customer", "customer_token", "agent", "airis"]), text: z.string(), tag: z.string().optional() });

export const ChatScenario = z.object({
  id: z.string(),
  chatId: z.string(),
  customer: z.object({
    fullName: z.string(),
    maskedName: z.string(),
    initials: z.string(),
    phoneMasked: z.string(),
    phoneFull: z.string().regex(/-000 /, "simulated phone numbers use a 000 block"),
    nricMasked: z.string(),
    nricFull: z.string().regex(/^\d{6}-(18|19|20)-\d{4}$/, "simulated NRICs use unissued place-of-birth codes 18, 19 or 20"),
    account: z.record(z.string()),
  }),
  /** Agent Brief "Now" line per Gold Case scenario id this chat can be classified as. */
  briefTopics: z.record(z.string()).optional(),
  needsVerify: z.boolean(),
  arrivesAt: z.string(),
  closeLabel: z.string(),
  handoverSummary: z.string(),
  journey: z.object({ headline: z.string(), contacts: z.array(z.object({ date: z.string(), channel: z.string(), summary: z.string() })) }),
  caseCheck: z.object({ verdict: z.string(), tone: z.string(), explanation: z.string() }),
  surveyOnClose: z.object({ status: z.string(), tone: z.string(), explanation: z.string() }),
  steps: z.array(
    z.object({
      step: z.number(),
      trigger: z.enum(["chat_assigned", "agent_action", "airis_auto"]),
      nextAgentAction: z.string().optional(),
      agentDraft: z.string().optional(),
      messages: z.array(Msg).optional(),
      customerReplies: z.array(Msg).optional(),
      airis: z.record(z.unknown()).optional(),
      api: z.string(),
    }),
  ),
});
export type ChatScenario = z.infer<typeof ChatScenario>;

export const SurveyFile = z.object({
  askTemplate: z.string(),
  surveys: z.array(
    z.object({
      id: z.string(),
      customer: z.string(),
      firstName: z.string(),
      date: z.string(),
      topic: z.string(),
      caseRef: z.string(),
      status: z.enum(["sent", "held"]),
      heldReason: z.string().optional(),
      sent: z.string().optional(),
      arrivesLate: z.boolean().optional(),
      reply: z.string().optional(),
      replied: z.string().optional(),
      score: z.number().min(1).max(5).optional(),
      sentiment: z.string().optional(),
      themes: z.string().optional(),
      effort: z.string().optional(),
      link: z.string().optional(),
      action: z.string().optional(),
      evaluation: z
        .object({ id: z.string(), finding: z.string(), why: z.string(), evidence: z.string(), conf: z.string(), route: z.string(), audit: z.string(), rec: z.string(), risk: z.enum(["low", "high"]) })
        .optional(),
    }),
  ),
});
export type SurveyFile = z.infer<typeof SurveyFile>;

export const QualityFile = z.object({
  voiceEvaluation: z.object({
    id: z.string(), customer: z.string(), agent: z.string(), ticket: z.string(), rubric: z.string(), model: z.string(), confidence: z.number(), score: z.number(), callLine: z.string(),
    transcript: z.array(z.object({ t: z.string(), who: z.string(), text: z.string() })),
    criteria: z.array(z.object({ name: z.string(), result: z.string(), why: z.string(), evidenceLines: z.array(z.number()) })),
  }),
  reviewQueue: z.array(z.object({ id: z.string(), ch: z.string(), agent: z.string(), conf: z.string(), finding: z.string(), ev: z.string(), reason: z.string(), over: z.string(), overNext: z.string(), upNext: z.string() })),
});
export type QualityFile = z.infer<typeof QualityFile>;

export const MetricsFile = z.object({ month: z.string(), headline: z.record(z.unknown()), simulated: z.record(z.unknown()) });
export type MetricsFile = z.infer<typeof MetricsFile>;

const RouteKey = z.enum(["distilled_only", "reference_model", "human_reviewer"]);
/** metrics.yaml typed: the headline results (APICTA submission) and the simulated month's figures. */
export const MetricsData = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  headline: z.object({
    source: z.string(),
    qaCoverage: z.object({ before: z.string(), after: z.string() }),
    evaluationsPerMonth: z.number(),
    qaTeam: z.object({ before: z.number(), after: z.number(), redirected: z.number() }),
  }),
  simulated: z.object({
    evaluations: z.number(),
    manualBaseline: z.object({ qaStaff: z.number(), interactionsPerMonth: z.number() }),
    exampleQaCostPerPersonRm: z.number(),
    spend: z.array(z.object({ item: z.string(), volume: z.string(), costRm: z.number() })).length(4),
    routing: z.array(z.object({ route: RouteKey, count: z.number() })),
    confidenceThreshold: z.number(),
    distillation: z.object({ casesCompared: z.number(), distilledAgreement: z.number(), referenceAgreement: z.number(), distilledCostRm: z.number(), referenceCostRm: z.number() }),
    calibration: z.object({ reviewedCases: z.number(), overrides: z.number(), coachingItems: z.number(), rubricChangesProposed: z.number(), rubricChangesApproved: z.number(), knowledgeArticlesUpdated: z.number() }),
    improvements: z.array(z.object({ fix: z.string(), from: z.string(), measure: z.string(), before: z.string(), after: z.string(), status: z.enum(["verified", "measuring"]) })),
  }),
});
export type MetricsData = z.infer<typeof MetricsData>;

/**
 * The confidences a surveys.yaml evaluation states: the distilled model's (first line) and, when it escalated, the reference model's.
 * "Distilled model: 0.64, below the 0.80 threshold / Escalated to the reference model: 0.93" gives [0.64, 0.93].
 */
export function stageConfidences(conf: string): [number, number | null] {
  const lines = conf.split("\n");
  const first = (line?: string) => {
    const m = line?.match(/:\s*(\d\.\d\d)/);
    return m ? Number(m[1]) : null;
  };
  return [first(lines[0]) ?? 0, /^Escalated to the reference model/i.test(lines[1] ?? "") ? first(lines[1]) : null];
}

// ---------- Gold Cases and Playbooks (gold-cases.yaml). Shapes match packages/contracts (Gold Case Management block). ----------

/** YAML timestamps may arrive as Date objects with some parsers; keep them as ISO strings. */
const Stamp = z.preprocess((v) => (v instanceof Date ? v.toISOString() : v), z.string());
const GoldSignal = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("identity_verified") }),
  z.object({ kind: z.literal("case_opened") }),
  z.object({ kind: z.literal("customer_said"), any: z.array(z.string()).min(1) }),
  z.object({ kind: z.literal("agent_said"), any: z.array(z.string()).min(1) }),
  z.object({ kind: z.literal("agent_confirms") }),
]);
const Extras = { doneLabel: z.string().nullable().default(null), detail: z.string().nullable().default(null), articleId: z.string().nullable().default(null) };
const GoldBranch = z.object({ when: z.string(), then: z.string(), goldCaseIds: z.array(z.string()) });
const GoldStep = z.object({ id: z.string(), text: z.string(), kind: z.enum(["step", "decision"]), branches: z.array(GoldBranch), signal: GoldSignal, stpCandidate: z.boolean(), stpNote: z.string().nullable(), ...Extras });
const GoldCheck = z.object({ id: z.string(), text: z.string(), signal: GoldSignal, ...Extras });
const GoldDifference = z.object({ id: z.string(), topic: z.string(), stepId: z.string(), options: z.array(z.object({ goldCaseId: z.string(), sourceType: z.enum(["qa_interaction", "resolved_case", "authored_example"]), action: z.string() })) });
const VersionStatus = z.enum(["pending_review", "approved", "returned", "superseded", "withdrawn"]);
const Permission = z.enum(["gold_case.submit", "gold_case.review"]);
const Review = { submittedBy: z.string(), submittedAt: Stamp, assignedReviewer: z.string(), decidedBy: z.string().nullable(), decidedAt: Stamp.nullable(), decisionNote: z.string().nullable() };

export const GoldFile = z.object({
  staff: z.array(z.object({ id: z.string(), name: z.string(), role: z.string(), team: z.string(), permissions: z.array(Permission) })).min(1),
  teams: z.array(z.string()).min(1),
  taxonomy: z.array(z.object({ id: z.string(), label: z.string(), scenarios: z.array(z.object({ id: z.string(), label: z.string(), classification: z.string(), intents: z.array(z.string()).default([]), cues: z.array(z.string()).default([]), articleId: z.string().nullable().default(null), ticketCategories: z.array(z.string()).default([]) })) })),
  historicalTickets: z.array(z.object({ id: z.string(), customerId: z.string(), category: z.string(), opened: Stamp, closed: Stamp })),
  goldCases: z.array(
    z.object({
      id: z.string(),
      sourceType: z.enum(["qa_interaction", "resolved_case", "authored_example"]),
      sourceRef: z.string().nullable(),
      versions: z.array(
        z.object({
          version: z.number().int().positive(),
          status: VersionStatus,
          categoryId: z.string(),
          scenarioId: z.string(),
          title: z.string(),
          recommendedHandling: z.string(),
          appliesWhen: z.string(),
          exampleContent: z.string().nullable(),
          exampleFileName: z.string().nullable(),
          highlights: z.array(z.string()),
          reviewerNotes: z.string().nullable(),
          teamScope: z.array(z.string()),
          ...Review,
        }),
      ),
      withdrawal: z.object({ by: z.string(), at: Stamp, reason: z.string() }).optional(),
    }),
  ),
  playbooks: z.array(
    z.object({
      id: z.string(),
      versions: z.array(
        z.object({
          version: z.number().int().positive(),
          status: VersionStatus,
          categoryId: z.string(),
          scenarioId: z.string(),
          title: z.string(),
          goldCaseIds: z.array(z.string()),
          appliesWhen: z.string(),
          verify: z.array(GoldCheck),
          steps: z.array(GoldStep),
          escalateWhen: z.string(),
          closeWhen: z.string(),
          notice: z.string().nullable().default(null),
          teamScope: z.array(z.string()),
          resolvedDifferences: z.array(GoldDifference),
          ...Review,
        }),
      ),
    }),
  ),
  playbookDrafts: z.array(
    z.object({
      goldCaseIds: z.array(z.string()),
      confidence: z.number().min(0).max(1),
      draft: z.object({ categoryId: z.string(), scenarioId: z.string(), title: z.string(), goldCaseIds: z.array(z.string()), appliesWhen: z.string(), verify: z.array(GoldCheck), steps: z.array(GoldStep), escalateWhen: z.string(), closeWhen: z.string() }),
      differences: z.array(GoldDifference),
    }),
  ),
  knowledgeArticles: z.array(z.object({ id: z.string(), title: z.string(), version: z.number().int(), approvedAt: Stamp, owner: z.string(), summary: z.string(), points: z.array(z.string()), scenarioIds: z.array(z.string()) })),
  playbookDraftDefaults: z.object({ verifyIdentity: z.string(), escalateWhen: z.string(), closeWhen: z.string() }),
});
export type GoldFile = z.infer<typeof GoldFile>;

/** reminders.yaml: wording for the reminders Airis sends when the customer goes quiet, and for the auto-close. Never names the customer. */
export const RemindersFile = z.object({
  regular: z.array(z.string().min(1)).min(2),
  final: z.string().refine((t) => t.includes("{closeIn}"), "final must contain {closeIn}"),
  closed: z.string().min(1),
  closeLabel: z.string().min(1),
  surveyHeldReason: z.string().min(1),
  tag: z.string().refine((t) => ["{number}", "{of}", "{agent}"].every((p) => t.includes(p)), "tag must contain {number}, {of} and {agent}"),
});
export type RemindersFile = z.infer<typeof RemindersFile>;

/** The wording must not name a scenario customer (full name or any part of it). Returns the offending lines. */
export function reminderNameLeaks(r: RemindersFile, chats: ChatScenario[]): string[] {
  const names = chats.flatMap((c) => [c.customer.fullName, ...c.customer.fullName.split(/\s+/)]).filter((n) => n.length > 1).map((n) => n.toLowerCase());
  const lines = [...r.regular, r.final, r.closed, r.closeLabel, r.surveyHeldReason, r.tag];
  return lines.filter((l) => names.some((n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(l)));
}

const read = (f: string) => parse(readFileSync(join(DATA_DIR, f), "utf8"));

export function loadScenarios() {
  const chats = readdirSync(DATA_DIR)
    .filter((f) => f.startsWith("chat-") && f.endsWith(".yaml"))
    .sort()
    .map((f) => ChatScenario.parse(read(f)))
    .sort((a, b) => a.chatId.localeCompare(b.chatId));
  const reminders = RemindersFile.parse(read("reminders.yaml"));
  const leaks = reminderNameLeaks(reminders, chats);
  if (leaks.length) throw new Error(`reminders.yaml must not name a customer: ${leaks.join(" | ")}`);
  return {
    chats,
    reminders,
    surveys: SurveyFile.parse(read("surveys.yaml")),
    quality: QualityFile.parse(read("quality.yaml")),
    metrics: MetricsFile.parse(read("metrics.yaml")),
    metricsData: MetricsData.parse(read("metrics.yaml")),
    gold: GoldFile.parse(read("gold-cases.yaml")),
  };
}
