import { describe, expect, it } from "vitest";
import { PHONES, useWorkbenchApp } from "./workbench.helpers.js";

const h = useWorkbenchApp();
const { online, say, journey, ticket, openCase } = h;

describe("journey summary and ticket statuses", () => {
  it("counts from contact records (no chat yet) and reports ticket statuses", async () => {
    const nadia = await journey("cus-nadia");
    expect(nadia.summary).toEqual({ contacts: 2, channels: 2, days: 9 });
    expect(nadia.contacts.map((c) => c.date)).toEqual(["2026-11-28", "2026-12-02"]);
    expect(nadia.contacts.map((c) => [c.ticketId, c.ticketStatus])).toEqual([[null, null], ["DEMO-103871", "resolved"]]);
    expect(nadia.caseCheck).toMatchObject({ linkedTicket: "DEMO-103871", linkedTicketStatus: "resolved" });
    expect(nadia.headline).toBe("2 contacts · 2 channels · 8 days");

    expect((await journey("cus-mei")).summary).toEqual({ contacts: 4, channels: 3, days: 6 }); // survey reply by email counts as email
    expect((await journey("cus-mei")).caseCheck?.linkedTicketStatus).toBe("disputed");
    const jason = await journey("cus-jason");
    expect(jason.summary).toEqual({ contacts: 2, channels: 2, days: 7 });
    expect(jason.caseCheck?.linkedTicketStatus).toBe("open");
    const priya = await journey("cus-priya");
    expect(priya.summary).toEqual({ contacts: 0, channels: 0, days: 0 });
    expect(priya.caseCheck?.linkedTicketStatus).toBeNull();
  });

  it("ticket status follows the table", async () => {
    await online();
    await say(PHONES.meiLing, "My WiFi drops");
    await openCase("C-1002", "reopen");
    const mei = await journey("cus-mei");
    expect(mei.caseCheck?.linkedTicketStatus).toBe("open");
    expect(mei.contacts.find((c) => c.ticketId === "DEMO-103655")?.ticketStatus).toBe("open");
    // With today's chat in the list, the counts include it (WhatsApp self-service and WhatsApp count as one channel).
    expect(mei.summary).toEqual({ contacts: 5, channels: 4, days: 6 });
  });
});
