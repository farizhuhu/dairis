import { describe, expect, it } from "vitest";
import { emptyBranches, emptyEditor, keywordsOf, missingForSubmit, move, newStep, parseKeywords, setSignalKind, setStepKind, toContent, type EditorState } from "./playbookEdit";

const ready = (): EditorState => ({
  ...emptyEditor(["Kirana Care"]), categoryId: "c", scenarioId: "s", title: "Intermittent line", goldCaseIds: ["GC-1003"], appliesWhen: "The line drops now and then",
  verify: [{ id: "v1", text: "Identity verified", signal: { kind: "identity_verified" }, doneLabel: null, detail: null, articleId: null }],
  steps: [{ ...newStep("step"), id: "s1", text: "Run the line test" }],
  escalateWhen: "The line test fails twice", closeWhen: "The customer confirms it works",
});

describe("playbook editor helpers", () => {
  it("moves items and ignores the ends", () => {
    expect(move([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(move([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
  it("a decision starts with two empty paths and a step with none", () => {
    expect(newStep("decision").branches).toHaveLength(2);
    expect(newStep("step").branches).toHaveLength(0);
    expect(setStepKind(newStep("step"), "decision").branches).toHaveLength(2);
    expect(setStepKind(newStep("decision"), "step").branches).toHaveLength(0);
  });
  it("finds decision paths whose when is empty and blocks submit until all are filled", () => {
    const s = ready();
    expect(missingForSubmit(s)).toEqual([]);
    const d = { ...newStep("decision"), id: "s2", text: "What to do after the line test" };
    d.branches = [{ when: "", then: "Book a technician", goldCaseIds: [] }, { when: "   ", then: "Reset the port", goldCaseIds: [] }];
    s.steps = [...s.steps, d];
    expect(emptyBranches(s.steps)).toEqual([{ stepId: "s2", stepIndex: 1, branchIndex: 0 }, { stepId: "s2", stepIndex: 1, branchIndex: 1 }]);
    expect(missingForSubmit(s)).toEqual(["Say when each path applies (2 left)"]);
    d.branches[0].when = "The test shows a fault"; d.branches[1].when = "The test passes";
    expect(missingForSubmit(s)).toEqual([]);
  });
  it("lists what is missing on a blank editor", () => {
    const m = missingForSubmit(emptyEditor());
    expect(m).toContain("Link at least one approved Gold Case");
    expect(m).toContain("Choose a team");
  });
  it("keeps keywords when switching between conversation signals", () => {
    const s = setSignalKind({ kind: "customer_said", any: ["tokyo", "japan"] }, "agent_said");
    expect(s).toEqual({ kind: "agent_said", any: ["tokyo", "japan"] });
    expect(setSignalKind(s, "agent_confirms")).toEqual({ kind: "agent_confirms" });
    expect(keywordsOf(s)).toBe("tokyo, japan");
    expect(parseKeywords(" a, ,b ,")).toEqual(["a", "b"]);
  });
  it("sends only filled rows", () => {
    const s = ready();
    s.steps = [...s.steps, newStep("step")];
    expect(toContent(s).steps).toHaveLength(1);
  });
});
