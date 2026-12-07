import { describe, expect, it } from "vitest";
import { CheckDraftResponse, SendMessageResponse, type Event } from "@dairis/contracts";
import { schema } from "@dairis/db";
import { PHONES, useWorkbenchApp } from "./workbench.helpers.js";

const h = useWorkbenchApp();
const { post, online, say, panel, chat, audits, messageCount, chatRow, check, nadiaAtPromise } = h;
const NADIA_PROMISE = "I guarantee you won’t pay anything extra.";

describe("POST /v1/chats/:id/messages/check", () => {
  it("blocks the original, passes the rewrite, and changes nothing", async () => {
    await nadiaAtPromise();
    const rewrite = h.app.ctx.scenarios.chats.find((s) => s.id === chatRow("C-1001").scenarioId)!.steps.find((s) => s.airis && (s.airis as { block?: unknown }).block)!.agentDraft!;
    const r1 = await check("C-1001", NADIA_PROMISE);
    expect(r1.statusCode).toBe(200);
    const blocked = CheckDraftResponse.parse(r1.json());
    expect(blocked).toMatchObject({ chatId: "C-1001", text: NADIA_PROMISE, check: { result: "blocked", reason: "unconfirmed_promise", rewrite } });

    const r2 = await check("C-1001", rewrite);
    expect(CheckDraftResponse.parse(r2.json()).check.result).toBe("passed");
    // the original gives the same reason a send would
    const sent = await post("/v1/chats/C-1001/messages", { text: NADIA_PROMISE });
    expect(SendMessageResponse.parse(sent.json()).check).toMatchObject({ result: "blocked", reason: blocked.check.reason });
  });

  it("posts nothing, keeps step, block and panel, emits no chat event, meters AI usage", async () => {
    await nadiaAtPromise();
    const before = { panel: await panel("C-1001"), msgs: messageCount("C-1001"), row: chatRow("C-1001"), interventions: h.app.ctx.db.select().from(schema.interventions).all().length };
    const usageBefore = h.app.ctx.db.select().from(schema.aiUsage).all().length;
    h.events.length = 0;
    await check("C-1001", NADIA_PROMISE);
    await check("C-1001", "Asia Roam is RM 38 for 7 days.");
    expect(messageCount("C-1001")).toBe(before.msgs);
    expect(chatRow("C-1001")).toEqual(before.row);
    expect(await panel("C-1001")).toEqual(before.panel);
    expect(before.panel.block).toBeNull();
    expect(h.app.ctx.db.select().from(schema.interventions).all().length).toBe(before.interventions);
    expect(h.events).toEqual([]);
    expect(h.app.ctx.db.select().from(schema.aiUsage).all().length).toBe(usageBefore + 2);
  });

  it("audits chat.draft_checked with result, reason and length, never the text", async () => {
    await nadiaAtPromise();
    await check("C-1001", NADIA_PROMISE);
    await check("C-1001", "Hello there");
    const rows = audits("chat.draft_checked");
    expect(rows).toHaveLength(2);
    expect(JSON.parse(rows[0].payload!)).toEqual({ result: "blocked", reason: "unconfirmed_promise", length: NADIA_PROMISE.length });
    expect(JSON.parse(rows[1].payload!)).toEqual({ result: "passed", reason: null, length: 11 });
    for (const a of rows) expect(JSON.stringify(a)).not.toMatch(/guarantee|Hello there/);
  });

  it("404 unknown chat, 409 waiting or ended, 400 empty text", async () => {
    expect((await check("C-9999", "hi")).statusCode).toBe(404);
    await say(PHONES.nadia, "Hello"); // nobody online: queued
    const waiting = await check("C-1001", "hi");
    expect(waiting.statusCode).toBe(409);
    expect(waiting.json()).toMatchObject({ error: expect.stringContaining("still waiting for an agent") });
    await online();
    await h.app.ctx.engine.settled();
    expect((await check("C-1001", "")).statusCode).toBe(400);
    expect((await post("/v1/chats/C-1001/close", { reason: "resolved" })).statusCode).toBe(200);
    const ended = await check("C-1001", "hi");
    expect(ended.statusCode).toBe(409);
    expect(ended.json()).toMatchObject({ error: expect.stringContaining("This chat has ended") });
  });
});
