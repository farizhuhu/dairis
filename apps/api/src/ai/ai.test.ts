import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { loadScenarios } from "@dairis/scenarios";
import { schema } from "@dairis/db";
import { buildApp } from "../app.js";
import { makeTestApp } from "../testing.js";
import { MockAirisModel } from "./mock.js";
import { costRm, PRICES_RM_PER_1K } from "./prices.js";
import { runWithEscalation } from "./escalation.js";
import { createModels } from "./service.js";
import { EMOTIONS, SurveyInsight } from "@dairis/contracts";
import { SYSTEM_PROMPTS } from "./prompts.js";
import { AbuseOut, CaseCheckOut, EmotionOut, EvaluateOut, HandoverOut, MessageCheckOut, SuggestOut, type AirisModel, type AirisRunResult, type AirisTask } from "./types.js";

const scenarios = loadScenarios().chats;
const mock = () => new MockAirisModel({ scenarios });

afterEach(() => vi.unstubAllGlobals());

describe("Mock provider", () => {
  it("is deterministic: the same input gives the same output, tokens, cost and latency", async () => {
    const m = mock();
    const input = { scenarioId: "nadia-roaming", step: 3, text: "I guarantee you won’t pay anything extra." };
    const a = await m.run("message_check", input, MessageCheckOut);
    const b = await mock().run("message_check", input, MessageCheckOut);
    expect(a).toEqual(b);
    expect(a.model).toBe("mock-airis-1");
    expect(a.tokensIn).toBeGreaterThan(100);
    expect(a.tokensOut).toBeGreaterThan(0);
    expect(a.costRm).toBe(costRm("mock-airis-1", a.tokensIn, a.tokensOut));
    expect(a.latencyMs).toBeGreaterThan(0);
  });

  it("returns a 9-mood value for every scenario step and Neutral when there is no scenario", async () => {
    const m = mock();
    for (const sc of scenarios)
      for (const st of sc.steps) {
        const out = (await m.run("emotion", { scenarioId: sc.id, step: st.step }, EmotionOut)).output.emotion;
        expect(EMOTIONS).toContain(out);
      }
    const path = async (id: string) => Promise.all(scenarios.find((c) => c.id === id)!.steps.map((st) => m.run("emotion", { scenarioId: id, step: st.step }, EmotionOut).then((r) => r.output.emotion)));
    expect(new Set(await path("nadia-roaming"))).toEqual(new Set(["Neutral", "Concerned", "Pleased"]));
    expect(await path("priya-plan")).toContain("Satisfied");
    expect((await m.run("emotion", { scenarioId: null, step: 0, text: "anything, free text" }, EmotionOut)).output.emotion).toBe("Neutral");
    expect((await m.run("emotion", { scenarioId: "adhoc", step: 2 }, EmotionOut)).output.emotion).toBe("Neutral");
  });

  it("lists the 9 moods in the emotion prompt", () => {
    const prompt = (SYSTEM_PROMPTS as Record<string, string>).emotion;
    for (const mood of EMOTIONS) expect(prompt).toContain(`"${mood}"`);
    expect(prompt).not.toMatch(/"Calm"|"Positive"/);
  });

  it("answers each task from the scenario script", async () => {
    const m = mock();
    const at = { scenarioId: "nadia-roaming", step: 3 };
    expect((await m.run("handover_summary", at, HandoverOut)).output).toMatchObject({ intent: "roaming_activation", language: "English" });
    expect((await m.run("emotion", at, EmotionOut)).output.emotion).toBe("Concerned");
    expect((await m.run("emotion", { ...at, step: 5 }, EmotionOut)).output.emotion).toBe("Pleased");
    expect((await m.run("suggest_reply", { ...at, step: 2 }, SuggestOut)).output.reply).toContain("you’re verified");
    expect((await m.run("abuse_detect", { ...at, text: "How much is it?" }, AbuseOut)).output.abusive).toBe(false);
    expect((await m.run("abuse_detect", { ...at, text: "[abusive language removed]" }, AbuseOut)).output.abusive).toBe(true);
    const verdicts = await Promise.all(["nadia-roaming", "mei-ling-wifi", "jason-sim-abuse"].map((scenarioId) => m.run("case_check", { scenarioId, step: 0 }, CaseCheckOut)));
    expect(verdicts.map((v) => v.output.action)).toEqual(["new", "reopen", "follow_up"]);
    expect(verdicts.map((v) => v.output.confidence)).toEqual([0.94, 0.96, 0.97]);
  });

  it("blocks promises, passes ordinary replies, and rewrites from the script", async () => {
    const m = mock();
    const check = (text: string) => m.run("message_check", { scenarioId: "nadia-roaming", step: 3, text }, MessageCheckOut).then((r) => r.output);
    expect(await check("I guarantee you won't pay anything extra")).toMatchObject({ result: "blocked", reason: "unconfirmed_promise", rewrite: expect.stringContaining("RM 38") });
    expect((await check("I promise it will be fixed today")).result).toBe("blocked");
    expect((await check("Asia Roam is RM 38 for 7 days with 5 GB of data. You’re only charged once it starts.")).result).toBe("passed");
  });

  it("answers survey_insight and evaluate from surveys.yaml, with the scripted confidences for each model", async () => {
    const surveys = loadScenarios().surveys;
    const primary = new MockAirisModel({ scenarios, surveys });
    const reference = new MockAirisModel({ scenarios, surveys, model: "mock-airis-ref-1", confidenceBoost: 0.02 });
    const nadia = await primary.run("survey_insight", { surveyId: "S-2041", text: "5. Quick and clear. I liked that the price was explained before I agreed." }, SurveyInsight);
    expect(nadia.output).toEqual({ score: 5, sentiment: "Positive", themes: ["Clear pricing", "Fast resolution"], effort: { level: "low", text: "Low: one contact, one channel" } });
    const evalInput = (surveyId: string) => ({ surveyId, source: "survey", channel: "Live Chat", ticketId: null, score: 1, text: "" });
    const run = async (id: string) => [(await primary.run("evaluate", evalInput(id), EvaluateOut)).confidence, (await reference.run("evaluate", evalInput(id), EvaluateOut)).confidence];
    expect(await run("S-2037")).toEqual([0.64, 0.93]);
    expect(await run("S-2033")).toEqual([0.58, 0.71]);
    expect((await primary.run("evaluate", evalInput("S-2037"), EvaluateOut)).output).toMatchObject({ finding: "Incomplete Resolution", risk: "high" });
    // an unscripted reply is read from its words
    expect((await primary.run("survey_insight", { surveyId: null, text: "2. Still not fixed after three calls" }, SurveyInsight)).output).toMatchObject({ score: 2, sentiment: "Negative", themes: ["Closed but not fixed"] });
  });

  it("makes no network call", async () => {
    const f = vi.fn(() => Promise.reject(new Error("network is off")));
    vi.stubGlobal("fetch", f);
    await mock().run("emotion", { scenarioId: "jason-sim-abuse", step: 3 }, EmotionOut);
    expect(f).not.toHaveBeenCalled();
  });

  it("has a price for every mock model", () => {
    expect(Object.keys(PRICES_RM_PER_1K)).toEqual(["mock-airis-1", "mock-airis-ref-1"]);
    expect(() => costRm("nope", 1, 1)).toThrow();
  });
});

