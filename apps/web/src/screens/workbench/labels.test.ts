import { describe, expect, it } from "vitest";
import { CaseAction } from "@dairis/contracts";
import { blockReasonLabel, caseActionLabel, closeReasonLabel, intentLabel } from "./labels";

describe("labels", () => {
  it("maps every case action to Case Check copy", () => {
    expect(caseActionLabel("new")).toBe("New Case");
    expect(caseActionLabel("reopen")).toBe("Reopened Case");
    expect(caseActionLabel("follow_up")).toBe("Follow-Up on Open Case");
    for (const a of CaseAction.options) expect(caseActionLabel(a)).not.toMatch(/_|^[a-z]/);
  });
  it("maps close reasons and never shows an underscore", () => {
    expect(closeReasonLabel("pending_technician")).toBe("Pending Technician");
    expect(closeReasonLabel("abuse_policy")).toBe("Abuse Policy");
    expect(closeReasonLabel("no_response")).toBe("No Response");
    expect(closeReasonLabel("some_new_code")).toBe("some new code");
  });
  it("maps block reasons to copy and humanises unknown codes", () => {
    expect(blockReasonLabel("unconfirmed_promise")).toBe("This makes a promise we cannot confirm.");
    expect(blockReasonLabel("unprofessional_language")).toBe("This reply is not professional.");
    expect(blockReasonLabel("check_unavailable")).toBe("The message check is unavailable.");
    expect(blockReasonLabel("some_new_code")).toBe("Some new code.");
  });
  it("humanises intents", () => {
    expect(intentLabel("roaming_activation")).toBe("Roaming activation");
    expect(intentLabel("sim_delivery_status")).toBe("SIM delivery status");
    expect(intentLabel("connection_fault")).toBe("Connection fault");
    expect(intentLabel("plan_information")).toBe("Plan information");
  });
});
