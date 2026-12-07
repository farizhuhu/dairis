import { describe, expect, it } from "vitest";
import { caseButtonLabel, journeySummaryText, openedCaseText, ticketStatusLabel, ticketStatusTone } from "./airisView";

describe("airisView", () => {
  it("formats the journey summary in sentence case with right plurals", () => {
    expect(journeySummaryText({ contacts: 2, channels: 2, days: 8 })).toBe("2 contacts · 2 channels · 8 days");
    expect(journeySummaryText({ contacts: 1, channels: 1, days: 1 })).toBe("1 contact · 1 channel · 1 day");
    expect(journeySummaryText({ contacts: 0, channels: 0, days: 0 })).toBe("0 contacts · 0 channels · Today");
    expect(journeySummaryText(undefined)).toBeNull();
  });
  it("names the primary action from the case action", () => {
    expect(caseButtonLabel("new")).toBe("Open a New Case");
    expect(caseButtonLabel("reopen", "DEMO-103655")).toBe("Reopen DEMO-103655");
    expect(caseButtonLabel("follow_up", "DEMO-1")).toBe("Attach to DEMO-1");
  });
  it("confirms the opened case", () => {
    expect(openedCaseText({ ticketId: "DEMO-104233", action: "new" })).toBe("Case DEMO-104233 Opened");
    expect(openedCaseText({ ticketId: "DEMO-1", action: "reopen" })).toBe("Case DEMO-1 Reopened");
  });
  it("labels ticket statuses with tones", () => {
    expect(ticketStatusLabel("resolved")).toBe("Resolved");
    expect(ticketStatusTone("resolved")).toBe("ok");
    expect(ticketStatusTone("open")).toBe("watch");
  });
});
