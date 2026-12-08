import { describe, expect, it } from "vitest";
import { replyBrief, replyTime } from "./replyLabel";

describe("replyTime", () => {
  it("is m:ss under an hour and 'h min' from an hour on", () => {
    expect([replyTime(0), replyTime(20), replyTime(65), replyTime(3599), replyTime(3600), replyTime(3900), replyTime(7380)]).toEqual(["0:00", "0:20", "1:05", "59:59", "1 h", "1 h 5 min", "2 h 3 min"]);
  });
});

describe("replyBrief", () => {
  it("wraps the reply time in brackets, and is null when there is none", () => {
    expect(replyBrief(20)).toBe("(0:20)");
    expect(replyBrief(3900)).toBe("(1 h 5 min)");
    expect(replyBrief(null)).toBeNull();
    expect(replyBrief(undefined)).toBeNull();
  });
});
