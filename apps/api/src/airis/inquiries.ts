import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import { AccountSearchResponse, AgentBrief, ChatDetail, Inquiry, type AirisPanel, type SearchType } from "@dairis/contracts";
import type { z } from "zod";
import type { AppContext } from "../context.js";
import { HttpError } from "../context.js";
import { articleRef } from "../gold/brief.js";
import { maskAccountNo, mentionsIn, normalise, resolveType, suggestTopic, type FoundType } from "../chats/accountSearch.js";
import { stateOf, type ChatState } from "./state.js";
import { findScenario, worldOfCustomerId } from "../live/world.js";

/**
 * Multiple inquiries (docs/multi-inquiry.md). Inquiry 1 is derived from the chat row and the scenario; inquiries 2 and up live in chat_inquiries.
 * Nothing here logs or audits a search query or a revealed value.
 */

type ChatRow = typeof schema.chats.$inferSelect;
type CustomerRow = typeof schema.customers.$inferSelect;
type InquiryRow = typeof schema.chatInquiries.$inferSelect;
export type InquiryOut = z.infer<typeof Inquiry>;
export type Relation = "same_owner" | "third_party";

export const MAX_ADDED = 5;
const REF_TTL_MS = 10 * 60_000;

/** Everything one inquiry needs, whichever way it is stored. */
export interface InquiryView {
  number: number;
  customer: CustomerRow;
  topic: string;
  relation: "primary" | Relation;
  verified: boolean;
  verifyPassed: number;
  verifyRequested: boolean;
  authorisation: "not_needed" | "requested" | "granted";
  sourceMessageId: string | null;
}

export const accountsOf = (ctx: AppContext) => ctx.scenarios.accounts;
const customerOf = (ctx: AppContext, id: string) => ctx.db.select().from(schema.customers).where(eq(schema.customers.id, id)).get();
export const inquiryRows = (ctx: AppContext, chatId: string): InquiryRow[] => ctx.db.select().from(schema.chatInquiries).where(eq(schema.chatInquiries.chatId, chatId)).orderBy(asc(schema.chatInquiries.number)).all();

/** Inquiry 1 first, then the added ones in order. */
export function inquiryViews(ctx: AppContext, chat: ChatRow, state: ChatState = stateOf(chat)): InquiryView[] {
  const primary = customerOf(ctx, chat.customerId);
  if (!primary) return [];
  const sc = findScenario(ctx, chat);
  const views: InquiryView[] = [
    { number: 1, customer: primary, topic: sc?.inquiryTopic ?? "General", relation: "primary", verified: chat.verified, verifyPassed: chat.verified ? 3 : Math.min(3, state.verifyPassed), verifyRequested: state.verifyRequested, authorisation: "not_needed", sourceMessageId: null },
  ];
  for (const r of inquiryRows(ctx, chat.id)) {
    const c = r.customerId === primary.id ? primary : customerOf(ctx, r.customerId);
    if (c) views.push({ number: r.number, customer: c, topic: r.topic, relation: r.relation, verified: r.verified, verifyPassed: r.verifyPassed, verifyRequested: r.verifyRequested, authorisation: r.authorisation, sourceMessageId: r.sourceMessageId });
  }
  return views;
}

export const viewOf = (ctx: AppContext, chat: ChatRow, number: number): InquiryView | undefined => inquiryViews(ctx, chat).find((v) => v.number === number);

export function toInquiry(v: InquiryView): InquiryOut {
  const c = v.customer;
  return Inquiry.parse({
    number: v.number,
    topic: v.topic,
    accountName: c.account,
    accountNoMasked: maskAccountNo(c.accountNo),
    nameMasked: c.nameMasked,
    nricMasked: c.nricMasked,
    phoneMasked: c.phoneMasked,
    relation: v.relation,
    verified: v.verified,
    verifyPassed: v.verifyPassed,
    of: 3,
    verifyRequested: v.verifyRequested,
    authorisation: v.authorisation,
    sourceMessageId: v.sourceMessageId,
  });
}

/** A third party must authorise before checks start, and before anything is revealed. */
export const needsAuthorisation = (v: InquiryView) => v.relation === "third_party" && v.authorisation !== "granted";

