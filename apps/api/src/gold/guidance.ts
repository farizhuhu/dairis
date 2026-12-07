import { asc, eq, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import { AgentGuidance, type ChecklistItemState, type GuidanceCitation } from "@dairis/contracts";
import type { AppContext } from "../context.js";
import { parseHandover } from "../airis/scripts.js";
import { stateOf, type ChatState } from "../airis/state.js";
import { goldInfo, sourceLabelOf } from "./lookup.js";
import { allPlaybooks } from "./playbooks.js";
import { allGold } from "./goldCases.js";
import { scenarioByIntent } from "./taxonomy.js";

type ChatRow = typeof schema.chats.$inferSelect;
type Content = {
  categoryId: string;
  scenarioId: string;
  title: string;
  goldCaseIds: string[];
  appliesWhen: string;
  verify: Array<{ id: string; text: string; signal: Signal }>;
  steps: Array<{ id: string; text: string; kind: "step" | "decision"; branches: Array<{ when: string; then: string }>; signal: Signal; stpCandidate: boolean }>;
  escalateWhen: string;
  closeWhen: string;
  teamScope: string[];
};
type Signal = { kind: "identity_verified" | "case_opened" | "agent_confirms" } | { kind: "customer_said" | "agent_said"; any: string[] };

const MAX_GOLD_CASES = 3;
const EVIDENCE_CHARS = 80;

/** Curly quotes and dashes become plain ones, case is folded, so "I’m" matches "i'm". */
const fold = (s: string) => s.replace(/[‘’‛]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ").toLowerCase();
const cut = (s: string) => (s.length > EVIDENCE_CHARS ? `${s.slice(0, EVIDENCE_CHARS - 1)}…` : s);

export const playbookKey = (playbookId: string, version: number) => `${playbookId}:v${version}`;

interface Signals {
  verified: boolean;
  caseTicket: string | null;
  customer: string[];
  agent: string[];
  confirmed: ChatState["playbook"][string];
}

const firstHit = (messages: string[], words: string[]) => {
  const needles = words.map(fold).filter(Boolean);
  return messages.find((m) => needles.some((n) => fold(m).includes(n)));
};

/** Is one checklist item done, and how does Daisy know? */
function judge(item: { kind: "check" | "step" | "decision"; id: string; signal: Signal }, s: Signals): Pick<ChecklistItemState, "doneBy" | "evidence" | "chosenBranch"> | null {
  const confirmed = s.confirmed[item.id];
  if (item.kind === "decision" || item.signal.kind === "agent_confirms") return confirmed ? { doneBy: "agent", evidence: null, chosenBranch: item.kind === "decision" ? confirmed.branch : null } : null;
  switch (item.signal.kind) {
    case "identity_verified":
      return s.verified ? { doneBy: "system", evidence: "Identity verified · 3 of 3 checks", chosenBranch: null } : null;
    case "case_opened":
      return s.caseTicket ? { doneBy: "system", evidence: `Case ${s.caseTicket} opened`, chosenBranch: null } : null;
    case "customer_said":
    case "agent_said": {
      const who = item.signal.kind === "customer_said" ? "Customer" : "Agent";
      const hit = firstHit(item.signal.kind === "customer_said" ? s.customer : s.agent, item.signal.any);
      return hit ? { doneBy: "conversation", evidence: `${who}: "${cut(hit.trim())}"`, chosenBranch: null } : null;
    }
  }
}

function checklist(c: Content, s: Signals): { items: ChecklistItemState[]; next: ChecklistItemState | null; done: number } {
  const raw = [
    ...c.verify.map((v) => ({ id: v.id, section: "verify" as const, text: v.text, kind: "check" as const, branches: [], signal: v.signal, stp: false })),
    ...c.steps.map((st) => ({ id: st.id, section: "step" as const, text: st.text, kind: st.kind, branches: st.branches.map((b) => ({ when: b.when, then: b.then })), signal: st.signal, stp: st.stpCandidate })),
  ];
  const states = raw.map((r) => judge(r, s));
  const nextIdx = states.findIndex((j) => !j);
  const items = raw.map((r, i): ChecklistItemState => {
    const j = states[i];
    const needs = r.kind === "decision" || r.signal.kind === "agent_confirms";
    return {
      id: r.id,
      section: r.section,
      order: i,
      text: r.text,
      kind: r.kind,
      branches: r.branches,
      status: j ? "done" : i === nextIdx ? (needs ? "confirm" : "next") : "pending",
      doneBy: j?.doneBy ?? null,
      evidence: j?.evidence ?? null,
      chosenBranch: j?.chosenBranch ?? null,
      checkSource: needs ? "agent" : r.signal.kind === "identity_verified" || r.signal.kind === "case_opened" ? "system" : "conversation",
      needsAgentConfirmation: needs,
      stpCandidate: r.stp,
    };
  });
  return { items, next: nextIdx >= 0 ? items[nextIdx] : null, done: states.filter(Boolean).length };
}

/** The signals Daisy can read from one chat: identity, an opened or closed case, and what each side said. Never stores or returns customer text beyond a quoted 80-character evidence line. */
function signalsOf(ctx: AppContext, chat: ChatRow, state: ChatState, key: string): Signals {
  const msgs = ctx.db.select({ sender: schema.messages.sender, text: schema.messages.text }).from(schema.messages).where(eq(schema.messages.chatId, chat.id)).orderBy(asc(schema.messages.sentAt), asc(sql`rowid`)).all();
  return {
    verified: chat.verified,
    caseTicket: state.openedCase?.ticketId ?? (chat.section === "ended" ? (state.close?.ticketId ?? null) : null),
    customer: msgs.filter((m) => m.sender === "customer").map((m) => m.text),
    agent: msgs.filter((m) => m.sender === "agent").map((m) => m.text),
    confirmed: state.playbook[key] ?? {},
  };
}

/** The playbook that applies to a chat (newest approved, not suspended, same scenario and team), or null. */
export function playbookFor(ctx: AppContext, scenarioId: string, team: string) {
  return allPlaybooks(ctx)
    .filter((p) => p.live && !p.suspendedReason && (p.live.content as Content).scenarioId === scenarioId && (p.live.content as Content).teamScope.includes(team))
    .sort((a, b) => (b.live!.decidedAt ?? "").localeCompare(a.live!.decidedAt ?? "") || b.header.id.localeCompare(a.header.id))[0];
}

/**
 * AirisPanel.guidance: approved, live guidance for the chat's scenario within the assigned agent's team.
 * The scenario comes from the handover intent through the taxonomy; no match, or an unassigned chat, gives null.
 */
export function guidanceFor(ctx: AppContext, chat: ChatRow, state: ChatState, handoverText: string): AgentGuidance | null {
  const intent = state.handover?.intent || parseHandover(handoverText).intent;
  const hit = intent ? scenarioByIntent(ctx, intent) : null;
  const team = chat.agentId ? ctx.db.select({ t: schema.agents.team }).from(schema.agents).where(eq(schema.agents.id, chat.agentId)).get()?.t : undefined;
  if (!hit || !team) return null;

  const cite = (g: ReturnType<typeof allGold>[number]): GuidanceCitation => {
    const c = g.live!.content;
    return { goldCaseId: g.header.id, version: g.live!.version, title: c.title, sourceType: g.header.sourceType!, sourceLabel: sourceLabelOf(g.header.sourceType, g.header.sourceRef), realCase: g.header.sourceType !== "authored_example", recommendedHandling: c.recommendedHandling, appliesWhen: c.appliesWhen };
  };
  const goldCases = allGold(ctx)
    .filter((g) => g.live && g.live.content.scenarioId === hit.scenario.id && (g.live.content.teamScope as string[]).includes(team))
    .sort((a, b) => Number(b.header.sourceType !== "authored_example") - Number(a.header.sourceType !== "authored_example") || (b.live!.decidedAt ?? "").localeCompare(a.live!.decidedAt ?? "") || a.header.id.localeCompare(b.header.id))
    .slice(0, MAX_GOLD_CASES)
    .map(cite);

  const pb = playbookFor(ctx, hit.scenario.id, team);
  let playbook: AgentGuidance["playbook"] = null;
  if (pb?.live) {
    const c = pb.live.content as Content;
    const { items, next, done } = checklist(c, signalsOf(ctx, chat, state, playbookKey(pb.header.id, pb.live.version)));
    playbook = {
      playbookId: pb.header.id,
      version: pb.live.version,
      title: c.title,
      appliesWhen: c.appliesWhen,
      next,
      items,
      progress: { done, of: items.length },
      escalateWhen: c.escalateWhen,
      closeWhen: c.closeWhen,
      citations: c.goldCaseIds.map((id) => {
        const g = goldInfo(ctx, id);
        return { goldCaseId: id, sourceType: g?.header.sourceType ?? "authored_example", sourceLabel: sourceLabelOf(g?.header.sourceType ?? "authored_example", g?.header.sourceRef ?? null) };
      }),
      automationAuthorised: false,
    };
  }
  return AgentGuidance.parse({ categoryLabel: hit.category.label, scenarioLabel: hit.scenario.label, goldCases, playbook });
}

/** The applicable playbook's checklist for confirming an item; undefined when none applies. */
export function livePlaybookOf(ctx: AppContext, chat: ChatRow, handoverText: string) {
  const state = stateOf(chat);
  const g = guidanceFor(ctx, chat, state, handoverText);
  return g?.playbook ?? null;
}
