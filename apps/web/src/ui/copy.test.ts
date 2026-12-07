import { describe, expect, it } from "vitest";
import { sentenceCase, titleCase } from "./copy";

describe("titleCase", () => {
  it("keeps small words lower-case unless first", () => {
    expect(titleCase("quality and roi of the agents")).toBe("Quality and ROI of the Agents");
    expect(titleCase("the end")).toBe("The End");
  });
  it("keeps acronyms upper-case", () => {
    expect(titleCase("api call for nric check")).toBe("API Call for NRIC Check");
    expect(titleCase("qa sse id ai")).toBe("QA SSE ID AI");
  });
  it("capitalises each part of a hyphenated word", () => {
    expect(titleCase("follow-up on open case")).toBe("Follow-Up on Open Case");
    expect(titleCase("check-in")).toBe("Check-In");
    expect(titleCase("up-to-date")).toBe("Up-to-Date");
    expect(titleCase("end-to-end")).toBe("End-to-End");
  });
  it("capitalises after a colon", () => {
    expect(titleCase("step one: the plan")).toBe("Step One: The Plan");
  });
  it("leaves camel-case words and codes unchanged", () => {
    expect(titleCase("WhatsApp")).toBe("WhatsApp");
    expect(titleCase("DEMO-104240")).toBe("DEMO-104240");
    expect(titleCase("EV-2041")).toBe("EV-2041");
    expect(titleCase("sent by email")).toBe("Sent by Email");
  });
  it("never leaves all-lowercase text", () => {
    expect(titleCase("sign in to daisy")).toBe("Sign in to Daisy");
  });
});

describe("sentenceCase", () => {
  it("capitalises start and each segment after a dot separator", () => {
    expect(sentenceCase("simulated data · fictional customers")).toBe("Simulated data · Fictional customers");
  });
  it("keeps acronyms upper-case", () => {
    expect(sentenceCase("the api returned an nric mask")).toBe("The API returned an NRIC mask");
  });
});
