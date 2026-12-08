import { describe, expect, it } from "vitest";
import { waitLabel, waitShort } from "./waitLabel";

describe("waitLabel", () => {
  it("counts seconds under a minute and minutes from a minute on, in Title Case", () => {
    expect([waitLabel(0), waitLabel(47), waitLabel(59), waitLabel(60), waitLabel(179), waitLabel(180)]).toEqual(["Waiting 0 Sec", "Waiting 47 Sec", "Waiting 59 Sec", "Waiting 1 Min", "Waiting 2 Min", "Waiting 3 Min"]);
  });
});

describe("waitShort", () => {
  it("is the short pill text under the face, in Title Case", () => {
    expect([waitShort(0), waitShort(47), waitShort(60), waitShort(179), waitShort(240)]).toEqual(["0 Sec", "47 Sec", "1 Min", "2 Min", "4 Min"]);
  });
});
