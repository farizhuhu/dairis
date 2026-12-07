import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WaBaseline, WaInterventionList, WaLlmCallList, WaOverview, WaReconciliation, WaRoi, WaServiceMessageList } from "@dairis/contracts";
import { schema } from "@dairis/db";
import { makeTestApp } from "../testing.js";
import { metaSaving, toCsv } from "./cost.js";
import type { App } from "../app.js";

let app: App;
beforeEach(async () => {
  app = await makeTestApp({ AIRIS_AUTO_DELAY_MS: 0 });
});
afterEach(async () => {
  await app.close();
});
const get = async (url: string) => (await app.inject(url)).json();
const audits = (a: string) => app.ctx.db.select().from(schema.auditEvents).all().filter((x) => x.action === a);

describe("ROI formula with the free allowance", () => {
  it("saves only the messages that would have been charged: max(0, sent + avoided - 1000) - max(0, sent - 1000)", () => {
    const rate = 0.0564;
    expect(metaSaving(1370, 231, 1000, rate)).toBeCloseTo(231 * rate, 10); // all above the allowance
    expect(metaSaving(900, 231, 1000, rate)).toBeCloseTo(131 * rate, 10); // straddles it
    expect(metaSaving(500, 231, 1000, rate)).toBe(0); // all inside the allowance
    expect(metaSaving(1370, 231, 1000, rate, false)).toBe(0); // before charging starts
  });
});

describe("overview", () => {
  it("counts per month and number against the 1,000 allowance and charges only from 1 Oct", async () => {
    const o = WaOverview.parse(await get("/v1/whatsapp-cost/overview"));
    expect(o.months.map((m) => [m.month, m.period])).toEqual([["2026-09", "baseline"], ["2026-10", "baseline"], ["2026-11", "pilot"], ["2026-12", "live"]]);
    for (const m of o.months) for (const n of m.byNumber) {
      expect(n.freeUsed).toBe(Math.min(n.serviceMessages, 1000));
      expect(n.charged).toBe(Math.max(0, n.serviceMessages - 1000) * (m.month >= "2026-10" ? 1 : 0));
      expect(n.metaCostRm).toBeCloseTo(n.charged * 0.0564, 2);
    }
    const sep = o.months[0];
    expect(sep.metaCostRm).toBe(0);
    expect(sep.byNumber.every((n) => !n.chargingActive)).toBe(true);
    expect(o.months[1].metaCostRm).toBeGreaterThan(0);
    // the history sits in the stated range: about 1,100 to 1,600 service messages per number in a full month
    for (const m of o.months.slice(0, 3)) for (const n of m.byNumber) expect(n.serviceMessages).toBeGreaterThan(1100), expect(n.serviceMessages).toBeLessThan(1600);
  });

  it("shows the pilot saving and the avoided replies falling where consolidation is on", async () => {
    const o = WaOverview.parse(await get("/v1/whatsapp-cost/overview"));
    const [, oct, nov, dec] = o.months;
    expect(oct.messagesAvoided).toBe(0);
    expect(oct.metaSavingRm).toBe(0);
    expect(nov.messagesAvoided).toBeGreaterThan(200);
    expect(nov.metaSavingRm).toBeGreaterThan(0);
    expect(nov.avoidableRate).toBeLessThan(oct.avoidableRate);
    expect(nov.llm.calls).toBeGreaterThan(0);
    expect(nov.llm.tokensCached).toBeGreaterThan(0);
    expect(nov.llm.fullHistoryTokensEst).toBeGreaterThan(nov.llm.tokensIn);
    expect(dec.messagesAvoided).toBeGreaterThan(0);
    expect(oct.llm.calls).toBe(0);
  });

  it("filters by queue and rejects an unknown one", async () => {
    const all = WaOverview.parse(await get("/v1/whatsapp-cost/overview"));
    const biz = WaOverview.parse(await get("/v1/whatsapp-cost/overview?queue=Kirana%20Business%20Care"));
    expect(biz.queue).toBe("Kirana Business Care");
    expect(biz.months[2].serviceMessages).toBeLessThan(all.months[2].serviceMessages);
    expect(biz.months[2].messagesAvoided).toBe(0); // not in the pilot
    expect((await app.inject("/v1/whatsapp-cost/overview?queue=Nowhere")).statusCode).toBe(400);
  });
});

