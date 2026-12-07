import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { schema as tables } from "@dairis/db";
import type { ChatScenario, GoldFile, SurveyFile } from "@dairis/scenarios";
import { writeAudit } from "../audit/index.js";
import type { AppEnv, Db } from "../context.js";
import { runWithEscalation } from "./escalation.js";
import { AnthropicAirisModel, ANTHROPIC_DEFAULT_BASE_URL, ANTHROPIC_DEFAULT_MODEL, ANTHROPIC_DEFAULT_REFERENCE_MODEL } from "./anthropic.js";
import { MockAirisModel } from "./mock.js";
import { OpenAiAirisModel, OPENAI_DEFAULT_BASE_URL, OPENAI_DEFAULT_MODEL, OPENAI_DEFAULT_REFERENCE_MODEL } from "./openai.js";
import { setUsdToMyr } from "./prices.js";
import type { AirisModel, AirisRoute, AirisTask } from "./types.js";

export const DEFAULT_THRESHOLD = 0.8;

/** What was asked for, what is running, and why they differ. Never holds key material. */
export interface ProviderInfo {
  requested: string;
  /** The provider actually in use: mock, openai or anthropic. */
  active: AirisModel["provider"];
  /** False when a real provider was requested but could not be set up (its key is missing). */
  ready: boolean;
  note?: string;
}

export interface Models {
  primary: AirisModel;
  reference: AirisModel;
  info?: ProviderInfo;
}

const nonEmpty = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

/** Free-text mode: typed replies are checked as written and the model plays the customer. Off unless FREE_TEXT_MODE=true. */
export const freeTextOn = (env: AppEnv) => String(env.FREE_TEXT_MODE ?? "").toLowerCase() === "true";

/**
 * Chooses the provider from AI_PROVIDER: mock (default, offline), anthropic or openai.
 * A real provider without its key does not stop the API: it falls back to mock, logs one warning (never any key text)
 * and says so in GET /v1/meta. An unknown AI_PROVIDER is still a configuration error.
 */
export function createModels(env: AppEnv, scenarios: ChatScenario[], surveys?: SurveyFile, gold?: GoldFile): Models {
  const requested = (env.AI_PROVIDER ?? "mock").trim().toLowerCase() || "mock";
  setUsdToMyr(env.USD_TO_MYR);
  const mock = (info: ProviderInfo): Models => ({
    primary: new MockAirisModel({ scenarios, surveys, gold, model: "mock-airis-1" }),
    reference: new MockAirisModel({ scenarios, surveys, gold, model: "mock-airis-ref-1", confidenceBoost: 0.02 }),
    info,
  });
  if (requested === "mock") return mock({ requested, active: "mock", ready: true });
  if (requested !== "openai" && requested !== "anthropic") throw new Error(`Unknown AI_PROVIDER "${env.AI_PROVIDER}". Use "mock", "anthropic" or "openai".`);

  const keyName = requested === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
  const apiKey = nonEmpty(requested === "anthropic" ? env.ANTHROPIC_API_KEY : env.OPENAI_API_KEY);
  if (!apiKey) {
    const note = `AI_PROVIDER=${requested} was requested but ${keyName} is not set, so Airis is using the Mock provider.`;
    console.warn(`[airis] ${note}`);
    return mock({ requested, active: "mock", ready: false, note });
  }
  const timeoutMs = Number(env.AI_TIMEOUT_MS) > 0 ? Number(env.AI_TIMEOUT_MS) : undefined;
  const retryDelayMs = env.AI_RETRY_DELAY_MS !== undefined && env.AI_RETRY_DELAY_MS !== "" && Number(env.AI_RETRY_DELAY_MS) >= 0 ? Number(env.AI_RETRY_DELAY_MS) : undefined;
  if (requested === "anthropic") {
    const base = { apiKey, baseUrl: nonEmpty(env.ANTHROPIC_BASE_URL) ?? ANTHROPIC_DEFAULT_BASE_URL, timeoutMs, retryDelayMs, effort: env.ANTHROPIC_EFFORT };
    return {
      primary: new AnthropicAirisModel({ ...base, model: nonEmpty(env.ANTHROPIC_MODEL) ?? ANTHROPIC_DEFAULT_MODEL }),
      reference: new AnthropicAirisModel({ ...base, model: nonEmpty(env.ANTHROPIC_REFERENCE_MODEL) ?? ANTHROPIC_DEFAULT_REFERENCE_MODEL }),
      info: { requested, active: "anthropic", ready: true },
    };
  }
  const base = { apiKey, baseUrl: nonEmpty(env.OPENAI_BASE_URL) ?? OPENAI_DEFAULT_BASE_URL, timeoutMs, retryDelayMs };
  return {
    primary: new OpenAiAirisModel({ ...base, model: nonEmpty(env.OPENAI_MODEL) ?? OPENAI_DEFAULT_MODEL }),
    reference: new OpenAiAirisModel({ ...base, model: nonEmpty(env.OPENAI_REFERENCE_MODEL) ?? OPENAI_DEFAULT_REFERENCE_MODEL }),
    info: { requested, active: "openai", ready: true },
  };
}

