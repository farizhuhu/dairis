import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { databasePath, openDb } from "./index";
import { DDL } from "./ddl";
import { seed } from "./seed";

/** pnpm db:reset — rebuilds the demo database from packages/scenarios. Run between judges. */
const started = performance.now();
const path = databasePath();
mkdirSync(dirname(path), { recursive: true });
for (const f of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(f)) rmSync(f);

const { sqlite, db } = openDb(path);
// A rebuild can be redone from scratch, so skip the fsyncs while it runs.
sqlite.pragma("synchronous = OFF");
sqlite.exec(DDL);
sqlite.transaction(() => seed(db))();

const counts = Object.fromEntries(
  ["agents", "customers", "contacts", "tickets", "surveys", "evaluations", "reviews", "ai_usage", "audit_events", "wa_service_messages", "reply_interventions"].map((t) => [t, (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]),
);
sqlite.pragma("synchronous = NORMAL");
sqlite.close();
console.log(`Demo database reset in ${Math.round(performance.now() - started)} ms at ${path}`);
console.log(counts);