/** The inquiry the next identity-check token counts toward: the most recently requested one that is not verified yet. */
export function waitingInquiry(ctx: AppContext, chat: ChatRow, state: ChatState): number | null {
  const order = state.verifyRequested && !state.verifyOrder.includes(1) ? [1, ...state.verifyOrder] : state.verifyOrder;
  if (order.length === 0) return null;
  const rows = inquiryRows(ctx, chat.id);
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i];
    if (n === 1 ? !chat.verified : rows.some((r) => r.number === n && r.verifyRequested && !r.verified)) return n;
  }
  return null;
}

/** Same owner: the same NRIC, or the same passport when both have one. Anything else is a different owner. */
export function relationOf(primary: CustomerRow, other: CustomerRow): Relation {
  if (primary.nricFull === other.nricFull) return "same_owner";
  if (primary.passportFull && other.passportFull && primary.passportFull.toLowerCase() === other.passportFull.toLowerCase()) return "same_owner";
  return "third_party";
}

/** What an inquiry's customers already hold, by identifier type, for the account hint. */
function heldIdentifiers(ctx: AppContext, customers: CustomerRow[]) {
  const held = new Map<FoundType, Set<string>>();
  const add = (t: FoundType, v: string | null | undefined) => {
    if (!v) return;
    if (!held.has(t)) held.set(t, new Set());
    held.get(t)!.add(normalise(t, v));
  };
  for (const c of customers) {
    add("phone", c.phoneFull);
    add("account_no", c.accountNo);
    add("nric", c.nricFull);
    add("passport", c.passportFull);
    add("email", c.email);
    for (const t of ctx.db.select({ id: schema.tickets.id }).from(schema.tickets).where(eq(schema.tickets.customerId, c.id)).all()) add("ticket", t.id);
  }
  return held;
}

/** The first identifier a customer message names that no inquiry of the chat holds, and that is not the source of an inquiry. */
export function accountHintsFor(ctx: AppContext, chat: ChatRow, messages: Array<{ id: string; sender: string; text: string }>): Map<string, { query: string; type: FoundType }> {
  const out = new Map<string, { query: string; type: FoundType }>();
  const views = inquiryViews(ctx, chat);
  const sources = new Set(views.flatMap((v) => (v.sourceMessageId ? [v.sourceMessageId] : [])));
  const held = heldIdentifiers(ctx, views.map((v) => v.customer));
  for (const m of messages) {
    if (m.sender !== "customer" || sources.has(m.id) || /^\[answer:/i.test(m.text.trim())) continue;
    const hit = mentionsIn(m.text).find((x) => !held.get(x.type)?.has(x.key));
    if (hit) out.set(m.id, { query: hit.text, type: hit.type });
  }
  return out;
}

// ---------- search ----------

/** Opaque, short-lived references, only issued by a search. Memory only: a restart makes every old reference invalid. */
export class RefStore {
  private refs = new Map<string, { chatId: string; customerId: string; expires: number }>();

  issue(chatId: string, customerId: string): string {
    const now = Date.now();
    for (const [k, v] of this.refs) if (v.expires <= now) this.refs.delete(k);
    const ref = `ref-${randomUUID()}`;
    this.refs.set(ref, { chatId, customerId, expires: now + REF_TTL_MS });
    return ref;
  }

  /** The customer a reference was issued for in this chat, or null when it is unknown, forged, expired or for another chat. */
  customerOf(chatId: string, ref: string): string | null {
    const hit = this.refs.get(ref);
    if (!hit) return null;
    if (hit.expires <= Date.now()) {
      this.refs.delete(ref);
      return null;
    }
    return hit.chatId === chatId ? hit.customerId : null;
  }

  drop(ref: string) {
    this.refs.delete(ref);
  }
}

function customersFor(ctx: AppContext, type: FoundType, key: string): CustomerRow[] {
  if (type === "ticket") {
    const row = ctx.db.select().from(schema.tickets).where(eq(schema.tickets.id, key)).get();
    const c = row ? customerOf(ctx, row.customerId) : undefined;
    return c ? [c] : [];
  }
  const field = (c: CustomerRow) => (type === "phone" ? c.phoneFull : type === "account_no" ? c.accountNo : type === "nric" ? c.nricFull : type === "passport" ? c.passportFull : c.email);
  return ctx.db
    .select()
    .from(schema.customers)
    .all()
    .filter((c) => {
      const v = field(c);
      return !!v && normalise(type, v) === key;
    });
}

/** Exact match only, at most 5 matches, masked values only. The caller audits; the query is not returned or kept. */
export function searchAccounts(ctx: AppContext, chat: ChatRow, refs: RefStore, body: { query: string; type: SearchType; messageId?: string }): z.infer<typeof AccountSearchResponse> {
  const { used, detected } = resolveType(body.type, body.query);
  const views = inquiryViews(ctx, chat);
  const primary = views[0]?.customer;
  const found = used === "unknown" || !primary ? [] : customersFor(ctx, used, normalise(used, body.query)).filter((c) => worldOfCustomerId(c.id) === chat.world).slice(0, 5);
  let topicText: string | null = null;
  if (found.length) {
    if (body.messageId) {
      const m = ctx.db.select().from(schema.messages).where(and(eq(schema.messages.id, body.messageId), eq(schema.messages.chatId, chat.id))).get();
      if (!m) throw new HttpError(404, "That message is not in this chat");
      topicText = m.text;
    } else topicText = ctx.db.select().from(schema.messages).where(and(eq(schema.messages.chatId, chat.id), eq(schema.messages.sender, "customer"))).orderBy(desc(schema.messages.sentAt), desc(sql`rowid`)).get()?.text ?? null;
  }
  const suggested = suggestTopic(topicText, accountsOf(ctx).topics);
  return AccountSearchResponse.parse({
    type: body.type,
    detectedType: detected,
    topics: accountsOf(ctx).topics.map((t) => t.name),
    matches: found.map((c) => {
      const inChat = views.find((v) => v.customer.id === c.id);
      return {
        ref: refs.issue(chat.id, c.id),
        accountName: c.account,
        accountNoMasked: maskAccountNo(c.accountNo),
        phoneMasked: c.phoneMasked,
        nameMasked: c.nameMasked,
        relation: inChat ? "in_this_chat" : relationOf(primary!, c),
        inquiryNumber: inChat?.number ?? null,
        suggestedTopic: suggested,
      };
    }),
  });
}

// ---------- panel ----------

const fill = (t: string, vars: Record<string, string>) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), t);
export const fillAccount = (t: string, v: InquiryView) => fill(t, { account: v.customer.account, phone: v.customer.phoneMasked, topic: v.topic });

