import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { AgentStatusResponse, AgentView, SetAgentStatus } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { activeCount, assignWaitingChats } from "../chats/assign.js";
import { sessionWorld } from "../live/world.js";

/** Availability and slots are per world: a Live session reads and sets live_status, every other request reads and sets status. */
export async function agentRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get<{ Params: { id: string } }>("/v1/agents/:id", async (req) => {
    const agent = ctx.db.select().from(schema.agents).where(eq(schema.agents.id, req.params.id)).get();
    if (!agent) throw new HttpError(404, `Agent ${req.params.id} not found`);
    const world = sessionWorld(ctx, req);
    const live = world === "ewallet";
    return AgentView.parse({
      id: agent.id,
      name: agent.name,
      team: live ? ctx.scenarios.live.brand.team : agent.team,
      status: live ? agent.liveStatus : agent.status,
      statusSince: live ? agent.liveStatusSince : agent.statusSince,
      maxSlots: agent.maxSlots,
      usedSlots: activeCount(ctx.db, agent.id, world),
    });
  });

  app.post<{ Params: { id: string } }>("/v1/agents/:id/status", async (req) => {
    const { status } = parseInput(SetAgentStatus, req.body);
    const agent = ctx.db.select().from(schema.agents).where(eq(schema.agents.id, req.params.id)).get();
    if (!agent) throw new HttpError(404, `Agent ${req.params.id} not found`);
    const world = sessionWorld(ctx, req);
    const live = world === "ewallet";

    const at = new Date().toISOString();
    const before = live ? agent.liveStatus : agent.status;
    ctx.db.update(schema.agents).set(live ? { liveStatus: status, liveStatusSince: at } : { status, statusSince: at }).where(eq(schema.agents.id, agent.id)).run();
    ctx.bus.publish({ type: "agent.status_changed", agentId: agent.id, status, at, ...(live ? { world } : {}) });

    const assigned = status === "available" ? assignWaitingChats(ctx.db, agent.id, world) : [];
    for (const e of assigned) ctx.bus.publish(e);
    const assignedChatIds = assigned.flatMap((e) => (e.type === "chat.assigned" ? [e.chatId] : []));

    writeAudit(ctx.db, { actor: agent.id, action: "agent.status_changed", target: agent.id, payload: { from: before, to: status, assignedChatIds, ...(live ? { world } : {}) } });
    return AgentStatusResponse.parse({ agentId: agent.id, status, statusSince: at, maxSlots: agent.maxSlots, assignedChatIds });
  });
}
