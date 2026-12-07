import type { ChatScenario } from "@dairis/scenarios";
import type { z } from "zod";
import type { CloseChat } from "@dairis/contracts";

type Step = ChatScenario["steps"][number];
type Reason = z.infer<typeof CloseChat>["reason"];

/** Pure helpers over the scenario YAML. The step engine, the mock provider and the panel all read scripts through these. */
export const airisOf = (step: Step | undefined) => (step?.airis ?? {}) as Record<string, unknown>;
export const expectedReplies = (sc: ChatScenario, i: number) => sc.steps[i]?.customerReplies?.length ?? 0;
export const lastStepIndex = (sc: ChatScenario) => sc.steps.length - 1;

const POLICY_TAG = /Respectful Warning \d of 2|Polite Closure/i;
/** Warning and closure steps are run by the abuse policy, never by the automatic step timer. */
export const isPolicyStep = (step: Step | undefined) => !!step && step.trigger === "airis_auto" && (step.messages ?? []).some((m) => POLICY_TAG.test(m.tag ?? ""));

export function findTaggedStep(sc: ChatScenario, re: RegExp): { idx: number; text: string; tag: string } | null {
  for (let i = 0; i < sc.steps.length; i++) {
    const m = (sc.steps[i].messages ?? []).find((x) => x.from === "airis" && re.test(x.tag ?? ""));
    if (m) return { idx: i, text: m.text, tag: m.tag ?? "" };
  }
  return null;
}

/** First step that holds a scripted block (original draft + rewrite). */
export function scriptedBlock(sc: ChatScenario): { original: string; rewrite: string } | null {
  for (const s of sc.steps) {
    const b = airisOf(s).block;
    if (Array.isArray(b) && b.length >= 2) return { original: String(b[0]), rewrite: String(b[1]) };
  }
  return null;
}

export const hasBlock = (step: Step | undefined) => Array.isArray(airisOf(step).block);

/**
 * The step the agent reaches by sending a passing message after step s: the next agent_action step that carries
 * an agent message. A block step in between is skipped (the agent wrote something acceptable instead of the draft).
 */
export function nextAgentMessageStep(sc: ChatScenario, s: number): { idx: number; tag: string } | null {
  for (let i = s + 1; i < sc.steps.length; i++) {
    const st = sc.steps[i];
    if (st.trigger !== "agent_action") return null;
    const m = (st.messages ?? []).find((x) => x.from === "agent");
    if (m) return { idx: i, tag: m.tag ?? "Passed By Airis" };
    if (!hasBlock(st)) return null;
  }
  return null;
}

export function splitPair(s: unknown): [string, string] | null {
  if (typeof s !== "string") return null;
  const i = s.indexOf("|");
  return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i + 1)];
}

/** "Roaming activation|91" -> name and 0.91. */
export function parseScen(s: unknown): { name: string; confidence: number } | null {
  const p = splitPair(s);
  return p ? { name: p[0], confidence: Math.min(1, Math.max(0, Number(p[1]) / 100 || 0)) } : null;
}

export function parseHandover(text: string) {
  const get = (k: string) => text.split("\n").find((l) => l.startsWith(`${k}:`))?.slice(k.length + 1).trim() ?? "";
  return { path: get("Path"), summary: get("Summary"), intent: get("Intent"), language: get("Language") };
}

/** The ticket draft sits on the step with airis.ticket (the close step). */
export function ticketStepIndex(sc: ChatScenario): number {
  const i = sc.steps.findIndex((s) => typeof airisOf(s).ticket === "string");
  return i < 0 ? lastStepIndex(sc) : i;
}

export function parseTicketDraft(sc: ChatScenario) {
  const text = String(airisOf(sc.steps[ticketStepIndex(sc)]).ticket ?? "");
  const line = (k: string) => text.split("\n").find((l) => l.startsWith(`${k}:`))?.slice(k.length + 1).trim() ?? "";
  const ids = line("Case").match(/DEMO-\d{6}/g) ?? [];
  const incident = text.match(/INC-\d{4}-\d{4}/)?.[0] ?? sc.steps.map((s) => JSON.stringify(airisOf(s).abuse ?? "")).join(" ").match(/INC-\d{4}-\d{4}/)?.[0] ?? null;
  return { text, ticketId: ids[0] ?? null, linkedTicket: ids[1] ?? null, category: line("Category") || null, closeReasonLine: line("Close reason"), incidentId: incident };
}

/** The close reason the scenario's ticket draft names, so the agent's Close Chat can pre-select it. */
export function suggestedCloseReason(sc: ChatScenario): Reason | null {
  const line = parseTicketDraft(sc).closeReasonLine;
  if (/abuse/i.test(line)) return "abuse_policy";
  if (/technician/i.test(line)) return "pending_technician";
  if (/delivery/i.test(line)) return "pending_delivery";
  if (/resolved/i.test(line)) return "resolved";
  return null;
}

export const DEFAULTS = {
  verifyQuestion: "To protect your account I need three quick checks: date of birth, last 4 digits of your NRIC and billing postcode.",
  verifyTag: "Airis To Customer · Verify Identity, Sent For Chiew",
  warning1: "Please keep our conversation respectful so we can sort this out together. This is a first reminder.",
  warning2: "I do need our conversation to stay respectful. This is a final reminder: if the abusive language continues, this chat will be closed.",
  closure: "We are closing this chat now under our respectful communication policy. You are welcome to contact us again at any time.",
  support: "Your supervisor has been alerted and can join this chat. Airis is handling the warnings, so you do not need to reply to abusive messages.",
  rewrite: "I can’t promise that, but I can explain exactly what will be charged before you agree.",
} as const;
