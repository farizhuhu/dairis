import type { WaCostFile } from "@dairis/scenarios";
import { priceTokens, SIMULATED_PRICES_RM_PER_1K } from "@dairis/scenarios";

/** Ids of seeded history rows. Live rows use other prefixes, so the API can tell them apart (WaIntervention.live, WaLlmCall.live). */
export const WA_SEED_SERVICE_PREFIX = "wa-h-";
export const WA_SEED_INTERVENTION_PREFIX = "wai-h-";
export const WA_USAGE_PREFIX = "use-wa-";

export interface WaServiceRow { id: string; at: string; month: string; numberId: string; queue: string; conversationId: string; sender: "agent" | "airis" | "bot"; text: string; avoidableRule: string | null; charged: boolean }
export interface WaInterventionRow { id: string; at: string; chatId: string; queue: string; numberId: string; actorType: "agent" | "airis" | "bot"; actorId: string; kind: string; rule: string | null; originals: string; finalText: string | null; messagesAvoided: number }
export interface WaUsageRow { id: string; at: string; chatId: string; task: string; model: string; tokensIn: number; tokensOut: number; tokensCached: number; fullHistoryTokensEst: number; cacheHit: boolean; costRm: number }

/** mulberry32: a small seeded generator, so the history is the same on every reset. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const pad = (n: number, w: number) => String(n).padStart(w, "0");

/** The month charging starts in (rows before it are never charged). */
const chargingMonth = (wa: WaCostFile) => wa.chargingStarts.slice(0, 7);

/**
 * Deterministic simulated history for the baseline, pilot and December months (docs/reply-consolidation.md section 6).
 * Every row is built from the YAML templates and counts with the YAML seed. Where consolidation is on (the pilot queue in the pilot month,
 * every queue in the live month) an avoidable pattern is avoided with the YAML probability: the message is never sent and an intervention
 * records it. Everything else stays as sent and carries its avoidable rule. Nothing here calls a model or the network.
 */
