import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import type { Event } from "@dairis/contracts";
import type { Db } from "../context.js";

// ---- pure helpers (no db) ----

export interface AgentLoad {
  id: string;
  status: "available" | "offline";
  maxSlots: number;
  active: number;
}

export const freeSlots = (a: AgentLoad) => (a.status === "available" ? Math.max(0, a.maxSlots - a.active) : 0);

/** The available agent with a free slot and the lightest load; null means the chat waits. */
export function chooseAgent(agents: AgentLoad[]): string | null {
  const open = agents.filter((a) => freeSlots(a) > 0).sort((a, b) => a.active - b.active || a.id.localeCompare(b.id));
  return open[0]?.id ?? null;
}

// ---- db helpers (Phase 4 calls assignWaitingChats when a chat closes) ----

/** Chats the agent holds whose section is not 'ended'. */
export function activeCount(db: Db, agentId: string): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(schema.chats)
    .where(and(eq(schema.chats.agentId, agentId), ne(schema.chats.section, "ended")))
    .get();
  return row?.n ?? 0;
}

export function agentLoads(db: Db): AgentLoad[] {
  return db
    .select()
    .from(schema.agents)
    .all()
    .map((a) => ({ id: a.id, status: a.status, maxSlots: a.maxSlots, active: activeCount(db, a.id) }));
}

function assign(db: Db, chatId: string, agentId: string): Event {
  db.update(schema.chats).set({ agentId, section: "pulse" }).where(eq(schema.chats.id, chatId)).run();
  return { type: "chat.assigned", chatId, agentId, section: "pulse" };
}

/** Assign one waiting chat if an available agent has a free slot. Returns the event to publish, or null. */
export function tryAssign(db: Db, chatId: string): Event | null {
  const chat = db.select().from(schema.chats).where(eq(schema.chats.id, chatId)).get();
  if (!chat || chat.agentId || chat.section === "ended") return null;
  const agentId = chooseAgent(agentLoads(db));
  return agentId ? assign(db, chatId, agentId) : null;
}

/** Fill free slots with waiting chats, oldest first. Optionally only for one agent. */
export function assignWaitingChats(db: Db, onlyAgent?: string): Event[] {
  const waiting = db
    .select()
    .from(schema.chats)
    .where(and(isNull(schema.chats.agentId), ne(schema.chats.section, "ended")))
    .orderBy(asc(schema.chats.createdAt), sql`rowid`)
    .all();
  const events: Event[] = [];
  for (const chat of waiting) {
    const loads = agentLoads(db).filter((a) => !onlyAgent || a.id === onlyAgent);
    const agentId = chooseAgent(loads);
    if (!agentId) break;
    events.push(assign(db, chat.id, agentId));
  }
  return events;
}