export interface RunMeta {
  chatId?: string;
  evaluationId?: string;
  actor?: string;
  /** LM3: the estimated size of the full chat history in tokens (4 characters per token), stored beside the tokens actually sent. */
  fullHistoryTokensEst?: number;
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

  get info(): ProviderInfo {
    return this.models.info ?? { requested: this.provider, active: this.provider, ready: true };
  }

  /** LM4: a result served from the cache. No model call: one ai_usage row with cache_hit and no tokens, and audit ai.cache_hit. */
  recordCacheHit(task: AirisTask, meta: RunMeta & { version: number }) {
    this.db.insert(tables.aiUsage).values({ id: `use-${randomUUID()}`, evaluationId: null, task, provider: this.provider, model: this.models.primary.model, tokensIn: 0, tokensOut: 0, transcriptionMin: 0, costRm: 0, at: new Date().toISOString(), chatId: meta.chatId ?? null, tokensCached: 0, fullHistoryTokensEst: meta.fullHistoryTokensEst ?? null, cacheHit: true }).run();
    writeAudit(this.db, { actor: meta.actor ?? "airis", action: "ai.cache_hit", target: meta.chatId ?? null, payload: { task, version: meta.version } });
  }

  async run<T>(task: AirisTask, input: unknown, schema: z.ZodType<T>, meta: RunMeta = {}): Promise<AiOutcome<T>> {
    const out = await runWithEscalation(this.models.primary, this.models.reference, task, input, schema, this.threshold);
    const at = new Date().toISOString();
    for (const c of out.calls) {
      this.db
        .insert(tables.aiUsage)
        .values({ id: `use-${randomUUID()}`, evaluationId: meta.evaluationId ?? null, task, provider: c.model.provider, model: c.result.model, tokensIn: c.result.tokensIn, tokensOut: c.result.tokensOut, transcriptionMin: 0, costRm: c.result.costRm, at, chatId: meta.chatId ?? null, tokensCached: c.result.tokensCached ?? 0, fullHistoryTokensEst: meta.fullHistoryTokensEst ?? null, cacheHit: false })
        .run();
      writeAudit(this.db, {
        actor: meta.actor ?? "airis",
        action: "ai.call",
        target: meta.chatId ?? meta.evaluationId ?? null,
        payload: { task, provider: c.model.provider, model: c.result.model, confidence: c.result.confidence, tokensIn: c.result.tokensIn, tokensOut: c.result.tokensOut, ...(c.result.tokensCached ? { tokensCached: c.result.tokensCached } : {}), costRm: c.result.costRm, latencyMs: c.result.latencyMs, ...(c.result.note ? { note: c.result.note } : {}), route: c === out.calls.at(-1) ? out.route : "escalated" },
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