export function generateWaHistory(wa: WaCostFile): { messages: WaServiceRow[]; interventions: WaInterventionRow[]; usage: WaUsageRow[] } {
  const g = wa.generator;
  const queues = wa.businessNumbers.flatMap((n) => n.queues.map((q) => ({ queue: q, numberId: n.id })));
  const messagesByNumberMonth = new Map<string, Omit<WaServiceRow, "id" | "charged">[]>();
  const interventions: Omit<WaInterventionRow, "id">[] = [];
  const usage: Omit<WaUsageRow, "id">[] = [];

  for (const p of wa.periods) {
    const lastDay = p.historyUntil ? Number(p.historyUntil.slice(8, 10)) : daysIn(p.month);
    const [y, mo] = [Number(p.month.slice(0, 4)), Number(p.month.slice(5, 7))];
    for (const [qi, { queue, numberId }] of queues.entries()) {
      const count = g.conversations[p.month]?.[queue] ?? 0;
      const on = p.period === "live" || (p.period === "pilot" && (p.pilotQueues ?? []).includes(queue));
      const effect = on ? (p.mode === "block" ? g.effect.blockMode : g.effect.warnMode) : null;
      const rng = mulberry32(g.seed ^ hashStr(`${p.month}|${queue}`));
      const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length)];
      const between = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));

      for (let n = 1; n <= count; n++) {
        const conv = `WA-${p.month}-${qi + 1}-${pad(n, 4)}`;
        const day = 1 + Math.floor(rng() * lastDay);
        // Business hours in Malaysia time (UTC+8): 08:00 to 19:59.
        const t0 = Date.UTC(y, mo - 1, day, 0, 0, 0) + between(0, 11 * 60 + 59) * 60_000;
        const at = (sec: number) => new Date(t0 + sec * 1000).toISOString();
        const has = { g: rng() < g.patterns.greetingOnlyOpener, w: rng() < g.patterns.waitingNoteThenAnswer, s: rng() < g.patterns.splitWithin10s, b: rng() < g.patterns.botGreetingThenMenu };
        const roll = { g: rng(), w: rng(), s: rng(), b: rng() };
        const avoided = { g: !!effect && has.g && roll.g < effect.greetingOnlyOpener, w: !!effect && has.w && roll.w < effect.waitingNoteThenAnswer, s: !!effect && has.s && roll.s < effect.splitWithin10s, b: !!effect && has.b && roll.b < effect.botGreetingThenMenu };
        const extraAnswer = rng() < 0.4;
        const followUp = rng() < 0.4;
        const airis = rng() < 0.35;
        const customerMessages = between(2, 4);

        const key = `${numberId}|${p.month}`;
        const rows = messagesByNumberMonth.get(key) ?? [];
        messagesByNumberMonth.set(key, rows);
        const send = (sender: WaServiceRow["sender"], sec: number, text: string, avoidableRule: string | null) => rows.push({ at: at(sec), month: p.month, numberId, queue, conversationId: conv, sender, text, avoidableRule });
        const log = (actorType: WaInterventionRow["actorType"], sec: number, kind: string, rule: string | null, originals: string[], finalText: string | null, messagesAvoided = 0) =>
          interventions.push({ at: at(sec), chatId: conv, queue, numberId, actorType, actorId: actorType === "agent" ? "chiew" : actorType === "airis" ? "airis" : "flow-builder", kind, rule, originals: JSON.stringify(originals), finalText, messagesAvoided });

        // Flow builder: a greeting message and then the menu. Consolidated, the menu carries the greeting.
        const botGreeting = pick(g.templates.botGreeting);
        const botMenu = pick(g.templates.botMenu);
        if (has.b && !avoided.b) {
          send("bot", 0, botGreeting, "greeting_only");
          send("bot", 1, botMenu, null);
        } else if (avoided.b) {
          send("bot", 0, `${botGreeting}\n\n${botMenu}`, null);
          log("bot", 0, "merged_sent", "greeting_only", [botGreeting, botMenu], `${botGreeting}\n\n${botMenu}`, 1);
        } else send("bot", 0, botMenu, null);

        if (airis) send("airis", between(45, 80), pick(g.templates.followUp), null);

        // The agent. tA is when they first write; the answer follows after any waiting note.
        const tA = between(90, 210);
        const greeting = pick(g.templates.agentGreeting);
        const note = pick(g.templates.waitingNote);
        const answer = pick(g.templates.answer);
        const tNote = tA + between(5, 25);
        const tAnswer = has.w ? tNote + between(40, 160) : tA + between(10, 90);
        let answerText = answer;
        const originalsForGreeting: string[] = [];

        if (has.g) {
          if (!avoided.g) {
            send("agent", tA, greeting, "greeting_only");
            if (on) {
              log("agent", tA, "greeting_warned", "greeting_only", [greeting], null, 0);
              log("agent", tA + 1, "greeting_sent_anyway", "greeting_only", [greeting], greeting, 0);
            }
          } else {
            log("agent", tA, "greeting_warned", "greeting_only", [greeting], null, 0);
            answerText = `${greeting} ${answerText}`;
            originalsForGreeting.push(greeting);
          }
        }
        if (has.w) {
          if (!avoided.w) {
            send("agent", tNote, note, "waiting_note");
            if (on) {
              log("agent", tNote, "held", "waiting_note", [note], null, 0);
              log("agent", tNote + wa.settingsDefaults.waitingNoteMaxHoldSeconds, "sent_after_hold", "waiting_note", [note], note, 0);
            }
          } else {
            log("agent", tNote, "held", "waiting_note", [note], null, 0);
            log("agent", tNote + 20, "waiting_note_replaced", "waiting_note", [note, answer], answer, 0);
          }
        }
        // The answer, and a second part sent within 10 s (the split).
        const second = has.s ? pick(g.templates.followUp) : null;
        if (second && avoided.s) {
          const merged = `${answerText}\n\n${second}`;
          send("agent", tAnswer + wa.settingsDefaults.holdSeconds, merged, null);
          log("agent", tAnswer, "held", "hold", [answerText], null, 0);
          log("agent", tAnswer + 4, "merged", "merge", [answerText, second], null, 0);
          log("agent", tAnswer + wa.settingsDefaults.holdSeconds, "merged_sent", "merge", [...originalsForGreeting, ...(has.w && avoided.w ? [note] : []), answerText, second], merged, 1 + originalsForGreeting.length + (has.w && avoided.w ? 1 : 0));
        } else {
          send("agent", tAnswer, answerText, null);
          if (second) {
            const gap = between(3, 8);
            // On a consolidating queue a split that stayed split carried a link or changed topic: an exception, so it is not avoidable.
            send("agent", tAnswer + gap, second, on ? null : "merge");
            if (on) log("agent", tAnswer + gap, "exception_sent", rng() < 0.5 ? "exception_link" : "exception_topic_change", [second], second, 0);
          }
          if (originalsForGreeting.length || (has.w && avoided.w)) {
            const originals = [...originalsForGreeting, ...(has.w && avoided.w ? [note] : []), answer];
            log("agent", tAnswer, "merged_sent", originalsForGreeting.length ? "greeting_only" : "waiting_note", originals, answerText, originalsForGreeting.length + (has.w && avoided.w ? 1 : 0));
          }
        }
        if (extraAnswer) send("agent", tAnswer + between(120, 400), pick(g.templates.answer), null);
        if (followUp) send("agent", tAnswer + between(420, 700), pick(g.templates.followUp), null);

        // LLM calls: one context analysis per customer message, one suggested reply, and message checks (some served from the cache).
        if (on) {
          const L = g.llm;
          const j = (v: number) => Math.max(1, Math.round(v * (0.85 + rng() * 0.3)));
          const call = (task: string, sec: number, k: number, cached: boolean, hit = false) => {
            const tokensIn = hit ? 0 : j(L.avgTokensIn);
            const tokensOut = hit ? 0 : j(L.avgTokensOut);
            const tokensCached = hit || !cached ? 0 : Math.min(tokensIn, j(L.avgTokensCached));
            usage.push({ at: at(sec), chatId: conv, task, model: L.model, tokensIn, tokensOut, tokensCached, fullHistoryTokensEst: j((L.avgFullHistoryTokens * k) / customerMessages), cacheHit: hit, costRm: hit ? 0 : priceTokens(SIMULATED_PRICES_RM_PER_1K[L.model], tokensIn, tokensOut, tokensCached) });
          };
          for (let k = 1; k <= customerMessages; k++) for (let c = 0; c < L.contextAnalysisPerCustomerMessage; c++) call("context_analysis", 20 + k * 60, k, k > 1);
          call("suggest_reply", tA - 5, customerMessages, true);
          call("message_check", tAnswer - 1, customerMessages, true);
          if (has.g || has.w) call("message_check", tNote - 1, customerMessages, true);
          if (rng() < 0.45) call("message_check", tAnswer, customerMessages, true, true);
        }
      }
    }
  }

  // Charged is decided in time order per number and month: the first allowance messages are free; before the charging month nothing is charged.
  const messages: WaServiceRow[] = [];
  for (const [key, rows] of [...messagesByNumberMonth.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const [numberId, month] = key.split("|");
    rows.sort((a, b) => a.at.localeCompare(b.at) || a.conversationId.localeCompare(b.conversationId));
    rows.forEach((r, i) => messages.push({ ...r, id: `${WA_SEED_SERVICE_PREFIX}${month}-${numberId}-${pad(i + 1, 5)}`, charged: month >= chargingMonth(wa) && i >= wa.freeAllowance }));
  }
  const byAt = <T extends { at: string }>(a: T, b: T) => a.at.localeCompare(b.at);
  return {
    messages,
    interventions: interventions.sort(byAt).map((r, i) => ({ ...r, id: `${WA_SEED_INTERVENTION_PREFIX}${pad(i + 1, 5)}` })),
    usage: usage.sort(byAt).map((r, i) => ({ ...r, id: `${WA_USAGE_PREFIX}${pad(i + 1, 5)}` })),
  };
}

/** Charged service messages per number and month, from the generated rows (what the BSP invoice should show). */
export function chargedCounts(messages: WaServiceRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of messages) if (m.charged) out[`${m.month}|${m.numberId}`] = (out[`${m.month}|${m.numberId}`] ?? 0) + 1;
  return out;
}
