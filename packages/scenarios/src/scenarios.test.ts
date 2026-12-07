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
    expect(tags).toContain("Airis To Customer · Respectful Warning 1 of 2");
    expect(tags).toContain("Airis To Customer · Respectful Warning 2 of 2");
    expect(tags).toContain("Airis To Customer · Polite Closure Under Policy");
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
