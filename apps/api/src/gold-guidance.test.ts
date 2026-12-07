import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { AirisPanel, ChatActionResponse, GoldWriteResponse, PlaybookDraftResponse, Session } from "@dairis/contracts";
import { schema } from "@dairis/db";
import { makeTestApp } from "./testing.js";
import type { App } from "./app.js";
import { PHONES } from "./workbench.helpers.js";
import { pbBody, signIn, useGoldApp } from "./gold.helpers.js";

describe("Agent Assist: Gold Case Guidance on the Airis panel", () => {
  const g = useGoldApp();
  const NADIA_FIRST = "I’m going to Tokyo next week, will my data work?";
  const nadia = async () => {
    await g.online();
    await g.say(PHONES.nadia, NADIA_FIRST);
    return g.panel("C-1001");
  };
  const verify = async () => {
    await g.say(PHONES.nadia, "Yes, I’m here.");
    await g.act("C-1001", "verify_identity");
    for (const t of ["[Answer: date of birth]", "[Answer: NRIC last 4]", "[Answer: postcode]"]) await g.say(PHONES.nadia, t);
  };
  const confirm = async (who: Awaited<ReturnType<typeof g.people>>["chiew"], chat: string, body: unknown) => who.post(`/v1/chats/${chat}/playbook/confirm`, body);

  it("shows Nadia's guidance: real cases first, never the Business Care one, labelled by source", async () => {
    const p = await nadia();
    expect(p.guidance).toMatchObject({ categoryLabel: "Roaming", scenarioLabel: "Roaming Activation Before Travel" });
    const gc = p.guidance!.goldCases;
    expect(gc.map((c) => c.goldCaseId)).toEqual(["GC-1001", "GC-1002"]);
    expect(gc.map((c) => [c.sourceType, c.realCase, c.sourceLabel])).toEqual([
      ["resolved_case", true, "Real Resolved Case · DEMO-102977"],
      ["authored_example", false, "Worked Example · Authored, Not a Real Customer Outcome"],
    ]);
    expect(gc[0]).toMatchObject({ version: 1, title: expect.stringContaining("Short Asia Trip") });
    expect(JSON.stringify(p.guidance)).not.toContain("GC-1008");
  });

  it("ticks 'Tokyo' from the conversation (curly quotes folded), asks for identity from system data, then asks Chiew to confirm", async () => {
    let p = await nadia();
    const pb = p.guidance!.playbook!;
    expect(pb).toMatchObject({ playbookId: "PB-2001", version: 1, automationAuthorised: false, progress: { done: 1, of: 7 } });
    expect(pb.items.map((i) => `${i.id}:${i.status}`)).toEqual(["v1:next", "v2:done", "v3:pending", "s1:pending", "s2:pending", "s3:pending", "s4:pending"]);
    expect(pb.items[1]).toMatchObject({ doneBy: "conversation", evidence: `Customer: "${NADIA_FIRST}"` });
    expect(pb.next).toMatchObject({ id: "v1", status: "next", needsAgentConfirmation: false });
    expect(pb.citations).toEqual([{ goldCaseId: "GC-1001", sourceType: "resolved_case", sourceLabel: "Real Resolved Case · DEMO-102977" }, { goldCaseId: "GC-1002", sourceType: "authored_example", sourceLabel: "Worked Example · Authored, Not a Real Customer Outcome" }]);

    await verify();
    p = await g.panel("C-1001");
    const after = p.guidance!.playbook!;
    expect(after.items[0]).toMatchObject({ status: "done", doneBy: "system", evidence: "Identity verified · 3 of 3 checks" });
    expect(after.next).toMatchObject({ id: "v3", status: "confirm", needsAgentConfirmation: true });
    expect(after.progress).toEqual({ done: 2, of: 7 });
  });

  it("cuts evidence quotes to 80 characters", async () => {
    await g.online();
    await g.say(PHONES.nadia, `Hello, I am planning a long trip to the other side of the world soon and I just want to check my data.`);
    const item = (await g.panel("C-1001")).guidance!.playbook!.items[1];
    expect(item.evidence).toMatch(/^Customer: "Hello, I am planning a long trip.*…"$/);
    expect(item.evidence!.length - `Customer: ""`.length).toBe(80);
  });

  it("confirms items under the chat lock: unlocks the decision, stores the branch, audits ids only, and answers the panel", async () => {
    const { chiew } = await g.people();
    await nadia();
    await verify();
    g.events.length = 0;
    const r = await confirm(chiew, "C-1001", { itemId: "v3" });
    expect(r.statusCode).toBe(200);
    const body = ChatActionResponse.parse(r.json());
    expect(body.chatId).toBe("C-1001");
    expect(body.panel.guidance!.playbook!.next).toMatchObject({ id: "s1", kind: "decision", status: "confirm", branches: [{ when: "The trip is 7 days or less", then: expect.any(String) }, { when: "The trip is longer than 7 days", then: expect.any(String) }] });
    expect(g.events).toContainEqual({ type: "airis.updated", chatId: "C-1001" });
    expect(JSON.parse(g.chatRow("C-1001").state).playbook).toEqual({ "PB-2001:v1": { v3: { branch: null, at: expect.any(String) } } });

    expect((await confirm(chiew, "C-1001", { itemId: "s1" })).statusCode).toBe(400);
    expect((await confirm(chiew, "C-1001", { itemId: "s1", branch: 2 })).statusCode).toBe(400);
    const chosen = ChatActionResponse.parse((await confirm(chiew, "C-1001", { itemId: "s1", branch: 1 })).json());
    const s1 = chosen.panel.guidance!.playbook!.items.find((i) => i.id === "s1")!;
    expect(s1).toMatchObject({ status: "done", doneBy: "agent", chosenBranch: 1 });
    expect(chosen.panel.guidance!.playbook!.next).toMatchObject({ id: "s2", status: "next" });

    const audit = g.audits("playbook.item_confirmed").map((a) => [a.actor, a.target, JSON.parse(a.payload!)]);
    expect(audit).toEqual([
      ["chiew", "C-1001", { chatId: "C-1001", playbookId: "PB-2001", version: 1, itemId: "v3", branch: null }],
      ["chiew", "C-1001", { chatId: "C-1001", playbookId: "PB-2001", version: 1, itemId: "s1", branch: 1 }],
    ]);
  });

  it("refuses items Daisy checks itself (409), unknown chats and items (404), and chats with no playbook (404)", async () => {
    const { chiew } = await g.people();
    await nadia();
    for (const item of ["v1", "v2", "s2", "s4"]) {
      const r = await confirm(chiew, "C-1001", { itemId: item });
      expect([item, r.statusCode, r.json().error]).toEqual([item, 409, "Daisy checks this from the conversation or system records"]);
    }
    expect((await confirm(chiew, "C-1001", { itemId: "zz" })).statusCode).toBe(404);
    expect((await confirm(chiew, "C-9999", { itemId: "v3" })).statusCode).toBe(404);
    expect((await confirm(chiew, "C-1001", {})).statusCode).toBe(400);
    await g.say(PHONES.priya, "Hi, I would like to know about your plans.");
    const priya = (await g.app.ctx.db.select().from(schema.chats).all()).find((c) => c.customerId === "cus-priya")!;
    const none = await confirm(chiew, priya.id, { itemId: "v3" });
    expect([none.statusCode, none.json().error]).toEqual([404, "No playbook applies to this chat"]);
    expect(g.audits("playbook.item_confirmed")).toHaveLength(0);
  });

  it("ticks 'case opened' from system data and 'state the price' from what the agent said", async () => {
    await nadia();
    await verify();
    expect((await g.openCase("C-1001", "new")).statusCode).toBe(200);
    await g.post("/v1/chats/C-1001/messages", { text: "Asia Roam 7D is RM 38 for 7 days with 5 GB of data, and you are only charged once it starts." });
    await g.app.ctx.engine.settled();
    const items = (await g.panel("C-1001")).guidance!.playbook!.items;
    expect(items.find((i) => i.id === "s4")).toMatchObject({ status: "done", doneBy: "system" });
    expect(items.find((i) => i.id === "s2")).toMatchObject({ status: "done", doneBy: "conversation", evidence: expect.stringMatching(/^Agent: "Asia Roam 7D is RM 38/) });
    expect(items.find((i) => i.id === "s1")).toMatchObject({ status: "pending" });
  });

  it("limits guidance to the assigned agent's team, and gives none when the chat is unassigned or has no scenario", async () => {
    await nadia();
    g.app.ctx.db.update(schema.agents).set({ team: "Kirana Business Care" }).where(eq(schema.agents.id, "chiew")).run();
    const p = await g.panel("C-1001");
    expect(p.guidance!.goldCases.map((c) => c.goldCaseId)).toEqual(["GC-1008"]);
    expect(p.guidance!.playbook).toBeNull();
    g.app.ctx.db.update(schema.agents).set({ team: "Kirana Care EN" }).where(eq(schema.agents.id, "chiew")).run();
    // a chat nobody has taken carries no guidance
    await g.say(PHONES.meiLing, "My home WiFi keeps dropping every evening. I already restarted the router.");
    await g.say(PHONES.jason, "Where is my SIM?");
    await g.say(PHONES.priya, "What plans do you have?");
    const waiting = g.app.ctx.db.select().from(schema.chats).all().find((c) => !c.agentId);
    if (waiting) expect((await g.panel(waiting.id)).guidance).toBeNull();
    // a scenario whose intent is not in the taxonomy gives null
    g.app.ctx.db.update(schema.chats).set({ state: JSON.stringify({ ...JSON.parse(g.chatRow("C-1001").state), handover: { path: "x", summary: "x", intent: "unknown_intent", language: "English" } }) }).where(eq(schema.chats.id, "C-1001")).run();
    expect((await g.panel("C-1001")).guidance).toBeNull();
  });

  it("still returns guidance on a closed chat", async () => {
    await nadia();
    const closed = await g.post("/v1/chats/C-1001/close", { reason: "resolved" });
    expect(closed.statusCode).toBe(200);
    const p = await g.panel("C-1001");
    expect(p.closed).not.toBeNull();
    expect(p.guidance!.goldCases.map((c) => c.goldCaseId)).toEqual(["GC-1001", "GC-1002"]);
    expect(p.guidance!.playbook!.items.every((i) => ["conversation", "system", "agent"].includes(i.checkSource))).toBe(true);
    const prefill = await (await g.people()).chiew.get("/v1/gold-cases/prefill?sourceType=resolved_case&sourceRef=DEMO-104233");
    expect(prefill.json().sourceLabel).toMatch(/^Resolved Case DEMO-104233 · Roaming › Activation · Closed /);
    expect(prefill.json()).toMatchObject({ categoryId: "roaming", scenarioId: "roaming-activation" });
  });

  it("removes a withdrawn Gold Case and the suspended playbook from the card at once", async () => {
    const { daniel } = await g.people();
    await nadia();
    expect((await g.panel("C-1001")).guidance!.goldCases).toHaveLength(2);
    g.events.length = 0;
    await daniel.post("/v1/gold-cases/GC-1002/withdraw", { reason: "Prices changed, so this example is out of date." });
    const p = await g.panel("C-1001");
    expect(p.guidance!.goldCases.map((c) => c.goldCaseId)).toEqual(["GC-1001"]);
    expect(p.guidance!.playbook).toBeNull();
    expect(g.events.filter((e) => e.type === "guidance.updated").map((e) => (e as { reason: string }).reason)).toEqual(["withdrawn", "suspended"]);
    expect(AirisPanel.parse(p).guidance).toBeTruthy();
  });

  it("keeps a pending or returned Gold Case out of guidance until a second person approves it", async () => {
    const { chiew, aisyah, daniel } = await g.people();
    await g.online();
    await g.say(PHONES.meiLing, "My home WiFi keeps dropping every evening. I already restarted the router.");
    const chat = g.app.ctx.db.select().from(schema.chats).all().find((c) => c.customerId === "cus-mei")!;
    expect((await g.panel(chat.id)).guidance!.goldCases.map((c) => c.goldCaseId)).toEqual(["GC-1003", "GC-1004"]);
    const w = GoldWriteResponse.parse((await aisyah.post("/v1/gold-cases", { sourceType: "resolved_case", sourceRef: "DEMO-102841", categoryId: "broadband", scenarioId: "intermittent-connection", title: "Check the Router Lights First, Then Test the Line", recommendedHandling: "Ask the customer to read out the router lights.\nRun a line test.", appliesWhen: "A customer reports the connection dropping every evening.", exampleContent: null, exampleFileName: null, highlights: [], reviewerNotes: null, teamScope: ["Kirana Care EN"], identifiersRemoved: true })).json());
    expect((await g.panel(chat.id)).guidance!.goldCases.map((c) => c.goldCaseId)).toEqual(["GC-1003", "GC-1004"]);
    await daniel.post(`/v1/gold-cases/${w.id}/decision`, { decision: "approve" });
    expect((await g.panel(chat.id)).guidance!.goldCases.map((c) => c.goldCaseId)).toEqual([w.id, "GC-1003", "GC-1004"]);
    expect(chiew.id).toBe("chiew");
  });

  it("shows the new broadband playbook on Mei Ling's chat once a second person approves it, and ticks 'line check' from the conversation", async () => {
    const { aisyah, daniel } = await g.people();
    await g.online();
    await g.say(PHONES.meiLing, "My home WiFi keeps dropping every evening. I already restarted the router.");
    const chat = g.app.ctx.db.select().from(schema.chats).all().find((c) => c.customerId === "cus-mei")!;
    expect((await g.panel(chat.id)).guidance!.playbook).toBeNull();

    const drafted = PlaybookDraftResponse.parse((await aisyah.post("/v1/playbooks/draft", { categoryId: "broadband", scenarioId: "intermittent-connection", goldCaseIds: ["GC-1003", "GC-1004"] })).json());
    const filled = { ...drafted.draft, teamScope: ["Kirana Care EN"], steps: drafted.draft.steps.map((s) => ({ ...s, branches: s.branches.map((b, i) => ({ ...b, when: i === 0 ? "The line test passes" : "The line test shows a fault" })) })) };
    const sub = await aisyah.post("/v1/playbooks", filled);
    expect(sub.statusCode).toBe(201);
    expect((await g.panel(chat.id)).guidance!.playbook).toBeNull();
    await daniel.post("/v1/playbooks/PB-2002/decision", { decision: "approve" });

    const pb = (await g.panel(chat.id)).guidance!.playbook!;
    expect(pb).toMatchObject({ playbookId: "PB-2002", title: "Intermittent Connection on All Devices" });
    expect(pb.items.find((i) => i.id === "v2")).toMatchObject({ status: "done", doneBy: "conversation" });
    expect(pb.items.find((i) => i.id === "s1")!.status).not.toBe("done");
    await g.post(`/v1/chats/${chat.id}/messages`, { text: "I am running a line test from the Fibre tools now." });
    await g.app.ctx.engine.settled();
    expect((await g.panel(chat.id)).guidance!.playbook!.items.find((i) => i.id === "s1")).toMatchObject({ status: "done", doneBy: "conversation", evidence: expect.stringMatching(/^Agent: "I am running a line test/) });
    // sample decision pick for the new playbook
    const { chiew } = await g.people();
    const decisionItem = (await g.panel(chat.id)).guidance!.playbook!.items.find((i) => i.kind === "decision")!;
    expect(decisionItem.branches.map((b) => b.when)).toEqual(["The line test passes", "The line test shows a fault"]);
    expect(chiew.id).toBe("chiew");
  });

  it("prefers the newest approved playbook for the scenario", async () => {
    const { aisyah, daniel } = await g.people();
    await aisyah.post("/v1/playbooks", pbBody());
    await daniel.post("/v1/playbooks/PB-2002/decision", { decision: "approve" });
    await aisyah.post("/v1/playbooks", pbBody({ title: "Intermittent Connection, Second Version" }));
    await daniel.post("/v1/playbooks/PB-2003/decision", { decision: "approve" });
    await g.online();
    await g.say(PHONES.meiLing, "My home WiFi keeps dropping every evening. I already restarted the router.");
    const chat = g.app.ctx.db.select().from(schema.chats).all().find((c) => c.customerId === "cus-mei")!;
    expect((await g.panel(chat.id)).guidance!.playbook!.playbookId).toBe("PB-2003");
  });
});

describe("Agent Assist: guidance.updated reaches every signed-in session", () => {
  let app: App;
  let base: string;
  beforeEach(async () => {
    app = await makeTestApp();
    await app.listen({ port: 0, host: "127.0.0.1" });
    base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  });
  afterEach(async () => {
    await app.close();
  });

  async function read(res: Response, done: (t: string) => boolean, ms = 4000) {
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let text = "";
    const deadline = Date.now() + ms;
    while (Date.now() < deadline && !done(text)) {
      const chunk = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), 200))]);
      if (chunk && !chunk.done) text += dec.decode(chunk.value);
      if (chunk?.done) break;
    }
    await reader.cancel();
    return text;
  }

  it("is delivered to a stream filtered to one agent and to an unfiltered stream", async () => {
    const chiew = Session.parse(await (await fetch(`${base}/v1/auth/demo`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "simulator" }) })).json());
    const daniel = await signIn(app, "daniel");
    const filtered = await fetch(`${base}/v1/events?token=${chiew.token}&agent=chiew`);
    const open = await fetch(`${base}/v1/events?token=${chiew.token}`);
    const a = read(filtered, (t) => t.includes("event: guidance.updated"));
    const b = read(open, (t) => t.includes("event: guidance.updated"));
    await daniel.post("/v1/gold-cases/GC-1002/withdraw", { reason: "Prices changed, so this example is out of date." });
    for (const text of await Promise.all([a, b])) {
      expect(text).toContain(`event: guidance.updated\ndata: {"type":"guidance.updated","kind":"gold_case","id":"GC-1002","reason":"withdrawn"}`);
      expect(text).toContain(`"kind":"playbook","id":"PB-2001","reason":"suspended"`);
    }
  });
});
