import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTableName } from "drizzle-orm";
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

  it("seeds the expected start state", () => {
    expect({ agents: count("agents"), customers: count("customers"), contacts: count("contacts"), tickets: count("tickets"), surveys: count("surveys"), evaluations: count("evaluations"), chats: count("chats") }).toEqual({ agents: 1, customers: 7, contacts: 8, tickets: 6, surveys: 4, evaluations: 6, chats: 0 });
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
});
