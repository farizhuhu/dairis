import { describe, expect, it } from "vitest";
import { tick } from "./chats/scheduler.js";
import { at, T0, useInboxApp } from "./inbox.helpers.js";

const GREETING = "Airis to Customer · Pulse Check Greeting, Sent for Chiew";
const h = useInboxApp();

describe("waiting on whom", () => {
  it("is the agent when the customer wrote last, and the customer when the agent or Airis did", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 10);
    const [a] = await h.list();
    expect(a).toMatchObject({ waitingOn: "agent", waitingSince: at(10), lastCustomerAt: at(10) });
    h.msg("T-1", "agent", 20, "Passed by Airis");
    expect((await h.list())[0]).toMatchObject({ waitingOn: "customer", waitingSince: at(20), lastCustomerAt: at(10), waitLevel: null });
    h.msg("T-1", "customer", 30);
    expect((await h.list())[0]).toMatchObject({ waitingOn: "agent", waitingSince: at(30), lastCustomerAt: at(30) });
  });

  it("is null for an ended chat, a queued chat and a chat with no messages, but keeps lastCustomerAt", async () => {
    h.mkChat("T-1", "cus-nadia", { section: "ended" });
    h.mkChat("T-2", "cus-mei", { agentId: null, section: "warm" });
    h.mkChat("T-3", "cus-jason");
    h.msg("T-1", "customer", 10);
    h.msg("T-2", "customer", 11);
    const byId = Object.fromEntries((await h.list()).map((c) => [c.id, c]));
    expect(byId["T-1"]).toMatchObject({ waitingOn: null, waitingSince: null, waitLevel: null, reminders: null, lastCustomerAt: at(10) });
    expect(byId["T-2"]).toMatchObject({ waitingOn: null, waitingSince: null, lastCustomerAt: at(11) });
    expect(byId["T-3"]).toMatchObject({ waitingOn: null, lastCustomerAt: null });
  });

  it("counts only customer-facing messages: an Airis note for the agent never changes who is waited on", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 10);
    h.msg("T-1", "airis", 12, null, "Case check: new case"); // a card for the agent: no tag
    h.msg("T-1", "airis", 13, "Airis · Note for Agent", "Customer sounds worried");
    expect((await h.list())[0]).toMatchObject({ waitingOn: "agent", waitingSince: at(10) });
    h.msg("T-1", "airis", 14, GREETING, "Hi, are you still there?"); // sent to the customer
    expect((await h.list())[0]).toMatchObject({ waitingOn: "customer", waitingSince: at(14), lastCustomerAt: at(10) });
    h.msg("T-1", "airis", 15, null, "Another agent-only card");
    expect((await h.list())[0]).toMatchObject({ waitingOn: "customer", waitingSince: at(14) });
    // The summary's lastMessage is still the very last message, whoever it was for.
    expect((await h.list())[0].lastMessage?.text).toBe("Another agent-only card");
  });

  it("keeps the same fields on the chat detail, with customerQuiet", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 10);
    const d = await h.chat("T-1");
    expect(d).toMatchObject({ waitingOn: "agent", waitingSince: at(10), lastCustomerAt: at(10), customerQuiet: false });
    expect(d.waitLevel).not.toBeNull();
  });
});

describe("waitLevel", () => {
  it("is ok below the alert time, overdue at it and critical at twice it (default 2 min)", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 0);
    const level = async (sec: number) => {
      const { listChats } = await import("./chats/views.js");
      return listChats(h.app.ctx, undefined, new Date(Date.parse(at(sec))))[0].waitLevel;
    };
    expect(await level(119)).toBe("ok");
    expect(await level(120)).toBe("overdue");
    expect(await level(239)).toBe("overdue");
    expect(await level(240)).toBe("critical");
  });

  it("follows agentWaitAlertMin", async () => {
    await h.setTiming({ agentWaitAlertMin: 0.5 });
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 0);
    const { listChats } = await import("./chats/views.js");
    const level = (sec: number) => listChats(h.app.ctx, undefined, new Date(Date.parse(at(sec))))[0].waitLevel;
    expect([level(29), level(30), level(59), level(60)]).toEqual(["ok", "overdue", "overdue", "critical"]);
  });

  it("applies only while waiting on the agent", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 0);
    h.msg("T-1", "agent", 5, "Passed by Airis");
    const { listChats } = await import("./chats/views.js");
    expect(listChats(h.app.ctx, undefined, new Date(Date.parse(at(900))))[0]).toMatchObject({ waitingOn: "customer", waitLevel: null });
  });
});

