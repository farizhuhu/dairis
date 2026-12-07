import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentView } from "@dairis/contracts";
import { schema } from "@dairis/db";
import { makeTestApp, PHONES, waPayload } from "./testing.js";
import type { App } from "./app.js";

let app: App;
beforeEach(async () => { app = await makeTestApp({ AIRIS_AUTO_DELAY_MS: 0 }); });
afterEach(async () => { await app.close(); });

const get = async () => AgentView.parse((await app.inject("/v1/agents/chiew")).json());

describe("GET /v1/agents/:id", () => {
  it("returns status, slots and the used count, with no audit row", async () => {
    const before = app.ctx.db.select().from(schema.auditEvents).all().length;
    const a = await get();
    expect(a).toMatchObject({ id: "chiew", status: "offline", maxSlots: 3, usedSlots: 0 });
    expect(app.ctx.db.select().from(schema.auditEvents).all().length).toBe(before);
  });

  it("counts every assigned, non-ended chat, including Pulse Check", async () => {
    await app.inject({ method: "POST", url: "/v1/agents/chiew/status", payload: { status: "available" } });
    await app.inject({ method: "POST", url: "/v1/channels/whatsapp/webhook", payload: waPayload(PHONES.nadia, "I’m going to Tokyo next week, will my data work?") as object });
    const a = await get();
    expect(a.status).toBe("available");
    expect(a.usedSlots).toBe(1);
    const chat = (await app.inject("/v1/chats/C-1001")).json();
    expect(chat.section).toBe("pulse");
  });

  it("returns 404 for an unknown agent", async () => {
    expect((await app.inject("/v1/agents/nobody")).statusCode).toBe(404);
  });
});
