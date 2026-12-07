import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { schema as tables } from "@dairis/db";
import type { ChatScenario, SurveyFile } from "@dairis/scenarios";
import { writeAudit } from "../audit/index.js";
import type { AppEnv, Db } from "../context.js";
import { runWithEscalation } from "./escalation.js";
import { MockAirisModel } from "./mock.js";
import type { AirisModel, AirisRoute, AirisTask } from "./types.js";

export const DEFAULT_THRESHOLD = 0.8;

export interface Models {
  primary: AirisModel;
  reference: AirisModel;
}

/** Chooses the provider from AI_PROVIDER. Only mock exists in this phase; real adapters are Phase 7 and never touch the network here. */
export function createModels(env: AppEnv, scenarios: ChatScenario[], surveys?: SurveyFile): Models {
  const name = (env.AI_PROVIDER ?? "mock").toLowerCase();
  if (name === "mock") {
    return {
      primary: new MockAirisModel({ scenarios, surveys, model: "mock-airis-1" }),
      reference: new MockAirisModel({ scenarios, surveys, model: "mock-airis-ref-1", confidenceBoost: 0.02 }),
    };
  }
  if (name === "openai" || name === "anthropic") throw new Error(`AI provider "${name}" is not configured. Only "mock" is available until Phase 7; set AI_PROVIDER=mock.`);
  throw new Error(`Unknown AI_PROVIDER "${env.AI_PROVIDER}". Use "mock".`);
}

export interface RunMeta {
  chatId?: string;
  evaluationId?: string;
  actor?: string;
}

export interface AiOutcome<T> {
  output: T;
  confidence: number;
  model: string;
  route: AirisRoute;
  /** Every model call made, in order (the escalation ladder), as metered. */
  calls: Array<{ provider: AirisModel["provider"]; model: string; confidence: number; tokensIn: number; tokensOut: number; costRm: number }>;
}

/** Runs tasks with escalation and meters every call: one ai_usage row and one audit_events row per model call. */
export class AiService {
  constructor(
    private db: Db,
    private models: Models,
    readonly threshold: number,
  ) {}

  get provider() {
    return this.models.primary.provider;
  }

  async run<T>(task: AirisTask, input: unknown, schema: z.ZodType<T>, meta: RunMeta = {}): Promise<AiOutcome<T>> {
    const out = await runWithEscalation(this.models.primary, this.models.reference, task, input, schema, this.threshold);
    const at = new Date().toISOString();
    for (const c of out.calls) {
      this.db
        .insert(tables.aiUsage)
        .values({ id: `use-${randomUUID()}`, evaluationId: meta.evaluationId ?? null, task, provider: c.model.provider, model: c.result.model, tokensIn: c.result.tokensIn, tokensOut: c.result.tokensOut, transcriptionMin: 0, costRm: c.result.costRm, at })
        .run();
      writeAudit(this.db, {
        actor: meta.actor ?? "airis",
        action: "ai.call",
        target: meta.chatId ?? meta.evaluationId ?? null,
        payload: { task, provider: c.model.provider, model: c.result.model, confidence: c.result.confidence, tokensIn: c.result.tokensIn, tokensOut: c.result.tokensOut, costRm: c.result.costRm, latencyMs: c.result.latencyMs, route: c === out.calls.at(-1) ? out.route : "escalated" },
      });
    }
    return {
      output: out.result.output,
      confidence: out.result.confidence,
      model: out.result.model,
      route: out.route,
      calls: out.calls.map((c) => ({ provider: c.model.provider, model: c.result.model, confidence: c.result.confidence, tokensIn: c.result.tokensIn, tokensOut: c.result.tokensOut, costRm: c.result.costRm })),
    };
  }
}

export function thresholdFrom(env: AppEnv): number {
  const n = Number(env.AI_CONFIDENCE_THRESHOLD ?? DEFAULT_THRESHOLD);
  return Number.isFinite(n) && n > 0 && n <= 1 ? n : DEFAULT_THRESHOLD;
}
