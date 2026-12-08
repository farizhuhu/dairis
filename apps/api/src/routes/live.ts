import type { FastifyInstance } from "fastify";
import { LiveNextResponse } from "@dairis/contracts";
import { nextChase } from "../live/chase.js";
import type { AppContext } from "../context.js";

/** Live mode customers (docs/live-ewallet.md section 4). */
export async function liveRoutes(app: FastifyInstance, ctx: AppContext) {
  /**
   * POST /v1/simulator/live/next: the simulator asks for the next Live customer. The API creates the customer and chat (audited live.customer_arrived)
   * and returns the opener, or 204 when none is due: Live is off, the agent is not Available, the inbox is full, the gap has not passed,
   * the day's limit is reached or the AI budget is used up. The simulator then posts the opener through the WhatsApp webhook.
   */
  app.post("/v1/simulator/live/next", async (_req, reply) => {
    const out = await ctx.live.next();
    if ("none" in out) return reply.status(204).send();
    return LiveNextResponse.parse(out);
  });

  /** POST /v1/simulator/live/chase: a Live customer the agent left waiting writes again (live/chase.ts). 204 when none is due. */
  app.post("/v1/simulator/live/chase", async (_req, reply) => {
    const out = await nextChase(ctx);
    if (!out) return reply.status(204).send();
    return out;
  });
}
