import { describe, expect, it } from "vitest";
import { barPercent, formatPayback, formatPercent, formatRm, formatSen, formatTokens } from "./waFormat";

describe("WhatsApp cost formatters", () => {
  it("formats ringgit", () => {
    expect(formatRm(1234.5)).toBe("RM 1,234.50");
    expect(formatRm(0)).toBe("RM 0.00");
    expect(formatRm(-12.3)).toBe("−RM 12.30");
  });
  it("formats the per-message rate in sen", () => {
    expect(formatSen(0.0564)).toBe("5.64 sen");
  });
  it("formats payback months", () => {
    expect(formatPayback(1)).toBe("1 month");
    expect(formatPayback(2.44)).toBe("2.4 months");
    expect(formatPayback(12)).toBe("12 months");
    expect(formatPayback(null)).toBe("Not Yet");
  });
  it("formats shares, tokens and bars", () => {
    expect(formatPercent(0.4231)).toBe("42.3%");
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(12_340)).toBe("12.3 k");
    expect(barPercent(500, 1000)).toBe(50);
    expect(barPercent(2000, 1000)).toBe(100);
    expect(barPercent(5, 0)).toBe(0);
  });
});
