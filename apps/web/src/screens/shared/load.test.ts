import { describe, expect, it } from "vitest";
import { timeLabel, whenLabel } from "./load";

describe("timeLabel", () => {
  it("reads 12-hour, lower-case, no leading zero, in Kuala Lumpur time", () => {
    expect(timeLabel("2026-12-08T01:32:00.000Z")).toBe("9:32 am");
    expect(timeLabel("2026-12-08T04:05:00.000Z")).toBe("12:05 pm");
    expect(timeLabel("2026-12-07T16:00:00.000Z")).toBe("12:00 am");
    expect(timeLabel("2026-12-08T13:07:00.000Z")).toBe("9:07 pm");
  });
  it("is empty for a missing or bad time", () => {
    expect(timeLabel(null)).toBe("");
    expect(timeLabel("nope")).toBe("");
  });
  it("is the same time the date label ends with", () => {
    expect(whenLabel("2026-12-08T01:32:00.000Z")).toBe("8 Dec, 9:32 am");
  });
});