describe("baseline (AU5)", () => {
  it("is locked with a stable sha256 over Sep and Oct, and is unaffected by live deliveries and Settings", async () => {
    const a = WaBaseline.parse(await get("/v1/whatsapp-cost/baseline"));
    expect(a).toMatchObject({ months: ["2026-09", "2026-10"], locked: true, lockedBy: "Rina K." });
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(a.method.phraseListsSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(a.figures).toHaveLength(4);
    expect(a.figures.find((f) => f.month === "2026-09")!.potentialSavingRm).toBe(0);
    await app.inject({ method: "PUT", url: "/v1/settings/reply-consolidation", payload: { exceptions: [{ kind: "link", label: "Link", enabled: false, patterns: ["x"] }] } });
    expect(WaBaseline.parse(await get("/v1/whatsapp-cost/baseline")).sha256).toBe(a.sha256);
  });

  it("refuses every change with 409 'The baseline is locked' and audits it", async () => {
    const r = await app.inject({ method: "PUT", url: "/v1/whatsapp-cost/baseline", payload: { months: ["2026-11"] } });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: "The baseline is locked" });
    expect(audits("whatsapp_cost.baseline_change_refused")).toHaveLength(1);
  });
});

describe("reconciliation (AU3)", () => {
  it("pins the statuses: matched, explained +4 on KM-BIZ November, not charged for September, invoice due for December", async () => {
    const r = WaReconciliation.parse(await get("/v1/whatsapp-cost/reconciliation"));
    expect(r.rows.map((x) => `${x.month} ${x.numberId} ${x.status}`)).toEqual([
      "2026-09 KM-CARE not_charged", "2026-09 KM-BIZ not_charged",
      "2026-10 KM-CARE matched", "2026-10 KM-BIZ matched",
      "2026-11 KM-CARE matched", "2026-11 KM-BIZ explained_variance",
      "2026-12 KM-CARE invoice_due", "2026-12 KM-BIZ invoice_due",
    ]);
    const biz = r.rows.find((x) => x.month === "2026-11" && x.numberId === "KM-BIZ")!;
    expect(biz).toMatchObject({ variance: 4, statusLabel: "Explained Variance", note: "4 marketing template messages billed to this number; not service replies.", invoiceNo: "ADA-SIM-2026-11-0002" });
    expect(biz.billed).toBe(biz.counted + 4);
    expect(biz.billedRm).toBeCloseTo(biz.billed! * 0.0564, 2);
    for (const x of r.rows.filter((y) => y.status === "matched")) expect(x.billed).toBe(x.counted);
    expect(r.rows[0].statusLabel).toBe("Not Charged (Before 1 Oct 2026)");
    expect(r.rows[6].statusLabel).toBe("Invoice Due Jan 2027");
  });
});

describe("ROI report", () => {
  it("adds up the months, reads the admin inputs, and shows payback as not reached when the net is negative", async () => {
    const r = WaRoi.parse(await get("/v1/whatsapp-cost/roi"));
    expect([r.fromMonth, r.toMonth]).toEqual(["2026-11", "2026-12"]);
    const line = (k: string) => r.lines.find((l) => l.key === k)!;
    expect(line("messages_avoided").value).toBe(r.monthly.reduce((a, m) => a + m.messagesAvoided, 0));
    expect(line("meta_saving").value).toBeCloseTo(r.monthly.reduce((a, m) => a + m.metaSavingRm, 0), 2);
    expect(line("running_cost").value).toBe(500);
    expect(line("dev_cost").value).toBe(18000);
    expect(line("meta_saving").drill).toEqual({ log: "interventions", query: { kind: "merged_sent" } });
    expect(line("llm_spend").value).toBeGreaterThan(0);
    expect(r.paybackMonths).toBeNull();
    expect(line("payback").valueLabel).toBe("Not Reached");
    // the admin inputs drive it
    await app.inject({ method: "PUT", url: "/v1/settings/reply-consolidation", payload: { devCostRm: 100, runningCostRmPerMonth: 0 } });
    const r2 = WaRoi.parse(await get("/v1/whatsapp-cost/roi"));
    expect(r2.lines.find((l) => l.key === "dev_cost")!.value).toBe(100);
    expect(r2.paybackMonths).toBeGreaterThan(0);
  });
});

