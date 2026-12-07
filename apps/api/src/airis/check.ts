import type { z } from "zod";
import type { MessageCheck } from "@dairis/contracts";

/**
 * Seam for Airis' check of an agent draft before it reaches the customer.
 * Phase 2: always passes. Phase 4 replaces the body with the AI provider (blocked promise + rewrite).
 */
export async function checkMessage(_chat: { id: string; customerId: string; agentId: string | null }, _text: string): Promise<z.infer<typeof MessageCheck>> {
  return { result: "passed" };
}
