import { describe, expect, it } from "vitest";
import { loadScenarios } from "@dairis/scenarios";
import { detectException, holdDue, isGreetingOnly, isWaitingNote, mergeParts, missingQuestions, nameWords, topicChanged, listsOf, type HoldPart } from "./rules.js";

const sc = loadScenarios();
const lists = listsOf({ scenarios: sc });
const exceptions = sc.waCost.exceptions;
const NADIA = nameWords("Nadia Aziz");
const T = Date.parse("2026-12-07T10:00:00.000Z");
const at = (s: number) => new Date(T + s * 1000).toISOString();
const part = (s: number, text: string, kind: HoldPart["kind"] = "reply"): HoldPart => ({ text, at: at(s), kind });

describe("greeting-only (FR2)", () => {
  it("accepts greetings and thanks in English, ignoring punctuation, case, emoji and the customer's name", () => {
    for (const t of ["Hi Nadia, thanks for waiting!", "Hi Nadia!", "HELLO", "Good morning, Nadia 😊", "Thank you so much!!", "Hi and thanks so much again", "Hello! Thank you for contacting Kirana Mobile.", "You're welcome", "Hi, Nadia Aziz."]) expect(isGreetingOnly(t, NADIA, lists), t).toBe(true);
  });
  it("accepts Bahasa Malaysia greetings", () => {
    for (const t of ["Hai, terima kasih kerana menunggu.", "Selamat pagi Nadia", "Terima kasih!", "Sama-sama 🙏"]) expect(isGreetingOnly(t, NADIA, lists), t).toBe(true);
  });
  it("rejects a reply with content, in English and Bahasa Malaysia", () => {
    for (const t of ["Hi Nadia, Asia Roam is RM 38", "Hi, your bill is higher this month", "Terima kasih, pelan anda telah dikemas kini", "Hello, I will check", "Hi 3 times"]) expect(isGreetingOnly(t, NADIA, lists), t).toBe(false);
  });
  it("needs a greeting phrase, and at most 12 words", () => {
    expect(isGreetingOnly("Nadia", NADIA, lists)).toBe(false);
    expect(isGreetingOnly("and the", NADIA, lists)).toBe(false);
    expect(isGreetingOnly("hi ".repeat(13), [], lists)).toBe(false);
    expect(isGreetingOnly("hi ".repeat(12), [], lists)).toBe(true);
  });
  it("removes only the customer's name words", () => {
    expect(isGreetingOnly("Hi Jason", nameWords("Jason Lim"), lists)).toBe(true);
    expect(isGreetingOnly("Hi Jason", NADIA, lists)).toBe(false);
    expect(nameWords("Mei Ling T.")).toEqual(["mei", "ling"]);
  });
});

describe("waiting note (FR4)", () => {
  it("matches the YAML phrases in English and Bahasa Malaysia, with or without a greeting", () => {
    for (const t of ["Let me check that for you.", "Let me check the price for you.", "Please hold on.", "One moment please", "Hi Nadia, let me check", "Sebentar ya", "Mohon tunggu sebentar.", "Saya semak dulu 🙏"]) expect(isWaitingNote(t, NADIA, lists), t).toBe(true);
  });
  it("rejects a note that carries other content, and a plain greeting", () => {
    for (const t of ["Let me check: Asia Roam is RM 38", "One moment, your bill is RM 89", "Hi Nadia!", "Roaming costs RM 38"]) expect(isWaitingNote(t, NADIA, lists), t).toBe(false);
  });
});

