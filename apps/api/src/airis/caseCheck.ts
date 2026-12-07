import type { z } from "zod";
import type { CaseAction, CaseCheck } from "@dairis/contracts";
import type { ChatScenario } from "@dairis/scenarios";

type Action = z.infer<typeof CaseAction>;
type Check = z.infer<typeof CaseCheck> & { verdict: string; tone: string };

const actionFor = (verdict: string): Action => (/reopen/i.test(verdict) ? "reopen" : /follow/i.test(verdict) ? "follow_up" : "new");

/**
 * Phase 2: reads the case check from the scenario YAML. Phase 4 moves this behind the AI provider.
 * Reasons are the "Why" and "Action" lines; confidence comes from "Confidence: 94%".
 */
export function caseCheckFromScenario(sc: ChatScenario): Check {
  const lines = sc.caseCheck.explanation.split("\n").map((l) => l.trim());
  const reasons = lines.filter((l) => /^(Why|Action):/i.test(l)).map((l) => l.replace(/^[A-Za-z]+:\s*/, ""));
  const pct = Number(sc.caseCheck.explanation.match(/Confidence:\s*(\d+(?:\.\d+)?)\s*%/i)?.[1] ?? 0);
  const linkedTicket = lines.find((l) => /^Verdict:/i.test(l))?.match(/DEMO-\d{6}/)?.[0];
  return { action: actionFor(sc.caseCheck.verdict), ...(linkedTicket ? { linkedTicket } : {}), reasons, confidence: pct / 100, verdict: sc.caseCheck.verdict, tone: sc.caseCheck.tone };
}
