import type { z } from "zod";
import type { ChatScenario } from "@dairis/scenarios";
import { caseCheckFromScenario } from "../airis/caseCheck.js";
import { airisOf, DEFAULTS, parseHandover, scriptedBlock } from "../airis/scripts.js";
import { costRm } from "./prices.js";
import type { AbuseInput, AirisModel, AirisRunResult, AirisTask, MessageCheckInput, ScenarioInput } from "./types.js";

/** Unconfirmed-promise phrases the demo policy blocks. */
const PROMISE = /\b(guarantee[ds]?|promise[ds]?|100\s?%)|won[’']?t pay anything|will not pay anything/i;
const ABUSE_MARKER = "[abusive language removed]";
const ABUSE_WORDS = /\b(idiots?|stupid|useless|morons?|shut up)\b/i;

/** Fixed prompt overhead per task, so token counts look like a real system prompt plus the input. */
const PROMPT_TOKENS: Record<AirisTask, number> = { handover_summary: 180, message_check: 320, abuse_detect: 150, emotion: 140, suggest_reply: 260, case_check: 380, survey_insight: 240, evaluate: 520 };

const norm = (s: string) => s.replace(/[’']/g, "'").replace(/\s+/g, " ").trim().toLowerCase();

export interface MockOptions {
  scenarios: ChatScenario[];
  model?: string;
  /** Added to every confidence (the reference mock is slightly more confident). */
  confidenceBoost?: number;
}

/**
 * Mock provider: returns the scripted answer for the chat's scenario step. Pure and deterministic:
 * the same task and input give the same output, tokens, cost and latency every run. No network.
 */
export class MockAirisModel implements AirisModel {
  readonly provider = "mock" as const;
  readonly model: string;
  private boost: number;
  private scenarios: ChatScenario[];

  constructor(opts: MockOptions) {
    this.scenarios = opts.scenarios;
    this.model = opts.model ?? "mock-airis-1";
    this.boost = opts.confidenceBoost ?? 0;
  }

  private scenario(input: ScenarioInput | undefined) {
    return this.scenarios.find((s) => s.id === input?.scenarioId);
  }

  async run<T>(task: AirisTask, input: unknown, schema: z.ZodType<T>): Promise<AirisRunResult<T>> {
    const { output, confidence } = this.answer(task, input);
    const parsed = schema.parse(output);
    const tokensIn = PROMPT_TOKENS[task] + Math.ceil(JSON.stringify(input ?? null).length / 4);
    const tokensOut = 12 + Math.ceil(JSON.stringify(parsed).length / 4);
    return {
      output: parsed,
      confidence: Math.min(1, Math.round((confidence + this.boost) * 100) / 100),
      model: this.model,
      tokensIn,
      tokensOut,
      costRm: costRm(this.model, tokensIn, tokensOut),
      latencyMs: 35 + Math.round((tokensIn + tokensOut) / 10),
    };
  }

  private answer(task: AirisTask, input: unknown): { output: unknown; confidence: number } {
    const i = (input ?? {}) as ScenarioInput;
    const sc = this.scenario(i);
    switch (task) {
      case "handover_summary":
        return { output: sc ? parseHandover(sc.handoverSummary) : { path: "", summary: "", intent: "", language: "English" }, confidence: 0.97 };
      case "message_check": {
        const text = (input as MessageCheckInput).text ?? "";
        const block = sc ? scriptedBlock(sc) : null;
        const blocked = (block && norm(block.original) === norm(text)) || PROMISE.test(text);
        if (!blocked) return { output: { result: "passed" }, confidence: 0.98 };
        return { output: { result: "blocked", reason: "unconfirmed_promise", rewrite: block?.rewrite ?? DEFAULTS.rewrite }, confidence: 0.96 };
      }
      case "abuse_detect": {
        const text = (input as AbuseInput).text ?? "";
        const abusive = text.includes(ABUSE_MARKER) || ABUSE_WORDS.test(text);
        return { output: { abusive, severity: abusive ? (text.includes(ABUSE_MARKER) ? "high" : "low") : "none" }, confidence: 0.95 };
      }
      case "emotion": {
        let emotion = "Calm";
        if (sc) for (let s = i.step; s >= 0; s--) if (typeof airisOf(sc.steps[s]).emotion === "string") { emotion = airisOf(sc.steps[s]).emotion as string; break; }
        return { output: { emotion }, confidence: 0.92 };
      }
      case "suggest_reply": {
        const st = sc?.steps[i.step];
        return { output: { reply: String(airisOf(st).sug ?? st?.agentDraft ?? "") }, confidence: 0.9 };
      }
      case "case_check": {
        if (!sc) return { output: { action: "new", reasons: ["No earlier contacts"], confidence: 0.8, verdict: "New Case", tone: "ok" }, confidence: 0.8 };
        const c = caseCheckFromScenario(sc);
        return { output: c, confidence: c.confidence };
      }
      default:
        throw new Error(`The ${task} task is added in Phase 5; the mock provider does not implement it yet.`);
    }
  }
}
