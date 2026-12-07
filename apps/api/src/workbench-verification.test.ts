import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { SendMessageResponse } from "@dairis/contracts";
import { schema } from "@dairis/db";
import { PHONES, useWorkbenchApp } from "./workbench.helpers.js";

const h = useWorkbenchApp();
const { post, online, say, chat, nadiaAtPromise } = h;

describe("verification labels", () => {
  it("Nadia's three answers carry derived labels; other messages carry null; no answer values are stored", async () => {
    await nadiaAtPromise();
    const c = await chat("C-1001");
    const labelled = c.messages.filter((m) => m.verificationCheck);
    expect(labelled.map((m) => [m.sender, m.text, m.verificationCheck])).toEqual([
      ["customer", "[Answer: date of birth]", "Date of birth"],
      ["customer", "[Answer: NRIC last 4]", "NRIC last 4"],
      ["customer", "[Answer: postcode]", "Postcode"],
    ]);
    for (const m of c.messages.filter((x) => !x.verificationCheck)) expect(m.verificationCheck).toBeNull();
    // the engine's token form from the simulator (lower case) maps to the same labels
    const raw = h.app.ctx.db.select().from(schema.messages).all().map((m) => m.text).join("\n") + JSON.stringify(c);
    const full = h.app.ctx.db.select().from(schema.customers).where(eq(schema.customers.id, "cus-nadia")).get()!.nricFull;
    expect(raw).not.toContain(full);
    expect(raw).not.toContain(full.slice(-4));
    expect(raw).not.toMatch(/\b\d{6}-\d{2}-\d{4}\b/);
    const sent = SendMessageResponse.parse((await post("/v1/chats/C-1001/messages", { text: "Asia Roam is RM 38 for 7 days." })).json());
    expect(sent.message?.verificationCheck).toBeNull();
  });

  it("a lower-case placeholder still gets the scenario's label", async () => {
    await online();
    await say(PHONES.nadia, "Hello");
    await say(PHONES.nadia, "[answer: nric last 4]");
    const m = (await chat("C-1001")).messages.at(-1)!;
    expect(m.verificationCheck).toBe("NRIC last 4");
  });
});
