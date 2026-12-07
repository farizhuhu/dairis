import { DDL, openDb, seed } from "@dairis/db";
import { buildApp } from "./app.js";
import type { AppEnv } from "./context.js";

/** A fresh in-memory demo database (DDL + seed). Never touches ./data/airis.db. */
export async function makeTestApp(env: AppEnv = {}) {
  const { sqlite, db } = openDb(":memory:");
  sqlite.exec(DDL);
  sqlite.transaction(() => seed(db))();
  const app = await buildApp({ db, sqlite, env: { AI_PROVIDER: "mock", HEARTBEAT_MS: 15000, AIRIS_AUTO_DELAY_MS: 30000, CHAT_REMINDERS: "off", REPLY_CONSOLIDATION: "off", SMTP_HOST: "", MAILPIT_API: "http://127.0.0.1:1", ...env } });
  return app;
}

export const waPayload = (from: string, body: string, id = `wamid.${Math.random().toString(36).slice(2)}`) => ({
  entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: "Test" } }], messages: [{ id, from, timestamp: "1765069200", type: "text" as const, text: { body } }] } }] }],
});

export const PHONES = { nadia: "60120000123", meiLing: "60170002096", jason: "60160007350", farid: "60130004410", priya: "60170002290" };
