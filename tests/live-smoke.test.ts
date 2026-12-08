import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain .mjs script with no type declarations
import { buildReport, contentWords, keyGuard, scrub, sharesWords, summaryLines, NO_KEY_MESSAGE } from "../scripts/live-smoke.mjs";

/** pnpm live:smoke (scripts/live-smoke.mjs): the pure parts only. The real API is never called here. */
const script = resolve(__dirname, "../scripts/live-smoke.mjs");

describe("live:smoke key guard", () => {
  it("accepts a key and refuses an empty or missing one, without ever returning the key", () => {
    expect(keyGuard({ ANTHROPIC_API_KEY: "dummy-key-value" })).toEqual({ ok: true, exit: 0, message: "" });
    for (const env of [{}, { ANTHROPIC_API_KEY: "" }, { ANTHROPIC_API_KEY: "   " }]) expect(keyGuard(env)).toEqual({ ok: false, exit: 2, message: NO_KEY_MESSAGE });
  });

  it("with no key the script prints one line, exits 2, starts nothing and writes nothing", () => {
    const cwd = mkdtempSync(join(tmpdir(), "live-smoke-"));
    try {
      const r = spawnSync(process.execPath, [script], { cwd, encoding: "utf8", timeout: 20_000, env: { ...process.env, ANTHROPIC_API_KEY: "", HTTP_PROXY: "http://127.0.0.1:9", HTTPS_PROXY: "http://127.0.0.1:9" } });
      expect(r.status).toBe(2);
      expect(r.stdout.trim().split("\n")).toEqual([NO_KEY_MESSAGE]);
      expect(r.stderr).toBe("");
      expect(existsSync(join(cwd, "out"))).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("scrub removes every copy of a secret and says so", () => {
    expect(scrub("a SECRET b SECRET", "SECRET")).toEqual({ text: "a [removed] b [removed]", leaked: true });
    expect(scrub("nothing here", "SECRET")).toEqual({ text: "nothing here", leaked: false });
    expect(scrub("nothing here", "")).toEqual({ text: "nothing here", leaked: false });
  });
});

describe("live:smoke report", () => {
  const base = () => ({
    startedAt: "2026-12-08T10:00:00.000Z",
    provider: "anthropic",
    budgetRm: 3,
    hardFailures: [] as string[],
    chats: [{ persona: "abusive_reload", chatId: "L-1001", openerSource: "model", transcript: [{ from: "customer", text: "Where is my money?" }, { from: "agent", text: "I am checking.", tag: "Passed by Airis" }], notes: ["Risky reply check: blocked"], expectations: [{ label: "The opener comes from the model", status: "PASS", detail: "source model" }, { label: "The answers respond to what the agent said", status: "CHECK", detail: "1 of 3" }] }],
    calls: [{ chatId: "L-1001", task: "message_check", provider: "anthropic", model: "m", route: "distilled", latencyMs: 420, costRm: 0.001, tokensIn: 800, tokensOut: 40 }],
  });

  it("lists the transcript, each AI decision with route, provider, latency and cost, the total, and a PASS or CHECK per expectation", () => {
    const r = buildReport(base());
    expect(r.hardFailures).toEqual([]);
    expect(r.counts).toEqual({ pass: 1, check: 1, fail: 0 });
    expect(r.totalRm).toBeCloseTo(0.001);
    expect(r.text).toContain("## Chat L-1001 · abusive_reload");
    expect(r.text).toContain("- PASS · The opener comes from the model: source model");
    expect(r.text).toContain("- CHECK · The answers respond to what the agent said: 1 of 3");
    expect(r.text).toContain("| message_check | anthropic | m | distilled | 420 | 800/40 | RM 0.0010 |");
    expect(r.text).toContain("- **agent** (Passed by Airis): I am checking.");
    expect(summaryLines(r, "out/live-smoke/report.md")[0]).toMatch(/finished: 1 PASS, 1 CHECK, 0 FAIL/);
  });

  it("a CHECK is not a hard failure, but a FAIL, a thrown error and a cost over the cap are", () => {
    const failed = base();
    failed.chats[0].expectations.push({ label: "The opener comes from the model", status: "FAIL", detail: "source fallback" });
    failed.hardFailures.push("abusive_reload: no customer arrived in 90 seconds");
    failed.calls[0].costRm = 3.5;
    const r = buildReport(failed);
    expect(r.hardFailures).toHaveLength(3);
    expect(r.hardFailures.join("\n")).toMatch(/Total cost RM 3\.5000 is over the RM 3 cap/);
    expect(summaryLines(r, "x")[0]).toMatch(/^live:smoke FAILED/);
  });

  it("finds shared content words and ignores short and common ones", () => {
    expect(contentWords("That is the DuitNow transfer, it is pending")).toEqual(["duitnow", "transfer", "pending"]);
    expect(sharesWords("It was an FPX reload two days ago", "Your reload reverses within 3 working days")).toBe(true);
    expect(sharesWords("Okay thanks", "Your reload reverses")).toBe(false);
  });
});
