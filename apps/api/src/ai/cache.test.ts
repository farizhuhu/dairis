import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AnthropicAirisModel } from "./anthropic.js";
import { OpenAiAirisModel } from "./openai.js";
import { MockAirisModel } from "./mock.js";
import { costRm, PRICES_USD_PER_M, priceRmPer1K } from "./prices.js";
import { ContextAnalysisOut } from "./types.js";
import { loadScenarios } from "@dairis/scenarios";

const reply = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
const envelope = JSON.stringify({ output: { summary: "s", intent: "roaming", language: "English" }, confidence: 0.9 });
const input = { scenarioId: null, step: 0, summary: "Customer asked about roaming for Tokyo.", last: [], newMessage: "How much?" };

describe("cached tokens (LM6)", () => {
  it("the Anthropic adapter marks the stable part cacheable and reads cache_read_input_tokens, priced at 10% of input", async () => {
    let body: { system: unknown } | undefined;
    const fetchImpl = (async (_u: string, init: { body: string }) => {
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ content: [{ type: "text", text: envelope }], stop_reason: "end_turn", usage: { input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 50 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const m = new AnthropicAirisModel({ apiKey: "k", baseUrl: "http://x.test", model: "claude-haiku-5-5", fetchImpl });
    const r = await m.run("context_analysis", input, ContextAnalysisOut);
    expect(body!.system).toEqual([expect.objectContaining({ type: "text", cache_control: { type: "ephemeral" } }), expect.objectContaining({ text: expect.stringContaining("Tokyo"), cache_control: { type: "ephemeral" } })]);
    expect(r).toMatchObject({ tokensIn: 1000, tokensCached: 900, tokensOut: 50 });
    expect(r.costRm).toBe(costRm("claude-haiku-5-5", 1000, 50, 900));
    const p = priceRmPer1K("claude-haiku-5-5")!;
    expect(r.costRm).toBeCloseTo((100 / 1000) * p.in + (900 / 1000) * p.in * 0.1 + (50 / 1000) * p.out, 6);
    expect(PRICES_USD_PER_M["claude-haiku-5-5"]).toBeDefined();
  });

  it("a request without a summary is unchanged: the system prompt stays a plain string", async () => {
    let body: { system: unknown } | undefined;
    const fetchImpl = (async (_u: string, init: { body: string }) => {
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ output: { emotion: "Neutral" }, confidence: 0.9 }) }], usage: { input_tokens: 10, output_tokens: 2 } }), { status: 200 });
    }) as unknown as typeof fetch;
    await new AnthropicAirisModel({ apiKey: "k", baseUrl: "http://x.test", model: "claude-haiku-5-5", fetchImpl }).run("emotion", { scenarioId: null, step: 0 }, z.object({ emotion: z.string() }));
    expect(typeof body!.system).toBe("string");
  });

  it("the OpenAI adapter reads prompt_tokens_details.cached_tokens", async () => {
    const m = new OpenAiAirisModel({ apiKey: "k", baseUrl: "http://x.test", model: "gpt-4o-mini", fetchImpl: reply({ choices: [{ finish_reason: "stop", message: { content: envelope } }], usage: { prompt_tokens: 1000, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 800 } } }) });
    const r = await m.run("context_analysis", input, ContextAnalysisOut);
    expect(r).toMatchObject({ tokensIn: 1000, tokensCached: 800 });
    expect(r.costRm).toBe(costRm("gpt-4o-mini", 1000, 40, 800));
    expect(r.costRm).toBeLessThan(costRm("gpt-4o-mini", 1000, 40, 0));
  });

  it("the Mock provider reports 0 cached tokens on the first call with a summary and the stable part after that", async () => {
    const s = loadScenarios();
    const m = new MockAirisModel({ scenarios: s.chats });
    const a = await m.run("context_analysis", input, ContextAnalysisOut);
    const b = await m.run("context_analysis", input, ContextAnalysisOut);
    expect(a.tokensCached).toBe(0);
    expect(b.tokensCached).toBeGreaterThan(110);
    expect(b.costRm).toBeLessThan(a.costRm);
    // no summary, no caching: existing inputs keep their token counts and cost
    const plain = await m.run("emotion", { scenarioId: null, step: 0 }, z.object({ emotion: z.string() }));
    expect(plain.tokensCached).toBe(0);
  });
});
