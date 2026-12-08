import { describe, expect, it } from "vitest";
import { DEFAULT_TIMINGS, PACE_SCALE, lineGapMs, replyDelayMs, timingsFromEnv, type ReplyPace } from "./simulator.js";

const AGENT_SHORT = "Hi, how can I help?";
const AGENT_LONG = "Thanks for waiting. ".repeat(10) + "Please confirm the last four digits of the NRIC on the account so that I can continue with the request.";
const REPLY_SHORT = "ok";
const REPLY_LONG = "I would like to roam in Thailand for two weeks and I need the cheapest pass please";
const sec = (pace: ReplyPace, a: string, r: string, rand: number) => replyDelayMs(pace, a, r, rand) / 1000;
const bounds = (pace: ReplyPace) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [a, r] of [[AGENT_SHORT, REPLY_SHORT], [AGENT_LONG, REPLY_LONG]]) for (const rand of [0, 0.5, 1]) {
    const v = sec(pace, a, r, rand);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return [lo, hi];
};

describe("reply pace", () => {
  it("keeps fast, normal and slow reply ranges apart, also rounded up to whole seconds, so the inbox shows the fastest customer first", () => {
    const fastMax = DEFAULT_TIMINGS.replyMaxMs * PACE_SCALE.fast;
    const normalMin = DEFAULT_TIMINGS.replyMinMs * PACE_SCALE.normal;
    const normalMax = DEFAULT_TIMINGS.replyMaxMs * PACE_SCALE.normal;
    const slowMin = DEFAULT_TIMINGS.replyMinMs * PACE_SCALE.slow;
    expect(fastMax).toBeLessThan(normalMin);
    expect(Math.ceil(fastMax / 1000)).toBeLessThan(Math.ceil(normalMin / 1000));
    expect(slowMin).toBeGreaterThanOrEqual(normalMax);
  });

  it("takes 5 to 10 s for a normal customer, whatever the random draw", () => {
    const [lo, hi] = bounds("normal");
    expect(lo).toBeGreaterThanOrEqual(5);
    expect(hi).toBeLessThanOrEqual(10);
  });

  it("takes under 4.01 s for a fast customer and at least 10 s for a slow one", () => {
    expect(bounds("fast")[1]).toBeLessThan(4.01);
    expect(bounds("slow")[0]).toBeGreaterThanOrEqual(10);
    expect(bounds("slow")[1]).toBeLessThanOrEqual(20);
  });

  it("takes longer for a long agent message and reply than a short one, with the same random draw", () => {
    for (const rand of [0, 0.4, 1]) expect(sec("normal", AGENT_LONG, REPLY_LONG, rand)).toBeGreaterThan(sec("normal", AGENT_SHORT, REPLY_SHORT, rand));
  });

  it("keeps the gap between lines of one reply between 1.5 and 4 s times the pace", () => {
    for (const pace of ["fast", "normal", "slow"] as const) for (const text of ["1", "x".repeat(30), "x".repeat(500)]) {
      const g = lineGapMs(pace, text) / 1000;
      expect(g).toBeGreaterThanOrEqual(1.5 * PACE_SCALE[pace] - 1e-9);
      expect(g).toBeLessThanOrEqual(4 * PACE_SCALE[pace] + 1e-9);
    }
    expect(lineGapMs("slow", "1", 400)).toBe(400);
  });

  it("reads the new seconds names, accepts decimals, and ignores the old millisecond names", () => {
    expect(timingsFromEnv({})).toMatchObject({ replyMinMs: 5000, replyMaxMs: 10000, gapMs: undefined });
    expect(timingsFromEnv({ SIM_REPLY_MIN_SECONDS: "0.3", SIM_REPLY_MAX_SECONDS: "0.6", SIM_LINE_GAP_SECONDS: "0.4" })).toMatchObject({ replyMinMs: 300, replyMaxMs: 600, gapMs: 400 });
    expect(timingsFromEnv({ SIM_REPLY_MIN_MS: "300", SIM_REPLY_MAX_MS: "600" })).toMatchObject({ replyMinMs: 5000, replyMaxMs: 10000 });
  });
});
