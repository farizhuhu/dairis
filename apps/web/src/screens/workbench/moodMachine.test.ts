import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMoodMachine, moodOf, type MoodFrame } from "./moodMachine";
import manifest from "../../brand/moods-clear/moods.json";

const ms = (from: string, to: string) => (manifest.transitions as Record<string, { ms: number }>)[`${from}>${to}`]?.ms;

function setup(reduced = false) {
  const frames: MoodFrame[] = [];
  const m = createMoodMachine({ transitionMs: ms, reducedMotion: () => reduced, onFrame: (f) => frames.push(f) });
  return { m, frames, last: () => frames[frames.length - 1] };
}

describe("MoodAvatar state machine", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows the loop for the first mood, and Neutral for none", () => {
    const a = setup(); a.m.update("c1", "Concerned");
    expect(a.last()).toMatchObject({ phase: "loop", mood: "Concerned", still: false });
    const b = setup(); b.m.update("c1", null);
    expect(b.last()).toMatchObject({ phase: "loop", mood: "Neutral" });
    expect(moodOf("Calm")).toBe("Neutral");
  });

  it("plays the transition for its manifest ms, then the new loop", () => {
    const { m, frames, last } = setup();
    m.update("c1", "Neutral");
    m.update("c1", "Concerned");
    const wait = ms("Neutral", "Concerned");
    expect(wait).toBeGreaterThan(0);
    expect(last()).toMatchObject({ phase: "transition", from: "Neutral", mood: "Concerned", ms: wait });
    vi.advanceTimersByTime(wait - 1);
    expect(last().phase).toBe("transition");
    vi.advanceTimersByTime(1);
    expect(last()).toMatchObject({ phase: "loop", mood: "Concerned" });
    expect(frames).toHaveLength(3);
  });

  it("gives each transition a new play number so the image remounts from frame 1", () => {
    const { m, frames } = setup();
    m.update("c1", "Neutral"); m.update("c1", "Concerned"); vi.runAllTimers(); m.update("c1", "Neutral");
    const plays = frames.filter((f) => f.phase === "transition").map((f) => f.play);
    expect(new Set(plays).size).toBe(2);
  });

  it("does nothing when the mood is unchanged", () => {
    const { m, frames } = setup();
    m.update("c1", "Neutral"); m.update("c1", "Neutral"); m.update("c1", null);
    expect(frames).toHaveLength(1);
  });

  it("starts the next transition from the mood it was heading to when changed mid-play", () => {
    const { m, last } = setup();
    m.update("c1", "Neutral"); m.update("c1", "Concerned"); vi.advanceTimersByTime(100); m.update("c1", "Angry");
    expect(last()).toMatchObject({ phase: "transition", from: "Concerned", mood: "Angry" });
    vi.runAllTimers();
    expect(last()).toMatchObject({ phase: "loop", mood: "Angry" });
  });

  it("shows a switched chat's loop with no transition and drops a pending one", () => {
    const { m, last } = setup();
    m.update("c1", "Neutral"); m.update("c1", "Concerned");
    m.update("c2", "Happy");
    expect(last()).toMatchObject({ phase: "loop", mood: "Happy" });
    vi.runAllTimers();
    expect(last()).toMatchObject({ phase: "loop", mood: "Happy" });
  });

  it("reduced motion shows the still and swaps at once", () => {
    const { m, frames, last } = setup(true);
    m.update("c1", "Neutral"); m.update("c1", "Concerned");
    expect(last()).toMatchObject({ phase: "loop", mood: "Concerned", still: true });
    expect(frames.some((f) => f.phase === "transition")).toBe(false);
  });

  it("covers every transition pair in the manifest", () => {
    const moods = manifest.order;
    for (const a of moods) for (const b of moods) if (a !== b) expect(ms(a, b), `${a}>${b}`).toBeGreaterThan(0);
  });
});
