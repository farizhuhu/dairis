import { afterEach, describe, expect, it } from "vitest";
import { ChatAuditTrail } from "@dairis/contracts";
import { loadScenarios } from "@dairis/scenarios";
import { schema } from "@dairis/db";
import { makeTestApp, PHONES, waPayload } from "./testing.js";
import { writeAudit } from "./audit/index.js";
import type { App } from "./app.js";

/** The chat Audit Trail (docs/next-step-audit-trail.md section 3). */
const MEI = "C-1002";
const NS = loadScenarios().chats.find((c) => c.id === "mei-ling-wifi")!.steps[2].nextStep!;
const FIRST = "You won’t need to repeat anything, Mei Ling. I have your chat, your email and the earlier ticket. I’m running a line check now.";

let app: App;
let n = 0;
const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, payload: payload as object });
const say = async (phone: string, text: string) => {
  await post("/v1/channels/whatsapp/webhook", waPayload(phone, text, `at-${++n}`));
  await app.ctx.engine.settled();
};
const trail = async (id = MEI) => ChatAuditTrail.parse((await app.inject(`/v1/chats/${id}/audit`)).json());
const auditCount = () => app.ctx.db.select().from(schema.auditEvents).all().length;

async function boot() {
  app = await makeTestApp({ AIRIS_AUTO_DELAY_MS: 0, NEXT_STEP_CHECK: "on" });
  await post("/v1/agents/chiew/status", { status: "available" });
  await say(PHONES.meiLing, "My home WiFi keeps dropping every evening. I already restarted the router.");
  await say(PHONES.meiLing, "Yes, still here.");
  await post(`/v1/chats/${MEI}/messages`, { text: FIRST });
  await app.ctx.engine.settled();
  await say(PHONES.meiLing, "OK. It happens around 8 pm every night.");
}
afterEach(async () => { await app?.close(); app = undefined as unknown as App; });

describe("the chat Audit Trail", () => {
  it("lists flag, details and send newest first with their decisions, actors, tones and Checked By", async () => {
    await boot();
    await post(`/v1/chats/${MEI}/messages`, { text: NS.demoDraft });
    await post(`/v1/chats/${MEI}/next-step/details`);
    await post(`/v1/chats/${MEI}/messages`, { text: `${NS.demoDraft} ${NS.verified.insert}` });
    const t = await trail();
    expect(t.chatId).toBe(MEI);
    const [sent, details, flagged, first] = t.rows;
    expect(t.rows).toHaveLength(4);
    expect(sent).toMatchObject({ decision: "Reply Sent", actor: "Chiew (Agent)", tone: "ok", outcome: "Delivered to the customer" });
    expect(details).toMatchObject({ decision: "Verified Details Retrieved", actor: "Chiew (Agent)", tone: "info", outcome: "From Case DEMO-103655", checkedBy: "Next Step Rule v1" });
    expect(flagged).toMatchObject({ decision: "No Next Step", actor: "Chiew (Agent)", tone: "warn", outcome: "Not sent. Airis asked for the next step", checkedBy: "Next Step Rule v1" });
    expect(first.decision).toBe("Reply Sent");
    const call = app.ctx.db.select().from(schema.auditEvents).all().filter((a) => a.action === "ai.call" && a.target === MEI).at(-1)!;
    const p = JSON.parse(call.payload!);
    expect(p.provider).toBe("mock");
    expect(sent.checkedBy).toBe(`Message Check · ${p.model} (mock)`);
    const times = t.rows.map((r) => Date.parse(r.at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("reads Cached Result for a cache hit, and Send Anyway shows Sent Without Next Step", async () => {
    await boot();
    await post(`/v1/chats/${MEI}/messages`, { text: NS.demoDraft, skipNextStep: true });
    const rows = (await trail()).rows;
    expect(rows.map((r) => r.decision).slice(0, 2)).toEqual(["Reply Sent", "Sent Without Next Step"]);
    expect(rows[1]).toMatchObject({ tone: "warn", checkedBy: "Next Step Rule v1", outcome: "Agent chose Send Anyway" });
    app.ctx.db.insert(schema.auditEvents).values({ id: "aud-x", actor: "airis", action: "ai.cache_hit", target: MEI, payload: JSON.stringify({ task: "message_check", version: 1 }), at: new Date(Date.now() + 1000).toISOString() }).run();
    app.ctx.db.insert(schema.auditEvents).values({ id: "aud-y", actor: "chiew", action: "chat.draft_checked", target: MEI, payload: JSON.stringify({ result: "blocked" }), at: new Date(Date.now() + 2000).toISOString() }).run();
    const top = (await trail()).rows[0];
    expect(top).toMatchObject({ decision: "Draft Checked", outcome: "Blocked", tone: "stop", checkedBy: "Message Check · Cached Result" });
  });

  it("leaves out unlisted actions and ai.call, and maps the other actors", async () => {
    await boot();
    expect(app.ctx.db.select().from(schema.auditEvents).all().some((a) => a.action === "ai.call" && a.target === MEI)).toBe(true);
    writeAudit(app.ctx.db, { actor: "admin", action: "chat.closed", target: MEI, payload: { reason: "resolved" } });
    writeAudit(app.ctx.db, { actor: "simulator", action: "airis.abuse_detected", target: MEI });
    writeAudit(app.ctx.db, { actor: "airis", action: "chat.something_unlisted", target: MEI });
    const rows = (await trail()).rows;
    expect(rows.map((r) => r.decision)).not.toContain("chat.something_unlisted");
    expect(rows.map((r) => r.decision)).toEqual(["Abuse Detected", "Chat Closed", "Reply Sent"]);
    expect(rows.map((r) => r.actor).slice(0, 2)).toEqual(["Simulator", "Administrator"]);
    expect(rows[0].checkedBy).toBeNull();
    expect(rows[1].checkedBy).toBeNull();
  });

  it("never holds draft text or an NRIC or phone pattern", async () => {
    await boot();
    await post(`/v1/chats/${MEI}/messages`, { text: NS.demoDraft });
    await post(`/v1/chats/${MEI}/next-step/details`);
    await post(`/v1/chats/${MEI}/messages`, { text: `${NS.demoDraft} ${NS.verified.insert}` });
    const json = JSON.stringify(await trail());
    expect(json).not.toContain("signal");
    expect(json).not.toContain(NS.verified.insert);
    expect(json).not.toMatch(/\d{6}-\d{2}-\d{4}/);
    expect(json).not.toMatch(/\+?60[\d\s-]{8,}\d/);
    expect(json).not.toContain("Tan Mei Ling");
  });

  it("shows only this chat's rows, writes no audit row itself, and is 404 for an unknown chat", async () => {
    await boot();
    await say(PHONES.nadia, "I’m going to Tokyo next week, will my data work?");
    await post("/v1/chats/C-1001/messages", { text: "Asia Roam is RM 38 for 7 days." });
    const mei = await trail();
    const nadia = await trail("C-1001");
    expect(nadia.rows.length).toBeGreaterThan(0);
    const ids = new Set(mei.rows.map((r) => r.id));
    for (const r of nadia.rows) expect(ids.has(r.id)).toBe(false);
    const before = auditCount();
    await trail();
    await trail("C-1001");
    expect(auditCount()).toBe(before);
    expect((await app.inject("/v1/chats/C-9999/audit")).statusCode).toBe(404);
  });

  it("caps the trail at 60 rows", async () => {
    await boot();
    for (let i = 0; i < 70; i++) writeAudit(app.ctx.db, { actor: "airis", action: "chat.reminder_sent", target: MEI });
    expect((await trail()).rows).toHaveLength(60);
  });
});
