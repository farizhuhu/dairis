import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeMailpit, type FakeMailpit } from "../../../tests/support/fake-mailpit";
import { MailpitClient, caseIdFromSubject, customerEmail, renderMessage, sendMail } from "./index";

let box: FakeMailpit;
beforeAll(async () => {
  box = await startFakeMailpit();
});
afterAll(() => box.stop());

describe("mail helpers", () => {
  it("builds synthetic lower-case customer addresses on a demo-only domain", () => {
    expect(customerEmail("Nadia A.")).toBe("nadia.a@customers.kirana.demo");
    expect(customerEmail("Mei Ling T.")).toBe("mei.t@customers.kirana.demo");
    expect(customerEmail("Farid Hamdan")).toBe("farid.hamdan@customers.kirana.demo");
  });

  it("reads the case id from a subject, with or without Re:", () => {
    expect(caseIdFromSubject("How did we do? (Case DEMO-104233)")).toBe("DEMO-104233");
    expect(caseIdFromSubject("Re: How did we do? (Case DEMO-103655)")).toBe("DEMO-103655");
    expect(caseIdFromSubject("Hello")).toBeNull();
  });

  it("sends over SMTP and reads back through the Mailpit REST subset, including non-ASCII text", async () => {
    const text = "Hi, it’s “fixed”. Thank you!\n\n> quoted line\n.\n..dots";
    const sent = await sendMail({ host: "127.0.0.1", port: box.smtpPort }, { from: "a@kirana.demo", to: "b@customers.kirana.demo", subject: "Re: How did we do? (Case DEMO-1)", text });
    expect(sent.messageId).toMatch(/^<.+@kirana\.demo>$/);
    const client = new MailpitClient(box.apiUrl);
    const [summary] = await client.list();
    expect(summary).toMatchObject({ Read: false, Subject: "Re: How did we do? (Case DEMO-1)", From: { Address: "a@kirana.demo" }, To: [{ Address: "b@customers.kirana.demo" }] });
    expect((await client.get(summary.ID)).Text).toBe(text);
    await client.markRead([summary.ID]);
    expect((await client.list())[0].Read).toBe(true);
  });

  it("reports a server that is not there as a readable error", async () => {
    await expect(sendMail({ host: "127.0.0.1", port: 1, timeoutMs: 500 }, { from: "a@x.demo", to: "b@x.demo", subject: "s", text: "t" })).rejects.toThrow(/not reachable/);
    await expect(new MailpitClient("http://127.0.0.1:1", 500).list()).rejects.toThrow();
  });

  it("renders a base64 body so no line can start a dot or break the DATA command", () => {
    const { raw } = renderMessage({ from: "a@x.demo", to: "b@x.demo", subject: "s", text: "x\r\n.\r\ny" });
    expect(raw).not.toMatch(/\r\n\.\r\n/);
    expect(raw).toContain("Content-Transfer-Encoding: base64");
  });
});