describe("exceptions (FR6)", () => {
  const kind = (t: string, rules = exceptions) => detectException(t, rules);
  it("link, document, payment and legal", () => {
    expect(kind("Track it here: https://example.test/track")).toBe("link");
    expect(kind("See www.kirana.example/plans")).toBe("link");
    expect(kind("[Document: Roaming price list.pdf]")).toBe("document");
    expect(kind("Please pay by bank transfer to the account number below")).toBe("payment");
    expect(kind("Use DuitNow or FPX")).toBe("payment");
    expect(kind("Charges are subject to change. Terms and conditions apply.")).toBe("legal");
  });
  it("matches whole words only and ignores case", () => {
    expect(kind("We will pay tomorrow")).toBeNull();
    expect(kind("HTTPS://X.TEST")).toBe("link");
    expect(kind("Asia Roam is RM 38 for 7 days.")).toBeNull();
  });
  it("a switched-off exception no longer applies, and its patterns are editable", () => {
    expect(kind("https://x.test", exceptions.map((e) => (e.kind === "link" ? { ...e, enabled: false } : e)))).toBeNull();
    expect(kind("Pay via SurePay", exceptions.map((e) => (e.kind === "payment" ? { ...e, patterns: [...e.patterns, "SurePay"] } : e)))).toBe("payment");
  });
  it("topic change needs two known classifications that differ", () => {
    expect(topicChanged("roaming-price-inquiry", "roaming-activation")).toBe(true);
    expect(topicChanged("roaming-activation", "roaming-activation")).toBe(false);
    expect(topicChanged(null, "roaming-activation")).toBe(false);
    expect(topicChanged("roaming-activation", undefined)).toBe(false);
  });
});

describe("merge and due times", () => {
  it("joins parts with a blank line and drops a waiting note once a later part exists", () => {
    expect(mergeParts([part(0, "A."), part(5, "B.")])).toBe("A.\n\nB.");
    expect(mergeParts([part(0, "Let me check.", "waiting_note"), part(5, "The price is RM 38.")])).toBe("The price is RM 38.");
    expect(mergeParts([part(0, "Let me check.", "waiting_note")])).toBe("Let me check.");
    expect(mergeParts([part(0, "One moment.", "waiting_note"), part(2, "Let me check.", "waiting_note")])).toBe("Let me check.");
  });
  it("is due hold seconds after the newest part, and 45 s after the first for a lone waiting note", () => {
    const t = { holdSeconds: 10, waitingNoteMaxHoldSeconds: 45 };
    expect(holdDue([part(0, "A")], t)).toEqual({ dueAt: at(10), capAt: at(60), reason: "hold" });
    expect(holdDue([part(0, "A"), part(7, "B")], t).dueAt).toBe(at(17));
    expect(holdDue([part(0, "Let me check.", "waiting_note")], t)).toEqual({ dueAt: at(45), capAt: at(60), reason: "waiting_note" });
    expect(holdDue([part(0, "Wait.", "waiting_note"), part(20, "Wait more.", "waiting_note")], t).dueAt).toBe(at(45));
    expect(holdDue([part(0, "Wait.", "waiting_note"), part(20, "Answer")], t)).toMatchObject({ dueAt: at(30), reason: "hold" });
  });
  it("never lasts beyond 60 s from the first part", () => {
    const t = { holdSeconds: 10, waitingNoteMaxHoldSeconds: 60 };
    expect(holdDue([part(0, "A"), part(55, "B")], t).dueAt).toBe(at(60));
    expect(holdDue([part(0, "Wait", "waiting_note")], { holdSeconds: 10, waitingNoteMaxHoldSeconds: 60 }).dueAt).toBe(at(60));
  });
});

describe("bundled questions (FR5)", () => {
  const qs = ["Is your delivery address still the one on your account?", "Will someone be home to receive the parcel?", "Would you like the tracking link here on WhatsApp?"];
  it("returns the questions the draft leaves out when it asks one of them", () => {
    expect(missingQuestions("Is your delivery address still the one on your account?", qs)).toEqual([qs[1], qs[2]]);
    expect(missingQuestions("Will someone be at home to receive the parcel? Thanks.", qs)).toEqual([qs[0], qs[2]]);
  });
  it("returns nothing when the draft asks none or all of them", () => {
    expect(missingQuestions("Your SIM was dispatched on 3 Dec.", qs)).toEqual([]);
    expect(missingQuestions(qs.join(" "), qs)).toEqual([]);
  });
});
