import { describe, expect, it } from "vitest";
import { loadScenarios, reminderNameLeaks, RemindersFile } from "./index";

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
    expect(g.staff.map((p) => [p.id, p.permissions.includes("gold_case.review")])).toEqual([["chiew", false], ["aisyah", true], ["rina", true]]);
  });

  it("seeds ten Gold Cases and two playbooks that cite only known Gold Cases", () => {
    expect(g.goldCases.map((c) => c.id)).toEqual(["GC-011", "GC-012", "GC-013", "GC-014", "GC-015", "GC-016", "GC-017", "GC-018", "GC-019", "GC-020"]);
    const ids = new Set(g.goldCases.map((c) => c.id));
    for (const pb of g.playbooks) for (const v of pb.versions) for (const id of v.goldCaseIds) expect(ids.has(id)).toBe(true);
  });

  it("every article a scenario, check or step names exists, and every chat topic is a scenario", () => {
    const articles = new Set(g.knowledgeArticles.map((k) => k.id));
    const scenarios = g.taxonomy.flatMap((c) => c.scenarios);
    for (const s of scenarios) if (s.articleId) expect(articles.has(s.articleId)).toBe(true);
    for (const pb of g.playbooks) for (const v of pb.versions) for (const i of [...v.verify, ...v.steps]) if (i.articleId) expect(articles.has(i.articleId)).toBe(true);
    for (const chat of loadScenarios().chats) for (const id of Object.keys(chat.briefTopics ?? {})) expect(scenarios.some((s) => s.id === id)).toBe(true);
    expect(loadScenarios().chats.find((c) => c.id === "nadia-roaming")?.briefTopics?.["roaming-price-inquiry"]).toBe("Tokyo roaming price inquiry");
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

  describe("reminders.yaml", () => {
    const s = loadScenarios();
    const r = s.reminders;
    it("has at least two regular lines, a final line with {closeIn} and a tag with {number}, {of} and {agent}", () => {
      expect(r.regular.length).toBeGreaterThanOrEqual(2);
      expect(r.final).toContain("{closeIn}");
      for (const p of ["{number}", "{of}", "{agent}"]) expect(r.tag).toContain(p);
    });
    it("never names a scenario customer", () => {
      expect(reminderNameLeaks(r, s.chats)).toEqual([]);
      expect(reminderNameLeaks({ ...r, regular: ["Hi Priya, still there?", r.regular[1]] }, s.chats)).toHaveLength(1);
      expect(reminderNameLeaks({ ...r, closed: "Closed, Nadia Aziz." }, s.chats)).toHaveLength(1);
    });
    it("rejects wording that breaks the rules", () => {
      expect(RemindersFile.safeParse({ ...r, regular: [r.regular[0]] }).success).toBe(false);
      expect(RemindersFile.safeParse({ ...r, final: "No placeholder" }).success).toBe(false);
      expect(RemindersFile.safeParse({ ...r, tag: "Reminder {number}" }).success).toBe(false);
    });
  });

  it("uses only the 9-mood scale in scenario emotions", () => {
    const s = loadScenarios();
    const moods = new Set(["Angry", "Frustrated", "Disappointed", "Concerned", "Neutral", "Reassured", "Satisfied", "Pleased", "Happy"]);
    const used = s.chats.flatMap((c) => c.steps.map((st) => (st.airis as { emotion?: string } | undefined)?.emotion)).filter(Boolean) as string[];
    expect(used.length).toBeGreaterThan(0);
    for (const m of used) expect(moods.has(m)).toBe(true);
  });
});
