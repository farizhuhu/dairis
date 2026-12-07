import { describe, expect, it } from "vitest";
import { initialCloseReason, sendPayloadFor } from "./actions";

const panel = { agentDraft: "Draft text", suggestedReply: "Suggested text" };

describe("sendPayloadFor", () => {
  it("Use Rewrite sends the panel draft with useRewrite", () => {
    expect(sendPayloadFor("Use Rewrite", panel, "typed")).toEqual({ text: "Draft text", useRewrite: true });
  });
  it("Use Suggested Reply sends the suggested reply only", () => {
    expect(sendPayloadFor("Use Suggested Reply", panel, "typed")).toEqual({ text: "Suggested text" });
  });
  it("Send sends the composer text", () => {
    expect(sendPayloadFor("Send", panel, "typed")).toEqual({ text: "typed" });
    expect(sendPayloadFor("Send", panel, "  ")).toBeNull();
  });
  it("returns null when the panel has nothing to send", () => {
    expect(sendPayloadFor("Use Rewrite", { agentDraft: null, suggestedReply: null }, "x")).toBeNull();
    expect(sendPayloadFor("Use Suggested Reply", { agentDraft: null, suggestedReply: null }, "x")).toBeNull();
  });
});

describe("initialCloseReason", () => {
  it("uses the suggested reason, else nothing", () => {
    expect(initialCloseReason({ suggestedCloseReason: "pending_delivery" })).toBe("pending_delivery");
    expect(initialCloseReason({ suggestedCloseReason: null })).toBeNull();
    expect(initialCloseReason({})).toBeNull();
    expect(initialCloseReason(null)).toBeNull();
  });
});
