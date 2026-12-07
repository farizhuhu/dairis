import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import { AgentStatusResponse, AgentView, SetAgentStatus } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { parseInput } from "../http.js";
import { activeCount, assignWaitingChats } from "../chats/assign.js";

export async function agentRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get<{ Params: { id: string } }>("/v1/agents/:id", async (req) => {
    const agent = ctx.db.select().from(schema.agents).where(eq(schema.agents.id, req.params.id)).get();
    if (!agent) throw new HttpError(404, `Agent ${req.params.id} not found`);
    return AgentView.parse({ id: agent.id, name: agent.name, team: agent.team, status: agent.status, statusSince: agent.statusSince, maxSlots: agent.maxSlots, usedSlots: activeCount(ctx.db, agent.id) });
  });

  app.post<{ Params: { id: string } }>("/v1/agents/:id/status", async (req) => {
    const { status } = parseInput(SetAgentStatus, req.body);
    const agent = ctx.db.select().from(schema.agents).where(eq(schema.agents.id, req.params.id)).get();
    if (!agent) throw new HttpError(404, `Agent ${req.params.id} not found`);

    const at = new Date().toISOString();
    ctx.db.update(schema.agents).set({ status, statusSince: at }).where(eq(schema.agents.id, agent.id)).run();
    ctx.bus.publish({ type: "agent.status_changed", agentId: agent.id, status, at });

    const assigned = status === "available" ? assignWaitingChats(ctx.db, agent.id) : [];
    for (const e of assigned) ctx.bus.publish(e);
    const assignedChatIds = assigned.flatMap((e) => (e.type === "chat.assigned" ? [e.chatId] : []));

    writeAudit(ctx.db, { actor: agent.id, action: "agent.status_changed", target: agent.id, payload: { from: agent.status, to: status, assignedChatIds } });
    return AgentStatusResponse.parse({ agentId: agent.id, status, statusSince: at, maxSlots: agent.maxSlots, assignedChatIds });
  });
}
