import type { z } from "zod";
import type { PlaybookBranch, PlaybookContent, PlaybookDifference, PlaybookDraftResponse, PlaybookSignal, PlaybookStep } from "@dairis/contracts";

/** The editor's working copy. Branch "when" may be empty until the reviewer fills it in (the API rejects an empty one). */
export type EditStep = Omit<PlaybookStep, "branches"> & { branches: (Omit<z.infer<typeof PlaybookBranch>, "when"> & { when: string })[] };
export type EditCheck = { id: string; text: string; signal: PlaybookSignal; doneLabel: string | null; detail: string | null; articleId: string | null };
export type EditorState = {
  categoryId: string; scenarioId: string; title: string; goldCaseIds: string[]; appliesWhen: string;
  verify: EditCheck[]; steps: EditStep[]; escalateWhen: string; closeWhen: string; notice: string; teamScope: string[];
};

export const emptyEditor = (teamScope: string[] = []): EditorState => ({ categoryId: "", scenarioId: "", title: "", goldCaseIds: [], appliesWhen: "", verify: [], steps: [], escalateWhen: "", closeWhen: "", notice: "", teamScope });

let counter = 0;
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const newStep = (kind: "step" | "decision" = "step"): EditStep => ({
  id: newId("s"), text: "", kind, signal: { kind: "agent_confirms" }, stpCandidate: false, stpNote: null, doneLabel: null, detail: null, articleId: null,
  branches: kind === "decision" ? [{ when: "", then: "", goldCaseIds: [] }, { when: "", then: "", goldCaseIds: [] }] : [],
});
export const newCheck = (): EditCheck => ({ id: newId("v"), text: "", signal: { kind: "agent_confirms" }, doneLabel: null, detail: null, articleId: null });

export function move<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return list;
  const next = list.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}
export const removeAt = <T,>(list: T[], index: number): T[] => list.filter((_, i) => i !== index);
export const replaceAt = <T,>(list: T[], index: number, item: T): T[] => list.map((x, i) => (i === index ? item : x));

/** Changing the kind of a step keeps its text; a decision gets two empty paths, a step gets none. */
export function setStepKind(s: EditStep, kind: "step" | "decision"): EditStep {
  if (s.kind === kind) return s;
  return { ...s, kind, branches: kind === "decision" ? [{ when: "", then: "", goldCaseIds: [] }, { when: "", then: "", goldCaseIds: [] }] : [] };
}

/** Signals with keywords keep their list; switching between keyword kinds keeps the keywords. */
export function setSignalKind(prev: PlaybookSignal, kind: PlaybookSignal["kind"]): PlaybookSignal {
  const words = "any" in prev ? prev.any : [];
  if (kind === "customer_said" || kind === "agent_said") return { kind, any: words };
  return { kind } as PlaybookSignal;
}
export const keywordsOf = (s: PlaybookSignal) => ("any" in s ? s.any.join(", ") : "");
export const parseKeywords = (text: string) => text.split(",").map((w) => w.trim()).filter(Boolean);

/** Decision branches whose "When does this path apply?" is still empty. The editor keeps Submit for Review disabled while any remain. */
export function emptyBranches(steps: EditStep[]): { stepId: string; stepIndex: number; branchIndex: number }[] {
  const out: { stepId: string; stepIndex: number; branchIndex: number }[] = [];
  steps.forEach((s, stepIndex) => s.branches.forEach((b, branchIndex) => { if (!b.when.trim()) out.push({ stepId: s.id, stepIndex, branchIndex }); }));
  return out;
}

/** Applies an Airis draft to the editor, keeping the person's scope and the cases they linked. */
export function fromDraft(prev: EditorState, r: PlaybookDraftResponse): EditorState {
  const d = r.draft;
  return { ...prev, categoryId: d.categoryId, scenarioId: d.scenarioId, title: d.title, goldCaseIds: d.goldCaseIds, appliesWhen: d.appliesWhen, verify: d.verify, steps: d.steps, escalateWhen: d.escalateWhen, closeWhen: d.closeWhen, notice: d.notice ?? "" };
}

export function fromContent(c: PlaybookContent): EditorState {
  return { categoryId: c.categoryId, scenarioId: c.scenarioId, title: c.title, goldCaseIds: c.goldCaseIds, appliesWhen: c.appliesWhen, verify: c.verify, steps: c.steps, escalateWhen: c.escalateWhen, closeWhen: c.closeWhen, notice: c.notice ?? "", teamScope: c.teamScope };
}

/** The body for POST /v1/playbooks. The API validates it again; this only drops blank rows the person never filled. */
export function toContent(s: EditorState): PlaybookContent {
  return {
    categoryId: s.categoryId, scenarioId: s.scenarioId, title: s.title.trim(), goldCaseIds: s.goldCaseIds, appliesWhen: s.appliesWhen.trim(),
    verify: s.verify.filter((v) => v.text.trim()).map((v) => ({ ...v, text: v.text.trim(), doneLabel: v.doneLabel?.trim() || null, detail: v.detail?.trim() || null, articleId: v.articleId?.trim() || null })),
    steps: s.steps.filter((x) => x.text.trim()).map((x) => ({ ...x, text: x.text.trim(), doneLabel: x.doneLabel?.trim() || null, detail: x.detail?.trim() || null, articleId: x.articleId?.trim() || null })),
    escalateWhen: s.escalateWhen.trim(), closeWhen: s.closeWhen.trim(), notice: s.notice.trim() || null, teamScope: s.teamScope,
  };
}

/** For each difference the draft reports, the decision step it sits on. */
export const differenceFor = (diffs: PlaybookDifference[], stepId: string) => diffs.find((d) => d.stepId === stepId) ?? null;

/** What is still missing before Submit for Review can be pressed. The API checks everything again. */
export function missingForSubmit(s: EditorState): string[] {
  const out: string[] = [];
  if (!s.categoryId || !s.scenarioId) out.push("Choose a category and scenario");
  if (s.goldCaseIds.length === 0) out.push("Link at least one approved Gold Case");
  if (s.title.trim().length < 5) out.push("Add a title");
  if (s.appliesWhen.trim().length < 10) out.push("Say when it applies");
  if (!s.verify.some((v) => v.text.trim().length >= 3)) out.push("Add one thing the agent must verify");
  const steps = s.steps.filter((x) => x.text.trim());
  if (steps.length === 0) out.push("Add at least one step");
  const gaps = emptyBranches(steps).length;
  if (gaps > 0) out.push(`Say when each path applies (${gaps} left)`);
  if (steps.some((x) => x.kind === "decision" && x.branches.some((b) => b.then.trim().length < 3))) out.push("Say what to do on each path");
  if (s.escalateWhen.trim().length < 10) out.push("Say when to escalate");
  if (s.closeWhen.trim().length < 10) out.push("Say when to close");
  if (s.teamScope.length === 0) out.push("Choose a team");
  return out;
}
