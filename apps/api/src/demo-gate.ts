import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * Optional password gate for a hosted demo (DEMO_PASSWORD set). Browser basic auth over the
 * whole site, so the web app, /v1 and the SSE stream all need it. It sits in front of the
 * demo sign-in, which uses its own cookie. Open: /health for the container check, and requests
 * from inside the container (the chat simulator calls the API on 127.0.0.1). Tunnel traffic
 * reaches the container through Docker's network, never from loopback, so it always meets the gate.
 * Off when DEMO_PASSWORD is empty, as on a laptop.
 */
export function registerDemoGate(app: FastifyInstance, password: string | undefined, user = "demo") {
  if (!password) return;
  const expected = Buffer.from(`${user}:${password}`);

  app.addHook("onRequest", async (req, reply) => {
    if (req.url === "/health" || LOOPBACK.has(req.socket.remoteAddress ?? "")) return;
    const header = req.headers.authorization ?? "";
    const given = header.startsWith("Basic ") ? Buffer.from(header.slice(6), "base64") : Buffer.alloc(0);
    if (given.length === expected.length && timingSafeEqual(given, expected)) return;
    return reply.code(401).header("www-authenticate", 'Basic realm="Airis demo", charset="UTF-8"').send({ error: "Sign in to see the Airis demo" });
  });
}
