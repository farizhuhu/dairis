import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { loadScenarios } from "@dairis/scenarios";
import * as s from "./schema";

/** The demo's fixed "now": the scenario dates (1 Dec, 2 Dec, Today) are relative to this. */
export const DEMO_TODAY = "2026-12-07";

const MONTHS: Record<string, string> = { Nov: "11", Dec: "12" };
const isoDate = (d: string) => {
  if (d === "Today") return DEMO_TODAY;
  const [day, mon] = d.split(" ");
  return `2026-${MONTHS[mon]}-${day.padStart(2, "0")}`;
};
/** Review rows seeded as earlier history carry this id prefix; any other review id was made live through the API. */
export const HISTORICAL_REVIEW_PREFIX = "RV-H-";
/** Aggregate monthly ai_usage rows for the simulated month. */
export const SIMULATED_USAGE_PREFIX = "use-sim-";

/** "Reply received 2 Dec 9:15 pm" or "Reply received today 10:07 am" → ISO time in Malaysia time (+08:00). */
function repliedAtOf(label: string | undefined, date: string): string | null {
  const t = label?.match(/(\d{1,2}):(\d{2}) (am|pm)/i);
  if (!t) return null;
  let h = Number(t[1]) % 12;
  if (t[3].toLowerCase() === "pm") h += 12;
  const day = label?.match(/(\d{1,2}) (Nov|Dec)/);
  const d = day ? isoDate(`${day[1]} ${day[2]}`) : isoDate(date);
  return `${d}T${String(h).padStart(2, "0")}:${t[2]}:00+08:00`;
}
const ticketIn = (text: string) => text.match(/DEMO-\d{6}/)?.[0];

/** Customers who appear only in survey replies and the voice evaluation. Fictional; same masking rules. */
const SURVEY_ONLY_CUSTOMERS = [
  { id: "cus-farid", nameMasked: "Farid H.", nameFull: "Farid Hamdan", nricMasked: "870412-18-••••", nricFull: "870412-18-5203", phoneMasked: "+60 13-••• 4410", phoneFull: "+60 13-000 4410", account: "Kirana Postpaid 69", address: "47300 Petaling Jaya, Selangor", ticket: "DEMO-103388", category: "Billing › Dispute", opened: "2026-11-27", closed: "2026-11-30" },
  { id: "cus-siti", nameMasked: "Siti N.", nameFull: "Siti Norazah", nricMasked: "920905-19-••••", nricFull: "920905-19-5672", phoneMasked: "+60 19-••• 3381", phoneFull: "+60 19-000 3381", account: "Kirana Postpaid 129", address: "81300 Skudai, Johor", ticket: "DEMO-103290", category: "Plan › Upgrade", opened: "2026-11-29", closed: "2026-11-29" },
  { id: "cus-kumar", nameMasked: "Kumar R.", nameFull: "Kumar Rajan", nricMasked: "850220-20-••••", nricFull: "850220-20-5139", phoneMasked: "+60 12-••• 7764", phoneFull: "+60 12-000 7764", account: "Kirana Fibre 500", address: "58100 Taman Desa, Kuala Lumpur", ticket: "DEMO-103154", category: "Service › Outage", opened: "2026-11-28", closed: "2026-11-28" },
];

const CHAT_TICKETS: Record<string, { category: string; status: "open" | "resolved" | "disputed"; closed?: string }> = {
  "DEMO-103871": { category: "Billing › Bill Query", status: "resolved", closed: "2026-12-02" },
  "DEMO-103655": { category: "Broadband › Intermittent Connection", status: "disputed", closed: "2026-12-01" },
  "DEMO-103402": { category: "SIM › Replacement Delivery", status: "open" },
};

