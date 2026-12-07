import { afterEach, describe, expect, it, vi } from "vitest";
import { getAirisPanel, getChat, revealField, signInDemo } from "./client";
import { redact, shortBody } from "./lastCall";

const reply = (status: number, body: unknown) => vi.fn(async () => ({ status, json: async () => body }) as Response);
afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("reports routes that are not built yet as unavailable, without throwing", async () => {
    vi.stubGlobal("fetch", reply(404, { error: "Not found" }));
    const r = await getAirisPanel("C-1001");
    expect(r).toMatchObject({ ok: false, status: 404, unavailable: true });
    vi.stubGlobal("fetch", reply(501, { error: "Not implemented" }));
    expect(await getAirisPanel("C-1001")).toMatchObject({ ok: false, unavailable: true });
  });

  it("returns the 403 for an early reveal as a normal result", async () => {
    vi.stubGlobal("fetch", reply(403, { error: "Verify identity first" }));
    expect(await revealField("C-1001", "nric")).toMatchObject({ ok: false, status: 403, unavailable: false, error: "Verify identity first" });
  });

  it("treats Live Production 403 as a failure that stores nothing", async () => {
    vi.stubGlobal("fetch", reply(403, { error: "Live Production is not enabled. Use Simulator mode." }));
    const r = await signInDemo({ mode: "production", email: "a@b.co" });
    expect(r.ok).toBe(false);
  });

  it("flags a response that does not match the contract", async () => {
    vi.stubGlobal("fetch", reply(200, { nope: true }));
    expect(await getChat("C-1001")).toMatchObject({ ok: false, unavailable: false });
  });

  it("survives a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await getChat("C-1001")).toMatchObject({ ok: false, status: 0 });
  });
});

describe("API bar text", () => {
  it("hides tokens and revealed values", () => {
    expect(JSON.stringify(redact({ token: "abc", agentId: "chiew", value: "900314-18-5126", ttlSeconds: 3 }))).toBe('{"token":"[hidden]","agentId":"chiew","value":"[hidden]","ttlSeconds":3}');
  });
  it("shortens long bodies", () => {
    expect(shortBody("x".repeat(400)).length).toBe(150);
  });
});
