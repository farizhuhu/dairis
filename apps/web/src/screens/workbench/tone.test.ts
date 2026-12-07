import { describe, expect, it } from "vitest";
import { emotionTone, moodIcon, toneOf } from "./tone";

describe("status tones", () => {
  it("colours the 9 moods: Angry critical, Frustrated alert, Disappointed and Concerned watch, Neutral neutral, the rest ok", () => {
    const moods = ["Angry", "Frustrated", "Disappointed", "Concerned", "Neutral", "Reassured", "Satisfied", "Pleased", "Happy"];
    expect(moods.map(emotionTone)).toEqual(["critical", "alert", "watch", "watch", "neutral", "ok", "ok", "ok", "ok"]);
    expect([emotionTone(null), emotionTone(undefined), emotionTone("Calm")]).toEqual(["neutral", "neutral", "neutral"]);
  });
  it("picks the pill icon by mood group", () => {
    const moods = ["Angry", "Frustrated", "Disappointed", "Concerned", "Neutral", "Reassured", "Satisfied", "Pleased", "Happy"];
    expect(moods.map(moodIcon)).toEqual(["angry", "angry", "concerned", "concerned", "neutral", "smile", "smile", "smile", "smile"]);
    expect(moodIcon("Calm")).toBeNull();
  });
  it("maps API tone words, never to brand red", () => {
    expect([toneOf("ok"), toneOf("amber"), toneOf("bad"), toneOf("whatever")]).toEqual(["ok", "watch", "alert", "neutral"]);
  });
});
