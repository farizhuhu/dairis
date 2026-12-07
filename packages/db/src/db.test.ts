import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTableColumns, getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { DDL, openDb, schema } from "./index";
import { seed } from "./seed";

describe("demo database", () => {
  const { sqlite, db } = openDb(join(mkdtempSync(join(tmpdir(), "dairis-")), "test.db"));
  sqlite.exec(DDL);
  sqlite.transaction(() => seed(db))();
  const count = (t: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;

  it("has a DDL table for every Drizzle table", () => {
    const tables = new Set((sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name));
    for (const t of Object.values(schema)) expect(tables.has(getTableName(t))).toBe(true);
  });

  it("has the same columns in the DDL as in the Drizzle schema", () => {
    for (const t of Object.values(schema)) {
      const ddl = (sqlite.prepare(`PRAGMA table_info(${getTableName(t)})`).all() as { name: string }[]).map((c) => c.name).sort();
      const drizzle = Object.values(getTableColumns(t)).map((c) => c.name).sort();
      expect({ table: getTableName(t), columns: ddl }).toEqual({ table: getTableName(t), columns: drizzle });
    }
  });

  it("seeds the simulated November month as aggregate ai_usage rows that sum to 14,990", () => {
    const row = sqlite.prepare("SELECT COUNT(*) AS n, ROUND(SUM(cost_rm), 2) AS cost, SUM(tokens_in) AS tin, SUM(transcription_min) AS min FROM ai_usage WHERE task = 'monthly_volume'").get() as { n: number; cost: number; tin: number; min: number };
    expect(row).toEqual({ n: 4, cost: 14990, tin: 398_600_000, min: 240_136 });
  });

  it("stores each earlier evaluation's decisive confidence and its stages", () => {
    const rows = sqlite.prepare("SELECT id, confidence, stages FROM evaluations WHERE id IN ('EV-88213','EV-88140','EV-88067') ORDER BY id").all() as { id: string; confidence: number; stages: string }[];
    expect(rows.map((r) => [r.id, r.confidence, JSON.parse(r.stages).map((s: { confidence: number | null }) => s.confidence)])).toEqual([["EV-88067", 0.88, [0.88, null]], ["EV-88140", 0.71, [0.58, 0.71]], ["EV-88213", 0.93, [0.64, 0.93]]]);
  });

  it("marks seeded reviews as historical", () => {
    const ids = (sqlite.prepare("SELECT id FROM reviews").all() as { id: string }[]).map((r) => r.id);
    expect(ids).toEqual(["RV-H-EV-88140"]);
  });

  it("seeds the expected start state", () => {
    expect({ agents: count("agents"), customers: count("customers"), contacts: count("contacts"), tickets: count("tickets"), surveys: count("surveys"), evaluations: count("evaluations"), chats: count("chats") }).toEqual({ agents: 3, customers: 7, contacts: 8, tickets: 11, surveys: 4, evaluations: 6, chats: 0 });
  });

  it("starts with three cases waiting for a human reviewer", () => {
    const pending = sqlite.prepare("SELECT COUNT(*) AS n FROM evaluations e WHERE route='human_reviewer' AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.evaluation_id=e.id)").get() as { n: number };
    expect(pending.n).toBe(3);
  });

  it("stores only fictional identifiers", () => {
    const rows = sqlite.prepare("SELECT nric_full, phone_full FROM customers").all() as { nric_full: string; phone_full: string }[];
    for (const r of rows) {
      expect(r.nric_full).toMatch(/^\d{6}-(18|19|20)-\d{4}$/);
      expect(r.phone_full).toMatch(/-000 /);
    }
  });

  it("marks Mei Ling's earlier ticket as disputed and Jason's as open", () => {
    const status = (id: string) => (sqlite.prepare("SELECT status FROM tickets WHERE id=?").get(id) as { status: string }).status;
    expect(status("DEMO-103655")).toBe("disputed");
    expect(status("DEMO-103402")).toBe("open");
  });

  it("seeds the demo people with roles and permissions; reviewers take no chats", () => {
    const rows = sqlite.prepare("SELECT id, name, role, permissions, max_slots AS maxSlots, status FROM agents ORDER BY rowid").all() as { id: string; name: string; role: string; permissions: string; maxSlots: number; status: string }[];
    expect(rows.map((r) => [r.id, r.name, r.role, JSON.parse(r.permissions), r.maxSlots, r.status])).toEqual([
      ["chiew", "Chiew", "Agent", ["gold_case.submit"], 3, "offline"],
      ["aisyah", "Aisyah R.", "QA Reviewer", ["gold_case.submit", "gold_case.review"], 0, "offline"],
      ["rina", "Rina K.", "Team Lead", ["gold_case.submit", "gold_case.review"], 0, "offline"],
    ]);
  });

  it("seeds five earlier resolved tickets, ten Gold Cases and two playbooks", () => {
    expect(count("gold_cases")).toBe(10);
    expect(count("gold_case_versions")).toBe(10);
    expect(count("playbooks")).toBe(2);
    expect((sqlite.prepare("SELECT COUNT(*) AS n FROM tickets WHERE id IN ('DEMO-102977','DEMO-102841','DEMO-102760','DEMO-102655','DEMO-102912') AND status='resolved'").get() as { n: number }).n).toBe(5);
  });

  it("sets each Gold Case header status by the rule in docs/gold-cases.md", () => {
    const rows = sqlite.prepare("SELECT id, status, live_version AS live FROM gold_cases ORDER BY id").all() as { id: string; status: string; live: number | null }[];
    expect(rows.map((r) => `${r.id}:${r.status}:${r.live}`)).toEqual(["GC-011:approved:1", "GC-012:approved:1", "GC-013:approved:1", "GC-014:approved:1", "GC-015:approved:1", "GC-016:pending_review:null", "GC-017:returned:null", "GC-018:withdrawn:null", "GC-019:approved:1", "GC-020:pending_review:null"]);
    expect((sqlite.prepare("SELECT status, live_version AS live FROM playbooks WHERE id='PB-022'").get() as { status: string; live: number }).status).toBe("approved");
  });

  it("writes an audit history for the seeded Gold Cases", () => {
    const actions = (sqlite.prepare("SELECT action FROM audit_events WHERE target='GC-018' ORDER BY at").all() as { action: string }[]).map((r) => r.action);
    expect(actions).toEqual(["gold_case.submitted", "gold_case.approved", "gold_case.withdrawn"]);
  });
});
