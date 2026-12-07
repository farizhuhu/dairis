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

const read = (f: string) => parse(readFileSync(join(DATA_DIR, f), "utf8"));

export function loadScenarios() {
  const chats = readdirSync(DATA_DIR)
    .filter((f) => f.startsWith("chat-") && f.endsWith(".yaml"))
    .sort()
    .map((f) => ChatScenario.parse(read(f)))
    .sort((a, b) => a.chatId.localeCompare(b.chatId));
  return {
    chats,
    surveys: SurveyFile.parse(read("surveys.yaml")),
    quality: QualityFile.parse(read("quality.yaml")),
    metrics: MetricsFile.parse(read("metrics.yaml")),
    metricsData: MetricsData.parse(read("metrics.yaml")),
  };
}
