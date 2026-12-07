import { describe, expect, it } from "vitest";
import { CaseAction } from "@dairis/contracts";
import { caseActionLabel, closeReasonLabel } from "./labels";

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
    expect(closeReasonLabel("some_new_code")).toBe("some new code");
  });
});
