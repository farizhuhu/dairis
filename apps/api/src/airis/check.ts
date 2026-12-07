import type { z } from "zod";
import type { MessageCheck } from "@dairis/contracts";
import { MessageCheckOut } from "../ai/types.js";
import type { AppContext } from "../context.js";
import { scenarioOf } from "./panel.js";

/**
 * Airis' check of an agent draft before it reaches the customer, through the AI provider (one metered call).
 * Blocked means an unconfirmed promise; the rewrite comes from the scenario script on the Mock provider.
 */
export async function checkMessage(ctx: AppContext, chat: { id: string; scenarioId: string; step: number }, text: string): Promise<z.infer<typeof MessageCheck> & { confidence: number }> {
  const sc = scenarioOf(ctx, chat);
  const run = await ctx.ai.run("message_check", { scenarioId: sc?.id ?? null, step: chat.step, text }, MessageCheckOut, { chatId: chat.id });
  return { ...run.output, confidence: run.confidence };
}
