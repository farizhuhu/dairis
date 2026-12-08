import { describe, expect, it } from "vitest";
import { DEFAULT_TIMINGS, PACE_SCALE } from "./simulator.js";

describe("reply pace", () => {
  it("keeps fast, normal and slow reply ranges apart, so the inbox shows the fastest customer first", () => {
    const range = (p: keyof typeof PACE_SCALE) => [DEFAULT_TIMINGS.replyMinMs * PACE_SCALE[p], DEFAULT_TIMINGS.replyMaxMs * PACE_SCALE[p]];
    const [, fastMax] = range("fast");
    const [normalMin, normalMax] = range("normal");
    const [slowMin] = range("slow");
    expect(fastMax).toBeLessThan(normalMin);
    // rounded up to whole seconds, a fast reply never reads the same as a normal one
    expect(Math.ceil(fastMax / 1000)).toBeLessThan(Math.ceil(normalMin / 1000));
    expect(slowMin).toBeGreaterThan(normalMin);
    expect(normalMax).toBeLessThanOrEqual(6000);
  });
});
