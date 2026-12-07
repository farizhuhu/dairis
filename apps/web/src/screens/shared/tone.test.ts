import { describe, expect, it } from "vitest";
import { Tone } from "@dairis/contracts";
import { CARD_STYLE, isCriticalScore, pillTone } from "./tone";

describe("contract tone to status pill tone", () => {
  it("maps every contract tone to a pastel pill tone", () => {
    expect(Tone.options.map((t) => [t, pillTone(t)])).toEqual([
      ["positive", "ok"], ["mixed", "watch"], ["negative", "alert"], ["neutral", "neutral"], ["info", "info"], ["held", "neutral"],
    ]);
  });
  it("lifts only a negative tone to the bold critical tone", () => {
    expect(pillTone("negative", true)).toBe("critical");
    expect(pillTone("positive", true)).toBe("ok");
    expect(pillTone("mixed", true)).toBe("watch");
  });
  it("treats a score of 1 as the only critical score", () => {
    expect([1, 2, 3, 4, 5].map(isCriticalScore)).toEqual([true, false, false, false, false]);
    expect(isCriticalScore(null)).toBe(false);
  });
  it("never uses brand red for a status", () => {
    for (const s of Object.values(CARD_STYLE)) expect(`${s.bg}${s.line}`.toUpperCase()).not.toContain("C8102E");
  });
});
