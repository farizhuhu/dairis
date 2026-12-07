import type { z } from "zod";
import type { AirisModel, AirisRoute, AirisRunResult, AirisTask } from "./types.js";

export interface EscalationOutcome<T> {
  /** The result the caller should use (the last one made). */
  result: AirisRunResult<T>;
  route: AirisRoute;
  /** Every model call made, in order, so each can be metered. */
  calls: Array<{ model: AirisModel; result: AirisRunResult<T> }>;
}

/**
 * Escalation routing. Below the threshold the task re-runs on the reference model;
 * still below, it is marked for a human reviewer (the review queue, Phase 5).
 */
export async function runWithEscalation<T>(
  primary: AirisModel,
  reference: AirisModel,
  task: AirisTask,
  input: unknown,
  schema: z.ZodType<T>,
  threshold: number,
): Promise<EscalationOutcome<T>> {
  const calls: EscalationOutcome<T>["calls"] = [];
  const first = await primary.run(task, input, schema);
  calls.push({ model: primary, result: first });
  if (first.confidence >= threshold) return { result: first, route: "distilled_only", calls };
  const second = await reference.run(task, input, schema);
  calls.push({ model: reference, result: second });
  if (second.confidence >= threshold) return { result: second, route: "reference_model", calls };
  return { result: second, route: "human_reviewer", calls };
}
