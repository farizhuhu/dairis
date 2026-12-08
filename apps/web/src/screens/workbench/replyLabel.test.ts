import { describe, expect, it } from "vitest";
import { replyLabel, replyTime } from "./replyLabel";

describe("replyTime", () => {
  it("is m:ss under an hour and 'h min' from an hour on", () => {
    expect([replyTime(0), replyTime(20), replyTime(65), replyTime(3599), replyTime(3600), replyTime(3900), replyTime(7380)]).toEqual(["0:00", "0:20", "1:05", "59:59", "1 h", "1 h 5 min", "2 h 3 min"]);
  });
});

describe("replyLabel", () => {
  it("adds the suffix only when there is a reply time", () => {
    expect(replyLabel(20)).toBe(" · Replies in 0:20");
    expect(replyLabel(null)).toBe("");
    expect(replyLabel(undefined)).toBe("");
  });
});
