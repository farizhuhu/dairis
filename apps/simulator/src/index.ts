import { createServer } from "node:http";
import { loadScenarios } from "@dairis/scenarios";

/**
 * Chat simulator: plays the customers. It decides nothing; the API runs all Airis logic.
 * Phase 0: loads and validates the scenarios and serves /health.
 * Phase 4: listens for agent.status_changed on the API's SSE stream and posts customer
 * messages to POST /v1/channels/whatsapp/webhook in WhatsApp webhook shape.
 */
const port = Number(process.env.SIM_PORT ?? 4100);
const scenarios = loadScenarios();

createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "chat-simulator", scenarios: scenarios.chats.map((c) => c.id) }));
    return;
  }
  res.writeHead(404).end();
}).listen(port, "127.0.0.1", () => {
  console.log(`Chat simulator on http://localhost:${port} with ${scenarios.chats.length} chat scenarios (${scenarios.chats.map((c) => c.customer.fullName).join(", ")})`);
});
