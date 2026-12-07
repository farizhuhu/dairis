import { describe, expect, it } from "vitest";
import { clockLabel, holdLabel, isLocked, lockUntil, secondsLeft } from "./holdView";

const due = "2026-12-07T10:00:09.000Z";
const now = Date.parse("2026-12-07T10:00:00.000Z");

describe("hold countdown", () => {
  it("counts whole seconds up to dueAt and stops at zero", () => {
    expect(secondsLeft(due, now)).toBe(9);
    expect(secondsLeft(due, now + 500)).toBe(9);
    expect(secondsLeft(due, now + 8_001)).toBe(1);
    expect(secondsLeft(due, now + 20_000)).toBe(0);
    expect(secondsLeft("not a date", now)).toBe(0);
  });
  it("formats minutes and padded seconds", () => {
    expect(clockLabel(9)).toBe("0:09");
    expect(clockLabel(44)).toBe("0:44");
    expect(clockLabel(75)).toBe("1:15");
    expect(clockLabel(-3)).toBe("0:00");
  });
  it("labels a normal hold and a held waiting note", () => {
    expect(holdLabel({ dueAt: due, reason: "hold" }, now)).toBe("Held · Sends in 0:09");
    expect(holdLabel({ dueAt: "2026-12-07T10:00:44.000Z", reason: "waiting_note" }, now)).toBe("Held · Merges With Your Answer · Sends Alone in 0:44");
  });
});

describe("send lock (LM5)", () => {
  it("locks for the debounce time after a click", () => {
    const until = lockUntil(now, 2);
    expect(isLocked(until, now + 1_999)).toBe(true);
    expect(isLocked(until, now + 2_000)).toBe(false);
  });
});

import { appendQuestions } from "./holdView";
describe("Add Questions (FR5)", () => {
  it("appends the missing questions under the draft", () => {
    expect(appendQuestions("What is your address? ", ["What is your plan?", "What is your number?"])).toBe("What is your address?\nWhat is your plan?\nWhat is your number?");
    expect(appendQuestions("", ["One?"])).toBe("One?");
    expect(appendQuestions("Hi", [])).toBe("Hi");
  });
});
