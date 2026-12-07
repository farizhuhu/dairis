import { describe, expect, it } from "vitest";
import { changedFields, comparisonHint, dateLabel, sourceChip, statusPills } from "./goldView";
import { parseRoute } from "./GoldCases";

const version = (over: Record<string, unknown> = {}, content: Record<string, unknown> = {}) => ({
  version: 1, status: "approved", categoryLabel: "Roaming", scenarioLabel: "Activation", highlightedTurns: [], evidence: { qaScore: null, maxScore: null, reviewerNotes: null },
  submittedBy: "Chiew", submittedAt: "2026-12-07T01:00:00Z", assignedReviewer: "Aisyah R.", decidedBy: null, decidedAt: null, decisionNote: null,
  content: { categoryId: "c", scenarioId: "s", title: "A title", recommendedHandling: "Do the thing well", appliesWhen: "When it applies", exampleContent: null, exampleFileName: null, highlights: [], reviewerNotes: null, teamScope: ["Kirana Care"], ...content },
  ...over,
}) as never;

describe("goldView", () => {
  it("shows Revision Pending beside Approved, and Suspended instead of Approved", () => {
    expect(statusPills("approved", true).map((p) => p.label)).toEqual(["Approved", "Revision Pending"]);
    expect(statusPills("approved", false, true).map((p) => p.label)).toEqual(["Suspended"]);
    expect(statusPills("pending_review").map((p) => p.label)).toEqual(["Pending Review"]);
    expect(statusPills("returned")[0].tone).toBe("alert");
    expect(statusPills("withdrawn")[0].label).toBe("Withdrawn");
  });
  it("keeps the real and authored chips apart", () => {
    expect(sourceChip("resolved_case")).toEqual({ label: "Real Case · Resolved", real: true });
    expect(sourceChip("qa_interaction")).toEqual({ label: "Real Case · QA Reviewed", real: true });
    expect(sourceChip("authored_example")).toEqual({ label: "Authored Example", real: false });
  });
  it("words the comparison hints", () => {
    expect(comparisonHint({ hint: "possible_duplicate", similarity: 0.62 })?.text).toBe("Possible Duplicate · 62% Similar");
    expect(comparisonHint({ hint: "same_scenario", similarity: 0.1 })?.text).toBe("Same Scenario · Check the Handling Agrees");
    expect(comparisonHint({ hint: null, similarity: 0.1 })).toBeNull();
  });
  it("marks the fields that changed from the live version", () => {
    expect(changedFields(version(), version({ version: 2 }))).toEqual([]);
    const ch = changedFields(version(), version({ version: 2 }, { title: "Another title", teamScope: ["Business Care"] }));
    expect(ch.map((c) => c.field)).toEqual(["title", "teamScope"]);
    expect(changedFields(null, version())).toEqual([]);
  });
  it("formats dates", () => {
    expect(dateLabel("2026-12-07T01:00:00Z")).toBe("7 Dec 2026");
    expect(dateLabel(null)).toBe("—");
  });
  it("parses the gold case routes", () => {
    expect(parseRoute("/gold-cases")).toEqual({ page: "library" });
    expect(parseRoute("/gold-cases/new")).toEqual({ page: "new" });
    expect(parseRoute("/gold-cases/queue")).toEqual({ page: "queue" });
    expect(parseRoute("/gold-cases/playbooks")).toEqual({ page: "playbooks" });
    expect(parseRoute("/gold-cases/playbooks/new")).toEqual({ page: "playbook-new" });
    expect(parseRoute("/gold-cases/playbooks/PB-2001")).toEqual({ page: "playbook", id: "PB-2001" });
    expect(parseRoute("/gold-cases/GC-1001")).toEqual({ page: "case", id: "GC-1001" });
  });
});
