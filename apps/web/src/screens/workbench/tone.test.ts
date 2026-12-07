import { describe, expect, it } from "vitest";
import { emotionTone, toneOf } from "./tone";

describe("status tones", () => {
  it("colours the 9 moods: Angry critical, Frustrated alert, Disappointed and Concerned watch, Neutral neutral, the rest ok", () => {
    const moods = ["Angry", "Frustrated", "Disappointed", "Concerned", "Neutral", "Reassured", "Satisfied", "Pleased", "Happy"];
    expect(moods.map(emotionTone)).toEqual(["critical", "alert", "watch", "watch", "neutral", "ok", "ok", "ok", "ok"]);
    expect([emotionTone(null), emotionTone(undefined), emotionTone("Calm")]).toEqual(["neutral", "neutral", "neutral"]);
  });
  it("maps API tone words, never to brand red", () => {
    expect([toneOf("ok"), toneOf("amber"), toneOf("bad"), toneOf("whatever")]).toEqual(["ok", "watch", "alert", "neutral"]);
  });
});
