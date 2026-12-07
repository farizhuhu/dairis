import type { FastifyInstance } from "fastify";

/**
 * Server-Sent Events stream. Phase 0: heartbeat only.
 * Phase 2 publishes every contract event here (see packages/contracts/src/events.ts).
 */
export async function eventRoutes(app: FastifyInstance) {
  app.get("/v1/events", (req, reply) => {
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "access-control-allow-origin": `http://localhost:${process.env.WEB_PORT ?? 5173}`,
    });
    const send = (type: string, data: unknown) => reply.raw.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    send("hello", { at: new Date().toISOString() });
    const timer = setInterval(() => send("heartbeat", { at: new Date().toISOString() }), 15000);
    req.raw.on("close", () => clearInterval(timer));
  });
}
