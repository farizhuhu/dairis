import { describe, expect, it } from "vitest";
import type { ChatMessageT } from "../../api/types";
import { buildTranscript, verificationCardChip, verificationHeaderChip } from "./transcript";

const m = (id: string, sender: ChatMessageT["sender"], text: string, verificationCheck?: string): ChatMessageT => ({ id, sender, text, tag: null, sentAt: "2026-12-02T10:00:00Z", verificationCheck: verificationCheck ?? null, inquiry: null, accountHint: null });

describe("buildTranscript", () => {
  it("groups consecutive verification answers into one entry and never keeps their text", () => {
    const t = buildTranscript([
      m("1", "airis", "Three checks please"),
      m("2", "customer", "[Answer: date of birth]", "Date of birth"),
      m("3", "customer", "[Answer: NRIC last 4]", "NRIC last 4"),
      m("4", "customer", "[Answer: postcode]", "Postcode"),
      m("5", "customer", "How much is it?"),
    ]);
    expect(t.map((e) => e.kind)).toEqual(["airis", "verification", "customer"]);
    const v = t[1];
    expect(v.kind === "verification" && v.checks).toEqual(["Date of birth", "NRIC last 4", "Postcode"]);
    expect(JSON.stringify(t)).not.toContain("[Answer");
  });

  it("labels only the first customer message of a run", () => {
    const t = buildTranscript([m("1", "customer", "a"), m("2", "customer", "b"), m("3", "agent", "c"), m("4", "customer", "d")]);
    expect(t.filter((e) => e.kind === "customer").map((e) => e.kind === "customer" && e.showName)).toEqual([true, false, true]);
  });

  it("labels the customer again after a verification card", () => {
    const t = buildTranscript([m("1", "customer", "[x]", "Postcode"), m("2", "customer", "Hello")]);
    expect(t[1].kind === "customer" && t[1].showName).toBe(true);
  });
});

describe("verification chips", () => {
  it("reads the panel", () => {
    expect(verificationCardChip({ required: true, passed: 3, of: 3, verified: true }, 3)).toBe("Verified (3/3)");
    expect(verificationCardChip({ required: true, passed: 1, of: 3, verified: false }, 1)).toBe("In Progress (1/3)");
    expect(verificationHeaderChip({ required: true, passed: 3, of: 3, verified: true }).label).toBe("Verified 3/3");
    expect(verificationHeaderChip({ required: true, passed: 1, of: 3, verified: false }).label).toBe("Verifying 1/3");
    expect(verificationHeaderChip({ required: true, passed: 0, of: 3, verified: false }).label).toBe("Not Verified");
    expect(verificationHeaderChip(null).label).toBe("Not Verified");
  });
});