describe("logs and exports", () => {
  it("pages the interventions 50 at a time, newest first, with filters", async () => {
    const p1 = WaInterventionList.parse(await get("/v1/whatsapp-cost/interventions"));
    expect(p1).toMatchObject({ page: 1, pageSize: 50 });
    expect(p1.items).toHaveLength(50);
    expect(p1.total).toBeGreaterThan(100);
    const p2 = WaInterventionList.parse(await get("/v1/whatsapp-cost/interventions?page=2"));
    expect(p2.items[0].id).not.toBe(p1.items[0].id);
    const f = WaInterventionList.parse(await get("/v1/whatsapp-cost/interventions?kind=merged_sent&month=2026-11"));
    expect(f.items.every((i) => i.kind === "merged_sent" && i.at.startsWith("2026-11") && !i.live)).toBe(true);
    expect(f.items.every((i) => i.messagesAvoided >= 1)).toBe(true);
    expect((await app.inject("/v1/whatsapp-cost/interventions?kind=nope")).statusCode).toBe(400);
  });

  it("lists LLM calls with live false for the seeded history, and service messages with the avoidable filter", async () => {
    const l = WaLlmCallList.parse(await get("/v1/whatsapp-cost/llm-calls?task=context_analysis"));
    expect(l.items.every((i) => i.task === "context_analysis" && i.live === false && i.chatId)).toBe(true);
    const hits = WaLlmCallList.parse(await get("/v1/whatsapp-cost/llm-calls?task=message_check&month=2026-11"));
    expect(hits.items.some((i) => i.cacheHit && i.tokensIn === 0)).toBe(true);
    const s = WaServiceMessageList.parse(await get("/v1/whatsapp-cost/service-messages?month=2026-10&numberId=KM-CARE&avoidable=true"));
    expect(s.items.every((i) => i.avoidableRule && i.month === "2026-10" && i.numberId === "KM-CARE")).toBe(true);
    expect(s.total).toBeGreaterThan(100);
  });

  it("exports CSV that opens in Excel, with a header row, the same filters, and an audit row each", async () => {
    const r = await app.inject("/v1/whatsapp-cost/export/interventions.csv?kind=merged_sent&month=2026-11");
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^text\/csv/);
    expect(r.headers["content-disposition"]).toContain("whatsapp-cost-interventions.csv");
    expect(r.body.startsWith("﻿\"id\",\"at\",\"chat_id\"")).toBe(true);
    const lines = r.body.trim().split("\r\n");
    const list = WaInterventionList.parse(await get("/v1/whatsapp-cost/interventions?kind=merged_sent&month=2026-11"));
    expect(lines).toHaveLength(list.total + 1);
    for (const k of ["llm-calls", "service-messages", "roi"]) expect((await app.inject(`/v1/whatsapp-cost/export/${k}.csv`)).statusCode).toBe(200);
    expect((await app.inject("/v1/whatsapp-cost/export/other.csv")).statusCode).toBe(404);
    const rows = audits("whatsapp_cost.exported");
    expect(rows).toHaveLength(4);
    expect(JSON.parse(rows[0].payload!)).toMatchObject({ kind: "interventions", rows: list.total, filters: { kind: "merged_sent", month: "2026-11" } });
    expect((await app.inject("/v1/whatsapp-cost/export/llm-calls.csv")).body.split("\r\n")[0]).toContain("\"live\"");
  });

  it("quotes cells and defuses formulas", () => {
    expect(toCsv(["a", "b"], [["x, \"y\"", "=SUM(A1)"]])).toBe("﻿\"a\",\"b\"\r\n\"x, \"\"y\"\"\",\"'=SUM(A1)\"\r\n");
  });
});

describe("existing Quality and ROI figures do not change", () => {
  it("excludes the use-wa- rows: the simulated month still sums to 14,990 and the live spend starts at zero", async () => {
    const s = await get("/v1/metrics/spend");
    expect(s.totalAiCostRm).toBeCloseTo(14990, 2);
    expect(s.aiUsage).toMatchObject({ rows: 0 });
    expect(app.ctx.db.select().from(schema.aiUsage).all().some((u) => u.id.startsWith("use-wa-"))).toBe(true);
  });
});
