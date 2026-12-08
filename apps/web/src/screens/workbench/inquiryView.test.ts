import { describe, expect, it } from "vitest";
import type { InquiryT } from "../../api/types";
import { chipStatus, detailsStatus, detectedCaption, highlightedType, inquiryCardChip, matchHeading, noMatchText, shortAccount } from "./inquiryView";

const inq = (o: Partial<InquiryT> = {}): InquiryT => ({ number: 2, topic: "Bill Query", accountName: "Kirana Postpaid 98", accountNoMasked: "KM-••••4411", nameMasked: "M•••", nricMasked: "••••", phoneMasked: "+60 12-••• 4411", relation: "same_owner", verified: false, verifyPassed: 0, of: 3, verifyRequested: false, authorisation: "not_needed", sourceMessageId: null, ...o });

describe("inquiry view helpers", () => {
  it("highlights the detected type only when the agent searched with Any", () => {
    expect(highlightedType("any", "phone")).toBe("phone");
    expect(highlightedType("any", "unknown")).toBe("any");
    expect(highlightedType("nric", "phone")).toBe("nric");
  });
  it("explains the pick under the chips for Any, and says nothing when the agent chose", () => {
    expect(detectedCaption("any", "phone")).toBe("Looks like a phone number, so Airis picked Phone. Tap another type to change it.");
    expect(detectedCaption("any", "account_no")).toContain("Airis picked Account No.");
    expect(detectedCaption("any", "unknown")).toMatch(/^Airis could not tell/);
    expect(detectedCaption("email", "email")).toBeNull();
  });
  it("heads the results and every sentence starts with a capital", () => {
    expect([matchHeading(0), matchHeading(1), matchHeading(3)]).toEqual(["No Match", "1 Match", "3 Matches"]);
    for (const t of [noMatchText("phone"), noMatchText("unknown")]) expect(t).toMatch(/^[A-Z]/);
  });
  it("shows a tick when verified, else Authorise for an unauthorised different owner, else Verify", () => {
    expect(chipStatus(inq({ verified: true }))).toEqual({ kind: "verified" });
    expect(chipStatus(inq({ relation: "third_party" }))).toMatchObject({ label: "Authorise" });
    expect(chipStatus(inq({ relation: "third_party", authorisation: "granted" }))).toMatchObject({ label: "Verify" });
    expect(chipStatus(inq())).toMatchObject({ label: "Verify" });
  });
  it("words the Customer Details status and the verification card chip from the inquiry", () => {
    expect(detailsStatus(inq({ verifyPassed: 1 }), false).label).toBe("Not Verified · 1 of 3 Checks");
    expect(detailsStatus(inq({ verified: true, verifyPassed: 3 }), false)).toEqual({ label: "Verified", tone: "ok" });
    expect(detailsStatus(undefined, true).label).toBe("Verified");
    expect(inquiryCardChip(inq({ verifyPassed: 2 }), 2)).toBe("In Progress (2/3)");
    expect(inquiryCardChip(inq({ verified: true, verifyPassed: 3 }), 3)).toBe("Verified (3/3)");
  });
  it("drops the brand from a short account name", () => { expect(shortAccount("Kirana Postpaid 98")).toBe("Postpaid 98"); expect(shortAccount("Other")).toBe("Other"); });
});
