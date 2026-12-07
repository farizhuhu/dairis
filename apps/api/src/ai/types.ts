import { z } from "zod";
import { CaseCheck, Emotion, MessageCheck } from "@dairis/contracts";

/** Every Airis judgement is one of these tasks. survey_insight and evaluate are implemented in Phase 5. */
export const AIRIS_TASKS = ["handover_summary", "message_check", "abuse_detect", "emotion", "suggest_reply", "case_check", "survey_insight", "evaluate"] as const;
export type AirisTask = (typeof AIRIS_TASKS)[number];

export type AirisRoute = "distilled_only" | "reference_model" | "human_reviewer";

export interface AirisRunResult<T> {
  output: T;
  confidence: number;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costRm: number;
  latencyMs: number;
}

/** The one interface every provider (mock, openai, anthropic) implements. The key stays in the API process. */
export interface AirisModel {
  readonly provider: "mock" | "openai" | "anthropic";
  readonly model: string;
  run<T>(task: AirisTask, input: unknown, schema: z.ZodType<T>): Promise<AirisRunResult<T>>;
}

// ---- task inputs ----
export interface ScenarioInput {
  /** Scenario id (e.g. "nadia-roaming"), or null for a chat with no script. */
  scenarioId: string | null;
  /** Scenario step the chat is at. */
  step: number;
}
export interface MessageCheckInput extends ScenarioInput {
  text: string;
}
export interface AbuseInput extends ScenarioInput {
  text: string;
}

// ---- task outputs (zod; real providers validate against the same schemas) ----
export const HandoverOut = z.object({ path: z.string(), summary: z.string(), intent: z.string(), language: z.string() });
export type HandoverOut = z.infer<typeof HandoverOut>;
export const MessageCheckOut = MessageCheck;
export type MessageCheckOut = z.infer<typeof MessageCheckOut>;
export const AbuseOut = z.object({ abusive: z.boolean(), severity: z.enum(["none", "low", "high"]) });
export type AbuseOut = z.infer<typeof AbuseOut>;
export const EmotionOut = z.object({ emotion: Emotion });
export type EmotionOut = z.infer<typeof EmotionOut>;
export const SuggestOut = z.object({ reply: z.string() });
export type SuggestOut = z.infer<typeof SuggestOut>;
export const CaseCheckOut = CaseCheck.extend({ verdict: z.string(), tone: z.string() });
export type CaseCheckOut = z.infer<typeof CaseCheckOut>;
