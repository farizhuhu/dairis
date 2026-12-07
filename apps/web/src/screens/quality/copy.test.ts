import { describe, expect, it } from "vitest";
import type { ReviewQueueItem } from "@dairis/contracts";
import { titleCase, sentenceCase } from "../../ui";
import { QUALITY_COPY } from "./copy";
import { SURVEY_COPY } from "../survey/copy";
import { inQaRange, mergeQueue } from "./useQuality";

const headings = (o: unknown): string[] => (typeof o === "string" ? [o] : Array.isArray(o) ? o.flatMap(headings) : o && typeof o === "object" ? Object.values(o).flatMap(headings) : []);

describe("screen copy", () => {
  it("keeps headings, buttons, tabs and table headers in Title Case", () => {
    const { tabs, spendHeading, spendHead, routedHeading, caseHeading, qaCostLabel, caseHead, improvementsHeading, improvementsHead, queueHeading, uphold, distilHeading, changesHeading, title } = QUALITY_COPY;
    for (const t of headings([tabs.map((x) => x.label), spendHeading, spendHead, routedHeading, caseHeading, qaCostLabel, caseHead, improvementsHeading, improvementsHead, queueHeading, uphold, distilHeading, changesHeading, title])) {
      expect(titleCase(t)).toBe(t);
    }
    const { title: st, mailbox, readMailbox, mailboxRead, mailboxReadResult, insightHeading, approve, cards } = SURVEY_COPY;
    for (const t of headings([st, mailbox, readMailbox, mailboxRead, mailboxReadResult, insightHeading, approve, cards])) expect(titleCase(t)).toBe(t);
  });
  it("starts every caption and sentence with a capital, also after a middle dot", () => {
    for (const t of headings([SURVEY_COPY.captions, QUALITY_COPY.queueCaption, QUALITY_COPY.caseCaption, QUALITY_COPY.voiceHint, QUALITY_COPY.recalculating])) {
      expect(sentenceCase(t)).toBe(t);
      expect(t).not.toBe(t.toLowerCase());
    }
  });
});

describe("QA cost input", () => {
  it("accepts whole ringgit from 1,000 to 20,000 only", () => {
    expect([999, 1000, 4500, 20000, 20001, 4500.5].map(inQaRange)).toEqual([false, true, true, true, false, false]);
  });
});

describe("review queue merge", () => {
  const item = (id: string, status: ReviewQueueItem["status"]): ReviewQueueItem => ({ id, channel: "Voice", agentName: "A", referenceConfidence: 0.7, finding: "f", evidence: "e", status, suggestedOverride: { reason: "r", explanation: "x" }, result: null });
  it("keeps completed cards on screen and adds new pending ones", () => {
    const shown = [item("EV-1", "upheld"), item("EV-2", "pending"), item("EV-3", "pending")];
    const merged = mergeQueue(shown, [item("EV-3", "pending"), item("EV-4", "pending")]);
    expect(merged.map((m) => `${m.id}:${m.status}`)).toEqual(["EV-1:upheld", "EV-3:pending", "EV-4:pending"]);
  });
});
