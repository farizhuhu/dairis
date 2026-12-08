import { schema } from "@dairis/db";
import { NextStepDetails, NextStepFlag } from "@dairis/contracts";
import { nextStepMissing } from "@dairis/scenarios";
import type { AppContext } from "../context.js";
import { firstNameOf } from "../caira/index.js";
import { judge } from "../replies/rules.js";
import { isLiveScenarioId } from "../live/world.js";
import { scenarioOf } from "./panel.js";
import { stateOf } from "./state.js";

/** No Next Step (docs/next-step-audit-trail.md section 1). The rule itself is pure and lives with the scenario data it reads. */
export { nextStepMissing };

export const NEXT_STEP_SETTING = "nextStepCheck";
/** Advise returns the flag only for a draft this long, so it does not flash while the agent starts typing. */
export const ADVISE_MIN_LENGTH = 40;

const isOff = (v: string | undefined) => String(v ?? "").trim().toLowerCase() === "off";

/** The default of the setting: true, or false when NEXT_STEP_CHECK=off (unit tests and the older e2e stacks). */
export const nextStepDefault = (env: AppContext["env"]) => !isOff(env.NEXT_STEP_CHECK);

/** The setting: the stored value, else the default. */
export function nextStepEnabled(ctx: Pick<AppContext, "db" | "env">): boolean {
  const row = ctx.db.select().from(schema.settings).all().find((r) => r.key === NEXT_STEP_SETTING);
  return row ? row.value === "true" : nextStepDefault(ctx.env);
}

/** The chat's current step's `nextStep`, if the scenario gives one. */
export const stepNextStep = (ctx: AppContext, chat: { scenarioId: string; step: number }) => scenarioOf(ctx, chat)?.steps.find((s) => s.step === chat.step)?.nextStep ?? null;

/**
 * Live (Sutera Pay): the check runs only once the customer's identity is verified, and only until a sent reply has covered the next step
 * (state.nextStepGiven), so the agent is not flagged on every message of a long chat. A Simulator chat is always checked, as before.
 */
export function nextStepDue(ctx: AppContext, chat: { scenarioId: string; verified?: boolean; state?: string }): boolean {
  if (!isLiveScenarioId(ctx, chat.scenarioId)) return true;
  return !!chat.verified && !(chat.state && stateOf({ state: chat.state }).nextStepGiven);
}

/** The flag for a draft, or null. Runs only when the setting is on, the step has `nextStep`, the draft is not greeting-only or a waiting note, and the rule finds something missing. */
export function nextStepFlag(ctx: AppContext, chat: { scenarioId: string; step: number; customerId: string; verified?: boolean; state?: string }, text: string): NextStepFlag | null {
  if (!nextStepEnabled(ctx) || !nextStepDue(ctx, chat)) return null;
  const ns = stepNextStep(ctx, chat);
  if (!ns) return null;
  if (judge(ctx, chat.customerId, text).kind !== "reply") return null;
  if (!nextStepMissing(text, ns)) return null;
  const { rule, copy } = ctx.scenarios.nextStep;
  return NextStepFlag.parse({ title: copy.title, text: copy.text, rule, canFindDetails: true, caption: copy.caption.replace("{rule}", rule.label).replace("{version}", String(rule.version)) });
}

/** The flag with the customer's masked first name filled in. */
export function nextStepFlagFor(ctx: AppContext, chat: { scenarioId: string; step: number; customerId: string; verified?: boolean; state?: string }, text: string, nameMasked: string): NextStepFlag | null {
  const flag = nextStepFlag(ctx, chat, text);
  return flag ? { ...flag, text: flag.text.replaceAll("{customer}", firstNameOf(nameMasked)) } : null;
}

/** The verified details of the current step (the scenario's simulated case data). */
export function nextStepDetails(ctx: AppContext, chat: { scenarioId: string; step: number }): NextStepDetails | null {
  const v = stepNextStep(ctx, chat)?.verified;
  return v ? NextStepDetails.parse(v) : null;
}
