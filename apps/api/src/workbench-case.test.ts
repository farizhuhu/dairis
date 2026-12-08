import { describe, expect, it } from "vitest";
import { CloseChatResponse, OpenCaseResponse, type Event } from "@dairis/contracts";
import { schema } from "@dairis/db";
import { PHONES, useWorkbenchApp } from "./workbench.helpers.js";

const h = useWorkbenchApp();
const { post, online, say, panel, chat, audits, ticket, openCase, nadiaAtPromise } = h;

describe("POST /v1/chats/:id/case", () => {
  it("Nadia: opens a new ticket, leaves DEMO-103871 resolved, is idempotent and audited", async () => {
    await nadiaAtPromise();
    h.events.length = 0;
    const r = await openCase("C-1001", "new");
    expect(r.statusCode).toBe(200);
    expect(OpenCaseResponse.parse(r.json())).toEqual({ chatId: "C-1001", caseAction: "new", ticketId: "DEMO-104233", ticketStatus: "open", linkedTicket: "DEMO-103871", linkedTicketStatus: "resolved", alreadyOpen: false });
    expect(ticket("DEMO-104233")).toMatchObject({ status: "open", customerId: "cus-nadia", category: "Roaming › Activation", closedAt: null });
    expect(ticket("DEMO-103871")?.status).toBe("resolved");
    expect(h.events.map((e) => e.type)).toEqual(["airis.updated"]);
    expect(await panel("C-1001")).toMatchObject({ openedCase: { ticketId: "DEMO-104233", action: "new", status: "open" } });
    expect(JSON.parse(audits("case.opened")[0].payload!)).toEqual({ action: "new", ticketId: "DEMO-104233", linkedTicket: "DEMO-103871" });

    h.events.length = 0;
    const again = OpenCaseResponse.parse((await openCase("C-1001", "new")).json());
    expect(again).toMatchObject({ ticketId: "DEMO-104233", alreadyOpen: true });
    expect(audits("case.opened")).toHaveLength(1);
    expect(h.events).toEqual([]);
    expect(h.app.ctx.db.select().from(schema.tickets).all().filter((t) => t.customerId === "cus-nadia")).toHaveLength(2);
  });

  it("Agent Brief So Far lists the reopened case and the replies sent", async () => {
    await online();
    await say(PHONES.meiLing, "My home WiFi keeps dropping every evening. I already restarted the router.");
    expect((await panel("C-1002")).brief!.soFar).toEqual([]);
    await openCase("C-1002", "reopen");
    expect((await panel("C-1002")).brief!.soFar).toEqual(["Case DEMO-103655 reopened"]);
    await post("/v1/chats/C-1002/messages", { text: "Sorry about this, Mei Ling. I have reopened your case." });
    await h.app.ctx.engine.settled();
    expect((await panel("C-1002")).brief!.soFar).toEqual(["Case DEMO-103655 reopened", "Reply sent"]);
  });

  it("closing afterwards reuses the ticket and resolves it: no extra ticket", async () => {
    await nadiaAtPromise();
    const total = () => h.app.ctx.db.select().from(schema.tickets).all().length;
    await openCase("C-1001", "new");
    const count = total();
    const body = CloseChatResponse.parse((await post("/v1/chats/C-1001/close", { reason: "resolved" })).json());
    expect(body).toMatchObject({ caseAction: "new", ticketId: "DEMO-104233", linkedTicket: "DEMO-103871", survey: { status: "sent" } });
    expect(total()).toBe(count);
    expect(ticket("DEMO-104233")).toMatchObject({ status: "resolved" });
    expect(ticket("DEMO-103871")?.status).toBe("resolved");
    expect(await panel("C-1001")).toMatchObject({ closed: { ticketId: "DEMO-104233", linkedTicket: "DEMO-103871" } });
    // an ended chat cannot open a case
    expect((await openCase("C-1001", "new")).statusCode).toBe(409);
  });

  it("the wrong action is 409 and changes nothing", async () => {
    await nadiaAtPromise();
    const r = await openCase("C-1001", "reopen");
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ error: 'Airis recommends "new" for this chat, not "reopen"' });
    expect(ticket("DEMO-104233")).toBeUndefined();
    expect(audits("case.opened")).toHaveLength(0);
    expect((await openCase("C-1001", "banana")).statusCode).toBe(400);
  });

  it("409 while waiting for an agent, 404 for an unknown chat", async () => {
    expect((await openCase("C-9999", "new")).statusCode).toBe(404);
    await say(PHONES.nadia, "Hello");
    const r = await openCase("C-1001", "new");
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ error: "This chat is still waiting for an agent" });
  });

  it("Mei Ling: reopen sets DEMO-103655 to open and closing keeps it open for a technician", async () => {
    await online();
    await say(PHONES.meiLing, "My home WiFi keeps dropping every evening. I already restarted the router.");
    expect(ticket("DEMO-103655")?.status).toBe("disputed");
    const r = OpenCaseResponse.parse((await openCase("C-1002", "reopen")).json());
    expect(r).toMatchObject({ caseAction: "reopen", ticketId: "DEMO-103655", ticketStatus: "open", alreadyOpen: false });
    expect(ticket("DEMO-103655")).toMatchObject({ status: "open", closedAt: null });
    const total = h.app.ctx.db.select().from(schema.tickets).all().length;
    const body = CloseChatResponse.parse((await post("/v1/chats/C-1002/close", { reason: "pending_technician" })).json());
    expect(body).toMatchObject({ caseAction: "reopen", ticketId: "DEMO-103655" });
    expect(ticket("DEMO-103655")?.status).toBe("open");
    expect(h.app.ctx.db.select().from(schema.tickets).all().length).toBe(total);
  });

  it("Jason: follow_up attaches to DEMO-103402 and leaves its status alone", async () => {
    await online();
    await say(PHONES.jason, "Where is my SIM?");
    const r = OpenCaseResponse.parse((await openCase("C-1003", "follow_up")).json());
    expect(r).toMatchObject({ caseAction: "follow_up", ticketId: "DEMO-103402", ticketStatus: "open", alreadyOpen: false });
    expect(ticket("DEMO-103402")).toMatchObject({ status: "open" });
    expect(await panel("C-1003")).toMatchObject({ openedCase: { ticketId: "DEMO-103402", action: "follow_up", status: "open" } });
    expect(h.app.ctx.db.select().from(schema.tickets).all().filter((t) => t.customerId === "cus-jason")).toHaveLength(1);
  });
});
