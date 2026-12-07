import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { schema, openDb } from "@dairis/db";
import type { loadScenarios } from "@dairis/scenarios";
import type { EventBus } from "./events/bus.js";
import type { Sessions } from "./auth/sessions.js";
import type { AiService } from "./ai/service.js";
import type { Engine } from "./airis/engine.js";

export type Sqlite = ReturnType<typeof openDb>["sqlite"];
export type Db = BetterSQLite3Database<typeof schema>;

export interface AppEnv {
  LIVE_PRODUCTION_ENABLED?: string;
  AI_PROVIDER?: string;
  WEB_PORT?: string;
  /** SSE heartbeat interval in ms (default 15000). */
  HEARTBEAT_MS?: number;
  /** Escalate to the reference model below this confidence (default 0.80). */
  AI_CONFIDENCE_THRESHOLD?: string | number;
  /** Pause before Airis acts on its own (Pulse Check, warnings), in ms (default 800; must stay under 2000). */
  AIRIS_AUTO_DELAY_MS?: string | number;
  /** Caira survey email: SMTP to Mailpit, read back through Mailpit's REST API. An empty SMTP_HOST switches sending off. */
  SMTP_HOST?: string;
  SMTP_PORT?: string | number;
  MAILPIT_API?: string;
  /** Address surveys are sent from and replies come back to. */
  SURVEY_FROM?: string;
}

export interface AppContext {
  db: Db;
  sqlite?: Sqlite;
  bus: EventBus;
  env: AppEnv;
  sessions: Sessions;
  scenarios: ReturnType<typeof loadScenarios>;
  ai: AiService;
  engine: Engine;
}

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
