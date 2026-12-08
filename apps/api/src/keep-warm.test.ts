import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ChatDetail, ChatList, WebhookResponse } from "@dairis/contracts";
import { schema } from "@dairis/db";
import { makeTestApp, PHONES, waPayload } from "./testing.js";
import { tick } from "./chats/scheduler.js";
import { tryAssign } from "./chats/assign.js";
import type { App } from "./app.js";
import type { AppEnv } from "./context.js";

/** Kept Warm (reminders.yaml keepWarm, chats/keepWarm.ts): Airis tells a customer waiting for a free slot that they are in the queue. */

let app: App;
const boot = async (env: AppEnv = {}) => (app = await makeTestApp({ KEEP_WARM: "on", ...env }));
afterEach(async () => {
  await app?.close();
});

const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, payload: payload as object });
const say = async (phone: string, text: string) => WebhookResponse.parse((await post("/v1/channels/whatsapp/webhook", waPayload(phone, text))).json()).results[0];
const warmMessages = async (chatId: string) => ChatDetail.parse((await app.inject(`/v1/chats/${chatId}`)).json()).messages.filter((m) => m.tag === app.ctx.scenarios.reminders.keepWarm.tag);
const audits = () => app.ctx.db.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, "airis.kept_warm")).all().map((r) => JSON.parse(r.payload ?? "{}"));

/** Fills Chiew's three slots, then Priya (C-1004) arrives and waits. */
async function fillAndQueue() {
  expect((await post("/v1/agents/chiew/status", { status: "available" })).statusCode).toBe(200);
  for (const p of [PHONES.nadia, PHONES.meiLing, PHONES.jason]) await say(p, "Hello");
  const r = await say(PHONES.priya, "Hi, what's the difference between Postpaid 69 and Postpaid 89?");
  expect(r).toMatchObject({ chatId: "C-1004", assignedTo: null });
  return r.chatId;
}

describe("Kept Warm", () => {
  beforeEach(async () => {
    await boot();
  });

  it("tells a queued customer they are in the queue, once, and never an assigned one", async () => {
    const id = await fillAndQueue();
    const warm = await warmMessages(id);
    expect(warm.map((m) => [m.sender, m.text])).toEqual([["airis", app.ctx.scenarios.reminders.keepWarm.first]]);
    expect(audits()).toEqual([{ kind: "first" }]);
    for (const c of ["C-1001", "C-1002", "C-1003"]) expect(await warmMessages(c)).toEqual([]);

    // A second message while still queued does not repeat it.
    await say(PHONES.priya, "Hello?");
    expect(await warmMessages(id)).toHaveLength(1);
  });

  it("sends one follow-up after followUpAfterSeconds, and nothing more", async () => {
    const id = await fillAndQueue();
    const first = Date.parse((await warmMessages(id))[0].sentAt);
    const after = app.ctx.scenarios.reminders.keepWarm.followUpAfterSeconds * 1000;
    await tick(app.ctx, new Date(first + after - 1000));
    expect(await warmMessages(id)).toHaveLength(1);
    await tick(app.ctx, new Date(first + after + 1000));
    const warm = await warmMessages(id);
    expect(warm.map((m) => m.text)).toEqual([app.ctx.scenarios.reminders.keepWarm.first, app.ctx.scenarios.reminders.keepWarm.followUp]);
    await tick(app.ctx, new Date(first + after * 5));
    expect(await warmMessages(id)).toHaveLength(2);
    expect(audits()).toEqual([{ kind: "first" }, { kind: "follow_up" }]);
  });

  it("stops once the chat is assigned, and leaves the agent as the one who owes a reply", async () => {
    const id = await fillAndQueue();
    const first = Date.parse((await warmMessages(id))[0].sentAt);
    // A slot frees and Priya is assigned, with the Kept Warm message still the last one in her chat.
    app.ctx.db.update(schema.agents).set({ maxSlots: 4 }).where(eq(schema.agents.id, "chiew")).run();
    expect(tryAssign(app.ctx.db, id)).toMatchObject({ type: "chat.assigned", agentId: "chiew" });
    const row = ChatList.parse((await app.inject("/v1/chats")).json()).chats.find((c) => c.id === id)!;
    expect(row.agentId).toBe("chiew");
    expect(row.lastMessage?.sender).toBe("airis");
    await tick(app.ctx, new Date(first + 10 * 60_000));
    expect(await warmMessages(id)).toHaveLength(1);
    // The Kept Warm message is not the agent's reply: the agent owes the customer one, so no reminder is due.
    expect(row.waitingOn).toBe("agent");
  });

  it("keeps warm a customer who was already waiting (for example queued before a restart), from the scheduler", async () => {
    app.ctx.env.KEEP_WARM = "off";
    const id = await fillAndQueue();
    expect(await warmMessages(id)).toEqual([]);
    app.ctx.env.KEEP_WARM = "on";
    const now = Date.now();
    await tick(app.ctx, new Date(now));
    expect((await warmMessages(id)).map((m) => m.text)).toEqual([app.ctx.scenarios.reminders.keepWarm.first]);
    await tick(app.ctx, new Date(now + 1000));
    expect(await warmMessages(id)).toHaveLength(1);
    await tick(app.ctx, new Date(now + app.ctx.scenarios.reminders.keepWarm.followUpAfterSeconds * 1000 + 1000));
    expect(await warmMessages(id)).toHaveLength(2);
  });

  it("says nothing to a waiting chat whose customer has not written yet (a Live chat before its opener)", async () => {
    expect((await post("/v1/agents/chiew/status", { status: "available" })).statusCode).toBe(200);
    for (const p of [PHONES.nadia, PHONES.meiLing, PHONES.jason]) await say(p, "Hello");
    app.ctx.db.insert(schema.chats).values({ ...app.ctx.db.select().from(schema.chats).where(eq(schema.chats.id, "C-1001")).get()!, id: "C-1099", agentId: null, section: "warm", state: "{}" }).run();
    await tick(app.ctx, new Date());
    expect(await warmMessages("C-1099")).toEqual([]);
  });

  it("KEEP_WARM=off sends nothing", async () => {
    await app.close();
    await boot({ KEEP_WARM: "off" });
    const id = await fillAndQueue();
    await tick(app.ctx, new Date(Date.now() + 10 * 60_000));
    expect(await warmMessages(id)).toEqual([]);
    expect(audits()).toEqual([]);
  });
});
