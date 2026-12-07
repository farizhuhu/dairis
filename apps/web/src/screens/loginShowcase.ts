/**
 * Illustrative marketing content for the Login showcase panel (from docs/reference/Main.dc.html).
 * It is labelled "Preview uses illustrative data" on screen. Real chat content always comes from the API.
 */
export type Showcase = { label: string; who: string; stage: string; msg: string; rows: { k: string; v: string }[] };

export const SHOWCASE: Showcase[] = [
  { label: "WhatsApp", who: "Nadia A. · WhatsApp", stage: "Before the first reply", msg: "Hi, I am flying to Tokyo next week. Can you turn on roaming for me?",
    rows: [
      { k: "Handover Summary", v: "Came through the self-service flow. Intent: roaming activation. Language: English." },
      { k: "Pulse Check", v: "Greeting sent for the agent, chat kept warm and a reminder timer running until the customer replies." },
      { k: "Verify Identity", v: "Airis asks three approved questions. The agent sees 3 of 3 checks passed, never the answers." },
    ] },
  { label: "Email", who: "Daniel T. · Email", stage: "Before the reply is sent", msg: "I was charged twice for my November bill. Please refund the extra payment.",
    rows: [
      { k: "Message Blocked", v: "Draft said “I guarantee the refund arrives tomorrow.” This makes a promise we cannot confirm." },
      { k: "Articulator AI Rewrite", v: "“I have raised a refund for the duplicate charge and will confirm the date once billing approves it.” Passed by Airis." },
      { k: "Ticket Draft", v: "Category, tags and summary drafted from the whole thread, ready for the agent to save." },
    ] },
  { label: "Live Chat", who: "Mei L. · Live Chat", stage: "During the conversation", msg: "My broadband keeps dropping every evening. I have restarted the router twice already.",
    rows: [
      { k: "Suggested Reply", v: "“Sorry about the drops, Mei. I am running a line check now and will stay with you while it finishes.”" },
      { k: "Emotion Trend", v: "Concerned, moving to calm as the check starts." },
      { k: "Scenario Identified", v: "Intermittent connection. Named once confidence reaches 85%, with tasks and advice for the agent." },
    ] },
];

export const CAPABILITIES = ["Handover Summary", "Pulse Check", "Identity Verification", "Suggested Reply", "Message Check Before Send", "Articulator AI Rewrite", "Emotion Trend", "Scenario Identification", "Tasks and Advice", "Ticket Draft"];