describe("order", () => {
  it("puts Waiting on Agent first (these are all critical on the real clock, so longest waiting on top), then Waiting on Customer (latest first), then the rest newest first", async () => {
    // Waiting on the agent
    h.mkChat("A1", "cus-nadia", { createdAt: at(1) });
    h.msg("A1", "customer", 50);
    h.mkChat("A2", "cus-mei", { createdAt: at(2) });
    h.msg("A2", "customer", 90);
    h.mkChat("A3", "cus-jason", { createdAt: at(3) });
    h.msg("A3", "customer", 10);
    h.msg("A3", "agent", 20, "Passed by Airis");
    h.msg("A3", "customer", 70); // the customer wrote again: 70 is the lastCustomerAt
    // Waiting on the customer
    h.mkChat("C1", "cus-priya", { createdAt: at(4) });
    h.msg("C1", "customer", 5);
    h.msg("C1", "agent", 60, "Passed by Airis");
    h.mkChat("C2", "cus-farid", { createdAt: at(5) });
    h.msg("C2", "customer", 5);
    h.msg("C2", "agent", 100, "Passed by Airis");
    // The rest: queued, ended
    h.mkChat("Q1", "cus-siti", { agentId: null, section: "warm", createdAt: at(200) });
    h.msg("Q1", "customer", 200);
    h.mkChat("E1", "cus-kumar", { section: "ended", createdAt: at(300) });
    h.msg("E1", "customer", 1);
    h.msg("E1", "agent", 400, "Passed by Airis");
    expect((await h.list()).map((c) => c.id)).toEqual(["A1", "A3", "A2", "C2", "C1", "E1", "Q1"]);
  });

  it("falls back to newest-created-first, then rowid, so equal times keep a stable order", async () => {
    for (const id of ["X1", "X2", "X3"]) {
      h.mkChat(id, "cus-nadia", { createdAt: at(10) });
      h.msg(id, "customer", 30); // same lastCustomerAt for all three
    }
    for (const id of ["Y1", "Y2"]) h.mkChat(id, "cus-mei", { agentId: null, section: "warm", createdAt: at(10) });
    const ids = (await h.list()).map((c) => c.id);
    expect(ids).toEqual(["X3", "X2", "X1", "Y2", "Y1"]);
    expect((await h.list()).map((c) => c.id)).toEqual(ids);
  });

  it("is the same order with the agent filter", async () => {
    const other = h.app.ctx.db.select().from((await import("@dairis/db")).schema.agents).all().find((x) => x.id !== "chiew")!.id;
    h.mkChat("A1", "cus-nadia");
    h.msg("A1", "customer", 10);
    h.mkChat("A2", "cus-mei", { agentId: other });
    h.msg("A2", "customer", 20);
    h.mkChat("A3", "cus-jason");
    h.msg("A3", "customer", 30);
    const mine = (await h.app.inject("/v1/chats?agent=chiew")).json().chats.map((c: { id: string }) => c.id);
    expect(mine).toEqual(["A1", "A3"]); // both critical on the real clock: longest waiting first
  });
});