export function seed(db: BetterSQLite3Database<typeof s>) {
  const sc = loadScenarios();
  const now = `${DEMO_TODAY}T09:00:00+08:00`;

  db.insert(s.agents).values({ id: "chiew", name: "Chiew", team: "Kirana Care EN", status: "offline", statusSince: now, maxSlots: 3 }).run();

  for (const chat of sc.chats) {
    const c = chat.customer;
    const customerId = `cus-${chat.id.split("-")[0]}`;
    const [account, address] = Object.values(c.account);
    db.insert(s.customers).values({ id: customerId, nameMasked: c.maskedName, nameFull: c.fullName, nricMasked: c.nricMasked, nricFull: c.nricFull, phoneMasked: c.phoneMasked, phoneFull: c.phoneFull, account, address }).run();
    const prior = chat.journey.contacts.filter((x) => x.date !== "Today");
    const opened = new Map<string, string>();
    for (const x of prior) {
      const t = ticketIn(x.summary);
      if (t && !opened.has(t)) opened.set(t, isoDate(x.date));
    }
    for (const [ticketId, openedAt] of opened) {
      const meta = CHAT_TICKETS[ticketId];
      db.insert(s.tickets).values({ id: ticketId, customerId, status: meta.status, category: meta.category, openedAt, closedAt: meta.closed ?? null }).run();
    }
    prior.forEach((x, i) =>
      db.insert(s.contacts).values({ id: `${customerId}-c${i + 1}`, customerId, channel: x.channel, startedAt: isoDate(x.date), summary: x.summary, ticketId: ticketIn(x.summary) ?? null }).run(),
    );
  }

  for (const c of SURVEY_ONLY_CUSTOMERS) {
    db.insert(s.customers).values({ id: c.id, nameMasked: c.nameMasked, nameFull: c.nameFull, nricMasked: c.nricMasked, nricFull: c.nricFull, phoneMasked: c.phoneMasked, phoneFull: c.phoneFull, account: c.account, address: c.address }).run();
    db.insert(s.tickets).values({ id: c.ticket, customerId: c.id, status: "resolved", category: c.category, openedAt: c.opened, closedAt: c.closed }).run();
  }

  // Historical surveys only. Today's surveys (Nadia sent, Mei Ling and Jason held) are created live when those chats close.
  const customerByTicket = new Map(db.select({ id: s.tickets.id, customerId: s.tickets.customerId }).from(s.tickets).all().map((t) => [t.id, t.customerId]));
  for (const v of sc.surveys.surveys.filter((x) => x.date !== "Today")) {
    db.insert(s.surveys).values({ id: v.id, ticketId: v.caseRef, customerId: customerByTicket.get(v.caseRef)!, status: "replied", sentAt: isoDate(v.date), score: v.score, replyText: v.reply, sentiment: v.sentiment, themes: v.themes, effort: v.effort, repliedAt: repliedAtOf(v.replied, v.date) }).run();
    if (!v.evaluation) continue;
    const e = v.evaluation;
    const route = e.route.includes("Human") ? "human_reviewer" : e.route.includes("Reference") ? "reference_model" : "distilled_only";
    const conf = Number([...e.conf.matchAll(/(\d\.\d\d)/g)].at(-1)?.[1] ?? 0);
    const rubric = e.audit.match(/Rubric: ([^\n]+)/)?.[1] ?? "";
    const model = e.audit.match(/Models?: ([^\n]+)/)?.[1] ?? "";
    const confs = [...e.conf.matchAll(/(\d\.\d\d)/g)].map((m) => Number(m[1]));
    const [dModel, rModel] = model.split(", then ");
    const stages = [
      { stage: "distilled", model: dModel, confidence: confs[0] ?? null },
      { stage: "reference", model: rModel ?? null, confidence: route === "distilled_only" ? null : (confs[1] ?? null) },
    ];
    const isVoice = v.topic.includes("Voice");
    db.insert(s.evaluations).values({ id: e.id, source: isVoice ? "post_call" : "survey", surveyId: v.id, agentName: isVoice && e.id === sc.quality.voiceEvaluation.id ? sc.quality.voiceEvaluation.agent : null, channel: v.topic.split(" · ").at(-1)!, finding: e.finding, rationale: e.why, evidence: e.evidence, rubricVersion: rubric, modelVersion: model, confidence: conf, route, recommendation: e.rec, risk: e.risk, stages: JSON.stringify(stages), createdAt: isoDate(v.date) }).run();
    const tokens = e.audit.match(/Tokens: ([\d,]+) in · ([\d,]+) out/);
    const cost = Number(e.audit.match(/Cost RM ([\d.]+)/)?.[1] ?? 0);
    const minutes = Number(e.audit.match(/Transcription (\d+) min/)?.[1] ?? 0);
    if (tokens) db.insert(s.aiUsage).values({ id: `use-${e.id}`, evaluationId: e.id, task: "evaluate", provider: "mock", model, tokensIn: Number(tokens[1].replace(/,/g, "")), tokensOut: Number(tokens[2].replace(/,/g, "")), transcriptionMin: minutes, costRm: cost, at: isoDate(v.date) }).run();
    if (route === "human_reviewer") db.insert(s.reviews).values({ id: `${HISTORICAL_REVIEW_PREFIX}${e.id}`, evaluationId: e.id, reviewer: "qa.lead", outcome: "upheld", reason: "Finding confirmed by QA", at: isoDate(v.date) }).run();
  }

  // Human review queue: below threshold after the reference model, no review yet.
  for (const q of sc.quality.reviewQueue) {
    const conf = Number(q.conf);
    // Simulated: the distilled model was clearly below the threshold, the reference model still below it.
    const stages = [
      { stage: "distilled", model: "airis-distilled v1.4", confidence: Math.round((conf - 0.12) * 100) / 100 },
      { stage: "reference", model: "airis-reference v2.1", confidence: conf },
    ];
    db.insert(s.evaluations).values({ id: q.id, source: q.ch === "Voice" ? "post_call" : "live", agentName: q.agent, channel: q.ch, finding: q.finding, rationale: q.finding, evidence: q.ev, rubricVersion: q.ch === "Voice" ? "QA-Voice v2.7" : "QA-Digital v3.2", modelVersion: "airis-distilled v1.4, then airis-reference v2.1", confidence: conf, route: "human_reviewer", risk: "low", stages: JSON.stringify(stages), createdAt: DEMO_TODAY }).run();
  }

  // The simulated November month as aggregate ai_usage rows, one per spend line, so the AI spend totals are SUM(ai_usage).
  // Live calls add rows on top. Volumes: "398.6 M" tokens, "240,136 min" of audio.
  const simMonth = sc.metricsData.month;
  const volume = (text: string) => (text.trim() === "" ? 0 : text.includes("M") ? Number.parseFloat(text) * 1e6 : Number(text.replace(/[^\d.]/g, "")));
  const [inLine, outLine, voiceLine, infraLine] = sc.metricsData.simulated.spend;
  const month = (id: string, task: string, v: Partial<{ tokensIn: number; tokensOut: number; transcriptionMin: number }>, costRm: number) =>
    db.insert(s.aiUsage).values({ id: `${SIMULATED_USAGE_PREFIX}${id}`, evaluationId: null, task: "monthly_volume", provider: "simulated", model: task, tokensIn: v.tokensIn ?? 0, tokensOut: v.tokensOut ?? 0, transcriptionMin: v.transcriptionMin ?? 0, costRm, at: `${simMonth}-30T23:59:00+08:00` }).run();
  month("input", "input_tokens", { tokensIn: Math.round(volume(inLine.volume)) }, inLine.costRm);
  month("output", "output_tokens", { tokensOut: Math.round(volume(outLine.volume)) }, outLine.costRm);
  month("voice", "voice_transcription", { transcriptionMin: volume(voiceLine.volume) }, voiceLine.costRm);
  month("infra", "infrastructure", {}, infraLine.costRm);

  db.insert(s.settings).values({ key: "blinkEnabled", value: "true" }).run();

  db.insert(s.auditEvents).values({ id: "aud-seed", actor: "system", action: "db.seeded", target: "all", payload: JSON.stringify({ today: DEMO_TODAY }), at: now }).run();
}
