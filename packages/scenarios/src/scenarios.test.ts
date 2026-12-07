import { describe, expect, it } from "vitest";
import { loadScenarios } from "./index";

describe("scenarios", () => {
  const s = loadScenarios();

  it("loads the four chat scenarios in arrival order", () => {
    expect(s.chats.map((c) => c.customer.fullName)).toEqual(["Nadia Aziz", "Tan Mei Ling", "Jason Lim", "Priya Nair"]);
  });

  it("covers new, reopened and follow-up case verdicts", () => {
    expect(s.chats.map((c) => c.caseCheck.verdict)).toEqual(["New Case", "Reopened Case", "Follow-Up on Open Case", "New Case"]);
  });

  it("includes the two-warning abuse closure", () => {
    const jason = s.chats.find((c) => c.id === "jason-sim-abuse")!;
    const tags = jason.steps.flatMap((st) => st.messages ?? []).map((m) => m.tag ?? "");
    expect(tags).toContain("Airis to Customer · Respectful Warning 1 of 2");
    expect(tags).toContain("Airis to Customer · Respectful Warning 2 of 2");
    expect(tags).toContain("Airis to Customer · Polite Closure Under Policy");
  });

  it("holds surveys while a case is open and evaluates low scores", () => {
    expect(s.surveys.surveys.filter((x) => x.status === "held")).toHaveLength(2);
    expect(s.surveys.surveys.filter((x) => x.evaluation)).toHaveLength(3);
  });

  it("names every Pulse Check greeting after the signed-in agent, Chiew", () => {
    const greetings = s.chats.flatMap((c) => c.steps.flatMap((st) => st.messages ?? [])).filter((m) => m.tag?.includes("Pulse Check"));
    expect(greetings).toHaveLength(4);
    for (const g of greetings) expect(g.text).toContain("I’m Chiew");
  });
});

describe("gold-cases.yaml", () => {
  const g = loadScenarios().gold;

  it("loads the three people in routing order, with reviewers who take no chats", () => {
    expect(g.staff.map((p) => [p.id, p.permissions.includes("gold_case.review")])).toEqual([["chiew", false], ["aisyah", true], ["daniel", true]]);
  });

  it("seeds eight Gold Cases and one playbook that cite only known Gold Cases", () => {
    expect(g.goldCases.map((c) => c.id)).toEqual(["GC-1001", "GC-1002", "GC-1003", "GC-1004", "GC-1005", "GC-1006", "GC-1007", "GC-1008"]);
    const ids = new Set(g.goldCases.map((c) => c.id));
    for (const pb of g.playbooks) for (const v of pb.versions) for (const id of v.goldCaseIds) expect(ids.has(id)).toBe(true);
  });

  it("uses only taxonomy categories, scenarios and teams", () => {
    const scenarios = new Map(g.taxonomy.flatMap((c) => c.scenarios.map((s) => [s.id, c.id] as const)));
    for (const c of g.goldCases)
      for (const v of c.versions) {
        expect(scenarios.get(v.scenarioId)).toBe(v.categoryId);
        for (const t of v.teamScope) expect(g.teams).toContain(t);
      }
  });

  it("every chat's handover intent maps to one taxonomy scenario", () => {
    const intents = g.taxonomy.flatMap((c) => c.scenarios.flatMap((s) => s.intents));
    for (const chat of loadScenarios().chats) expect(intents).toContain(/Intent: (\S+)/.exec(chat.handoverSummary)![1]);
  });

  it("keeps the historical tickets numbered below the generated ones", () => {
    for (const t of g.historicalTickets) expect(Number(t.id.slice(5))).toBeLessThan(104300);
  });
});