describe("chat.waiting_changed", () => {
  const changes = () => h.events.filter((e) => e.type === "chat.waiting_changed");

  it("is published by the scheduler when waitingOn or waitLevel changes, and only then", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 0);
    await tick(h.app.ctx, new Date(at(30)));
    expect(changes()).toEqual([{ type: "chat.waiting_changed", chatId: "T-1", waitingOn: "agent", waitLevel: "ok" }]);
    await tick(h.app.ctx, new Date(at(31)));
    expect(changes()).toHaveLength(1); // nothing changed
    await tick(h.app.ctx, new Date(at(120)));
    expect(changes().at(-1)).toMatchObject({ waitingOn: "agent", waitLevel: "overdue" });
    await tick(h.app.ctx, new Date(at(240)));
    expect(changes().at(-1)).toMatchObject({ waitingOn: "agent", waitLevel: "critical" });
    h.msg("T-1", "agent", 250, "Passed by Airis");
    await tick(h.app.ctx, new Date(at(251)));
    expect(changes().at(-1)).toEqual({ type: "chat.waiting_changed", chatId: "T-1", waitingOn: "customer", waitLevel: null });
    expect(changes()).toHaveLength(4);
  });

  it("is published when a chat ends", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 0);
    await tick(h.app.ctx, new Date(at(1)));
    h.app.ctx.db.update((await import("@dairis/db")).schema.chats).set({ section: "ended" }).run();
    await tick(h.app.ctx, new Date(at(2)));
    expect(changes().at(-1)).toEqual({ type: "chat.waiting_changed", chatId: "T-1", waitingOn: null, waitLevel: null });
  });
});

describe("customerReplySec", () => {
  it("is null with no reply, and ignores a second customer message in a row", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "customer", 0);
    h.msg("T-1", "customer", 5);
    expect((await h.list())[0].customerReplySec).toBeNull();
    h.msg("T-1", "agent", 10);
    h.msg("T-1", "customer", 40);
    h.msg("T-1", "customer", 41); // not a reply
    expect((await h.list())[0].customerReplySec).toBe(30);
  });

  it("ignores internal Airis cards and counts Airis to Customer messages", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "airis", 0, GREETING, "Hello");
    h.msg("T-1", "airis", 8, null, "Case check: new case"); // agent-only card
    h.msg("T-1", "customer", 20);
    expect((await h.list())[0].customerReplySec).toBe(20);
  });

  it("averages only the last 3 replies, rounded to whole seconds", async () => {
    h.mkChat("T-1", "cus-nadia");
    let t = 0;
    for (const gap of [100, 10, 20, 31]) {
      h.msg("T-1", "agent", t);
      t += gap;
      h.msg("T-1", "customer", t);
      t += 1;
    }
    expect((await h.list())[0].customerReplySec).toBe(21); // (10 + 20 + 31) / 3 = 20.33, rounded up
  });

  it("is never 0: a 0.4 s reply reads 1 second", async () => {
    h.mkChat("T-1", "cus-nadia");
    h.msg("T-1", "agent", 0);
    const { sql } = await import("drizzle-orm");
    const { schema } = await import("@dairis/db");
    h.msg("T-1", "customer", 0);
    h.app.ctx.db.update(schema.messages).set({ sentAt: new Date(T0 + 400).toISOString() }).where(sql`${schema.messages.chatId} = 'T-1' and ${schema.messages.sender} = 'customer'`).run();
    expect((await h.list())[0].customerReplySec).toBe(1);
  });
});

describe("inbox order inside Waiting on Agent", () => {
  it("puts critical, then overdue (longest waiting first), then ok by fastest reply, then no reply yet", async () => {
    const { sortInbox } = await import("./chats/views.js");
    const mk = (id: string, level: "ok" | "overdue" | "critical", since: string, replySec: number | null, lastCustomerAt: string, rowid: number) => ({
      rowid,
      summary: { id, waitingOn: "agent", waitLevel: level, waitingSince: since, customerReplySec: replySec, lastCustomerAt, createdAt: since } as never,
    });
    const items = [
      mk("ok-null", "ok", at(50), null, at(50), 1),
      mk("ok-slow", "ok", at(51), 90, at(51), 2),
      mk("overdue-new", "overdue", at(20), 5, at(20), 3),
      mk("ok-fast", "ok", at(52), 10, at(52), 4),
      mk("critical", "critical", at(10), 300, at(10), 5),
      mk("overdue-old", "overdue", at(15), 400, at(15), 6),
      mk("ok-fast-tie-newer", "ok", at(60), 10, at(60), 7),
    ];
    const order = sortInbox(items).map((i) => (i.summary as unknown as { id: string }).id);
    expect(order).toEqual(["critical", "overdue-old", "overdue-new", "ok-fast-tie-newer", "ok-fast", "ok-slow", "ok-null"]);
  });
});
