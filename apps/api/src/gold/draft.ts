import type { GoldFile } from "@dairis/scenarios";
import type { PlaybookDifference } from "@dairis/contracts";
import type { PlaybookDraftInput, PlaybookDraftOut } from "../ai/types.js";

const MAX_STEPS = 10;
const CONFIDENCE_FALLBACK = 0.6;
const same = (a: string[], b: string[]) => a.length === b.length && new Set([...a, ...b]).size === a.length;
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * The Mock provider's answer to playbook_draft. The YAML fixture whose Gold Case id set matches wins; any other set gets a plain
 * checklist built from the cases' own handling lines at confidence 0.6, with no differences (docs/gold-cases.md section 6).
 */
export function mockPlaybookDraft(gold: GoldFile, input: PlaybookDraftInput): PlaybookDraftOut & { confidence: number } {
  const ids = input.goldCases.map((c) => c.id);
  const fixture = gold.playbookDrafts.find((f) => same(f.goldCaseIds, ids));
  if (fixture) return { draft: fixture.draft as PlaybookDraftOut["draft"], differences: fixture.differences as PlaybookDifference[], confidence: fixture.confidence };

  const seen = new Set<string>();
  const texts: string[] = [];
  for (const c of input.goldCases) {
    for (const line of lines(c.recommendedHandling)) {
      if (seen.has(key(line))) continue;
      seen.add(key(line));
      texts.push(line.slice(0, 200));
    }
  }
  const first = input.goldCases[0];
  const d = input.defaults;
  return {
    draft: {
      categoryId: input.categoryId,
      scenarioId: input.goldScenarioId,
      title: input.scenarioLabel,
      goldCaseIds: ids,
      appliesWhen: first?.appliesWhen ?? "",
      verify: [{ id: "v1", text: d.verifyIdentity, doneLabel: "Identity verified", detail: null, articleId: null, signal: { kind: "identity_verified" } }],
      steps: texts.slice(0, MAX_STEPS).map((text, i) => ({ id: `s${i + 1}`, text, kind: "step" as const, branches: [], doneLabel: null, detail: null, articleId: null, signal: { kind: "agent_confirms" as const }, stpCandidate: false, stpNote: null })),
      escalateWhen: d.escalateWhen,
      closeWhen: d.closeWhen,
      notice: null,
    },
    differences: [],
    confidence: CONFIDENCE_FALLBACK,
  };
}
