import { schema } from "@dairis/db";
import { eq } from "drizzle-orm";
import { replyListsOf, isGreetingOnly, isWaitingNote, detectException, topicChanged, mergeParts, holdDue, missingQuestions, nameWords, type HoldPart } from "@dairis/scenarios";
import type { AppContext } from "../context.js";
import { readReplySettings } from "./settings.js";

/**
 * The reply rules (docs/reply-consolidation.md section 2). The pure functions live in packages/scenarios (replyRules.ts) so the
 * scenario loader can apply the same rules to Airis texts; everything the API uses comes through this one module, with the
 * phrase lists from whatsapp-cost.yaml and the exception patterns from Settings. No model call, ever.
 */
export { mergeParts, holdDue, missingQuestions, topicChanged, isGreetingOnly, isWaitingNote, detectException, nameWords, type HoldPart };

export const listsOf = (ctx: Pick<AppContext, "scenarios">) => replyListsOf(ctx.scenarios.waCost);

/** The customer's name words (stripped before judging a reply), from the stored full name. Never leaves this module. */
export function customerNames(ctx: Pick<AppContext, "db">, customerId: string): string[] {
  return nameWords(ctx.db.select({ n: schema.customers.nameFull }).from(schema.customers).where(eq(schema.customers.id, customerId)).get()?.n);
}

export type Judgement = { kind: "greeting_only" | "waiting_note" | "reply"; exception: ReturnType<typeof detectException> };

/** What kind of reply a text is, and whether a text exception applies. */
export function judge(ctx: Pick<AppContext, "db" | "scenarios" | "env">, customerId: string, text: string): Judgement {
  const names = customerNames(ctx, customerId);
  const lists = listsOf(ctx);
  const s = readReplySettings(ctx);
  const kind = isGreetingOnly(text, names, lists) ? "greeting_only" : isWaitingNote(text, names, lists) ? "waiting_note" : "reply";
  return { kind, exception: detectException(text, s.exceptions) };
}