/** A fake model that answers with the next scripted confidence. */
const fake = (name: string, confidences: number[]): AirisModel & { calls: number } => {
  const m = {
    provider: "mock" as const,
    model: name,
    calls: 0,
    async run<T>(_t: AirisTask, _i: unknown, schema: z.ZodType<T>): Promise<AirisRunResult<T>> {
      const confidence = confidences[m.calls++] ?? 0;
      return { output: schema.parse("ok"), confidence, model: name, tokensIn: 10, tokensOut: 2, costRm: 0.001, latencyMs: 5 };
    },
  };
  return m;
};

describe("escalation routing", () => {
  const route = async (primary: number, reference: number, threshold = 0.8) => {
    const p = fake("distilled", [primary]);
    const r = fake("reference", [reference]);
    const out = await runWithEscalation(p, r, "emotion", {}, z.string(), threshold);
    return { route: out.route, models: out.calls.map((c) => c.result.model), used: out.result.model };
  };
  it("stays on the distilled model at or above the threshold", async () => {
    expect(await route(0.8, 0.99)).toEqual({ route: "distilled_only", models: ["distilled"], used: "distilled" });
  });
  it("re-runs on the reference model below the threshold", async () => {
    expect(await route(0.79, 0.9)).toEqual({ route: "reference_model", models: ["distilled", "reference"], used: "reference" });
  });
  it("marks for a human reviewer when the reference model is still below", async () => {
    expect(await route(0.5, 0.79)).toEqual({ route: "human_reviewer", models: ["distilled", "reference"], used: "reference" });
  });
  it("honours a different threshold", async () => {
    expect((await route(0.85, 0.99, 0.9)).route).toBe("reference_model");
  });
});

