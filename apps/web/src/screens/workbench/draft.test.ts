import { describe, expect, it } from "vitest";
import { articulatorStripAllowed, blockView, canSend, edit, initialDraft, receive, sendBlockedBy, startRewriteCheck, useRewriteFlag, type Block } from "./draft";

const block: Block = { original: "I guarantee you won’t pay anything extra.", reason: "unconfirmed_promise", rewrite: "Asia Roam is RM 38 for 7 days." };
const ok = { block, busy: false };

describe("draft state machine", () => {
  it("blocks Send while the composer holds the blocked original", () => {
    const s = initialDraft("c1", block.original);
    expect(canSend(s, ok)).toBe(false);
    expect(sendBlockedBy(s, ok)).toBe("original");
    expect(canSend(edit(s, "Something else"), ok)).toBe(true);
  });

  it("blocks Send for empty text and while a request is busy", () => {
    expect(sendBlockedBy(initialDraft("c1", "  "), ok)).toBe("empty");
    expect(sendBlockedBy(initialDraft("c1", "Hello"), { block: null, busy: true })).toBe("busy");
  });

  it("disables Send while the check is pending", () => {
    const { state, request } = startRewriteCheck(initialDraft("c1", block.original), block.rewrite);
    expect(request).toEqual({ chatId: "c1", text: block.rewrite, seq: state.seq });
    expect(state.text).toBe(block.rewrite);
    expect(state.status).toBe("pending");
    expect(sendBlockedBy(state, ok)).toBe("checking");
    expect(blockView(state, block)).toBe("none");
  });

  it("enables Send and shows the applied note after a pass", () => {
    const { state, request } = startRewriteCheck(initialDraft("c1", block.original), block.rewrite);
    const done = receive(state, request!, { result: "passed" });
    expect(canSend(done, ok)).toBe(true);
    expect(blockView(done, block)).toBe("applied");
    expect(useRewriteFlag(done, block)).toBe(true);
  });

  it("keeps Send enabled when the agent edits after a pass, and stops sending useRewrite", () => {
    const { state, request } = startRewriteCheck(initialDraft("c1", block.original), block.rewrite);
    const edited = edit(receive(state, request!, { result: "passed" }), `${block.rewrite} Thanks!`);
    expect(canSend(edited, ok)).toBe(true);
    expect(useRewriteFlag(edited, block)).toBe(false);
  });

  it("shows the block again, with Send off, when the check blocks", () => {
    const { state, request } = startRewriteCheck(initialDraft("c1", block.original), block.rewrite);
    const done = receive(state, request!, { result: "blocked", reason: "unprofessional_language", rewrite: "Better." });
    expect(done.status).toBe("blocked");
    expect(blockView(done, block)).toBe("alert");
    expect(canSend(done, ok)).toBe(false);
    expect(done.blocked).toEqual({ reason: "unprofessional_language", rewrite: "Better." });
  });

  it("drops the block panel as soon as the box no longer holds the blocked text", () => {
    const s = initialDraft("c1", block.original);
    expect(blockView(s, block)).toBe("alert");
    expect(blockView(edit(s, "Something else entirely"), block)).toBe("none");
    expect(blockView(edit(s, ""), block)).toBe("none");
    expect(blockView(edit(s, block.original), block)).toBe("alert");
    // a re-block of the rewrite, then an edit, also clears it
    const { state, request } = startRewriteCheck(s, block.rewrite);
    const reblocked = receive(state, request!, { result: "blocked", reason: "unprofessional_language", rewrite: "Better." });
    expect(blockView(reblocked, block)).toBe("alert");
    expect(blockView(edit(reblocked, "Another try"), block)).toBe("none");
  });

  it("hides the Articulator AI strip only while the block panel shows", () => {
    expect(articulatorStripAllowed(blockView(initialDraft("c1", block.original), block))).toBe(false);
    expect(articulatorStripAllowed(blockView(initialDraft("c1", "Something else"), block))).toBe(true);
    expect(articulatorStripAllowed("applied")).toBe(true);
    expect(articulatorStripAllowed("none")).toBe(true);
  });

  it("ignores a late result for another chat", () => {
    const { state, request } = startRewriteCheck(initialDraft("c1", block.original), block.rewrite);
    const other = { ...initialDraft("c2", "Hi"), seq: state.seq };
    expect(receive(other, request!, { result: "passed" })).toBe(other);
  });

  it("ignores a late result for older text and cancels the pending check on edit", () => {
    const { state, request } = startRewriteCheck(initialDraft("c1", block.original), block.rewrite);
    const typed = edit(state, `${block.rewrite} Extra`);
    expect(typed.status).toBe("idle");
    expect(receive(typed, request!, { result: "passed" })).toBe(typed);
    expect(canSend(typed, ok)).toBe(true);
  });

  it("ignores a result from an older request for the same text", () => {
    const first = startRewriteCheck(initialDraft("c1", block.original), block.rewrite);
    const second = startRewriteCheck(first.state, block.rewrite);
    expect(second.request!.seq).toBeGreaterThan(first.request!.seq);
    expect(receive(second.state, first.request!, { result: "passed" })).toBe(second.state);
    expect(receive(second.state, second.request!, { result: "passed" }).status).toBe("passed");
  });

  it("sends useRewrite only when the text is the rewrite, unchanged", () => {
    expect(useRewriteFlag(initialDraft("c1", block.rewrite), block)).toBe(true);
    expect(useRewriteFlag(initialDraft("c1", `${block.rewrite} `), block)).toBe(false);
    expect(useRewriteFlag(initialDraft("c1", block.rewrite), null)).toBe(false);
  });

  it("treats a failed check as unknown: Send stays on and the server checks", () => {
    const { state, request } = startRewriteCheck(initialDraft("c1", block.original), block.rewrite);
    const done = receive(state, request!, { result: "error" });
    expect(done.status).toBe("error");
    expect(canSend(done, ok)).toBe(true);
  });
});
