import { describe, expect, it } from "vitest";
import { emotionTone, toneOf } from "./tone";

describe("status tones", () => {
  it("colours emotions: Calm and Positive ok, Concerned watch, Angry alert", () => {
    expect([emotionTone("Calm"), emotionTone("Positive"), emotionTone("Concerned"), emotionTone("Angry"), emotionTone(null)]).toEqual(["ok", "ok", "watch", "alert", "neutral"]);
  });
  it("maps API tone words, never to brand red", () => {
    expect([toneOf("ok"), toneOf("amber"), toneOf("bad"), toneOf("whatever")]).toEqual(["ok", "watch", "alert", "neutral"]);
  });
});