describe("provider selection and metering", () => {
  it("picks the mock by default, falls back to the mock when a real provider has no key, and rejects unknown names", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect(createModels({}, scenarios).primary.model).toBe("mock-airis-1");
      for (const name of ["openai", "anthropic"]) {
        const m = createModels({ AI_PROVIDER: name }, scenarios);
        expect(m.primary.provider).toBe("mock");
        expect(m.info).toMatchObject({ requested: name, active: "mock", ready: false });
      }
      expect(warn).toHaveBeenCalledTimes(2);
      expect(() => createModels({ AI_PROVIDER: "banana" }, scenarios)).toThrow(/Unknown AI_PROVIDER/);
    } finally {
      warn.mockRestore();
    }
  });

  it("the API starts on a real provider with no key (as mock), and does not call the network", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const app = await makeTestApp({ AI_PROVIDER: "openai" });
      expect(app.ctx.ai.provider).toBe("mock");
      await app.close();
      expect(f).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
  it("every call writes one ai_usage row and one audit row (provider mock, model mock-airis-1)", async () => {
    const app = await makeTestApp();
    try {
      const before = { usage: app.ctx.db.select().from(schema.aiUsage).all().length, audit: app.ctx.db.select().from(schema.auditEvents).all().length };
      const out = await app.ctx.ai.run("emotion", { scenarioId: "mei-ling-wifi", step: 2 }, EmotionOut, { chatId: "C-1002" });
      expect(out).toMatchObject({ route: "distilled_only", model: "mock-airis-1", output: { emotion: "Neutral" } });
      const usage = app.ctx.db.select().from(schema.aiUsage).all();
      const audit = app.ctx.db.select().from(schema.auditEvents).all();
      expect(usage).toHaveLength(before.usage + 1);
      expect(audit).toHaveLength(before.audit + 1);
      expect(usage.at(-1)).toMatchObject({ task: "emotion", provider: "mock", model: "mock-airis-1", transcriptionMin: 0 });
      expect(usage.at(-1)!.costRm).toBeGreaterThan(0);
      const row = audit.at(-1)!;
      expect(row).toMatchObject({ action: "ai.call", target: "C-1002" });
      expect(JSON.parse(row.payload!)).toMatchObject({ task: "emotion", provider: "mock", model: "mock-airis-1", route: "distilled_only" });
    } finally {
      await app.close();
    }
  });
});

describe("buildApp env", () => {
  it("reads the provider from the environment passed in", async () => {
    await expect(buildApp({ env: { AI_PROVIDER: "banana" }, ...(await memory()) })).rejects.toThrow(/Unknown AI_PROVIDER/);
  });
});

async function memory() {
  const { DDL, openDb, seed } = await import("@dairis/db");
  const { sqlite, db } = openDb(":memory:");
  sqlite.exec(DDL);
  sqlite.transaction(() => seed(db))();
  return { db, sqlite };
}