/** The card for an added inquiry (null for inquiry 1). */
export function panelInquiry(v: InquiryView): AirisPanel["inquiry"] {
  if (v.number < 2) return null;
  const third = v.relation === "third_party";
  const granted = v.authorisation === "granted";
  const title = v.verified ? "Verified" : third && !granted ? "Authorisation First" : "Verify First";
  const steps: NonNullable<AirisPanel["inquiry"]>["steps"] = [
    ...(third ? [{ id: "authorisation" as const, label: "Account Holder Authorises", done: granted }] : []),
    { id: "checks" as const, label: "Identity Checks", done: v.verified },
  ];
  const nextAction = v.verified ? null : third && v.authorisation === "not_needed" ? "request_authorisation" : (!third || granted) && !v.verifyRequested ? "verify_identity" : null;
  return { number: v.number, title: `Inquiry ${v.number} · ${title}`, topic: v.topic, accountName: v.customer.account, relation: v.relation, steps, passed: v.verifyPassed, of: 3, verified: v.verified, authorisation: v.authorisation, nextAction };
}

/** The Agent Brief while an added inquiry is active: the topic's lines and article, and no playbook. */
export function inquiryBrief(ctx: AppContext, v: InquiryView): z.infer<typeof AgentBrief> {
  const topic = accountsOf(ctx).topics.find((t) => t.name === v.topic);
  const vars = { topic: v.topic, account: v.customer.account };
  const now = topic ? fill(topic.briefNow, vars) : `${v.topic} on ${v.customer.account}`;
  const next = topic ? (v.verified ? topic.briefDone : topic.briefNext) : null;
  return AgentBrief.parse({
    now,
    soFar: v.verified ? ["Identity verified"] : [],
    next: next ? { text: next, source: "airis" } : null,
    classification: null,
    article: articleRef(ctx, topic?.articleId),
    playbook: null,
    recommendationKey: null,
  });
}

// ---------- detail ----------

export function detailInquiries(ctx: AppContext, chat: ChatRow): Pick<z.infer<typeof ChatDetail>, "inquiries" | "activeInquiry"> {
  const state = stateOf(chat);
  const views = inquiryViews(ctx, chat, state);
  const active = views.some((v) => v.number === state.activeInquiry) ? state.activeInquiry : 1;
  return { inquiries: views.map(toInquiry), activeInquiry: active };
}
