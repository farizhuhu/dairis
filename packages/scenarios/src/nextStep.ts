import { z } from "zod";
import { wholeWord } from "./articulator.js";

/** The No Next Step rule (docs/next-step-audit-trail.md section 1). Pure: text and the step's `nextStep` in, true or false out. */

/** A scenario step's `nextStep`: what a reply must mention, the presenter's incomplete draft, and the verified details that complete it. */
export const StepNextStep = z.object({
  /** Every group must match at least one term (case-insensitive, whole words). */
  mustMention: z.array(z.array(z.string().min(1)).min(1)).min(1),
  demoDraft: z.string().min(1),
  verified: z.object({ label: z.string().min(1), text: z.string().min(1), source: z.string().min(1), insert: z.string().min(1) }),
});
export type StepNextStep = z.infer<typeof StepNextStep>;

/** next-step.yaml. */
export const NextStepFile = z.object({
  rule: z.object({ id: z.string().min(1), version: z.number().int().min(1), label: z.string().min(1) }),
  copy: z.object({
    title: z.string(),
    text: z.string().refine((t) => t.includes("{customer}"), "text must contain {customer}"),
    find: z.string(),
    add: z.string(),
    sendAnyway: z.string(),
    verifiedTitle: z.string(),
    passed: z.string(),
    caption: z.string(),
  }),
});
export type NextStepFile = z.infer<typeof NextStepFile>;

/** audit-trail.yaml. */
export const AuditTrailTone = z.enum(["ok", "warn", "stop", "info"]);
export const AuditTrailFile = z.object({
  actions: z.record(
    z.object({
      decision: z.string().min(1),
      outcome: z.string().min(1),
      tone: AuditTrailTone,
      /** By the row's stored result (or, for articulator.version_used, its style). A variant may also rename the decision. */
      byResult: z.record(z.object({ decision: z.string().min(1).optional(), outcome: z.string().min(1), tone: AuditTrailTone })).optional(),
    }),
  ),
});
export type AuditTrailFile = z.infer<typeof AuditTrailFile>;

/** True when some mustMention group has no match in the text. */
export function nextStepMissing(text: string, nextStep: Pick<StepNextStep, "mustMention">): boolean {
  return nextStep.mustMention.some((group) => !group.some((term) => wholeWord(term).test(text)));
}
