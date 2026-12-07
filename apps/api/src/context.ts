import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { schema, openDb } from "@dairis/db";
import type { loadScenarios } from "@dairis/scenarios";
import type { EventBus } from "./events/bus.js";
import type { Sessions } from "./auth/sessions.js";

export type Sqlite = ReturnType<typeof openDb>["sqlite"];
export type Db = BetterSQLite3Database<typeof schema>;

export interface AppEnv {
  LIVE_PRODUCTION_ENABLED?: string;
  AI_PROVIDER?: string;
  WEB_PORT?: string;
  /** SSE heartbeat interval in ms (default 15000). */
  HEARTBEAT_MS?: number;
}

export interface AppContext {
  db: Db;
  sqlite?: Sqlite;
  bus: EventBus;
  env: AppEnv;
  sessions: Sessions;
  scenarios: ReturnType<typeof loadScenarios>;
}

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
