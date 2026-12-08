import { asc, eq, sql } from "drizzle-orm";
import { schema } from "@dairis/db";
import { ArticulatorCheck, ReaderProfile, type ArticulatorStyle } from "@dairis/contracts";
import { normText, wordCount, type LevelId } from "@dairis/scenarios";
import { ArticulateOut } from "../ai/types.js";
import { redact, writeAudit } from "../audit/index.js";
import { scenarioOf } from "../airis/panel.js";
import { parseHandover } from "../airis/scripts.js";
import { patchArticulator, stateOf } from "../airis/state.js";
import type { AppContext } from "../context.js";
import { chatMeta, customerMessageCount } from "../replies/context.js";
import { draftHash, firstSentence, fill, hardWordsIn, hintFor, lowerLevel, readerName, ruleCheck, verdictOf, withVersions, type ReaderCtx } from "./rules.js";

type ChatRow = typeof schema.chats.$inferSelect;
const IDENTITY_ANSWER = /^\[answer:[^\]]*\]$/i;
const MAX_OFFERED = 10;
const MAX_FLAGGED = 50;
const MAX_CACHED = 20;
const AIRIS = "airis";

export const isIdentityAnswer = (text: string) => IDENTITY_ANSWER.test(text.trim());

/** Everything the rules need about this chat's reader, or null when the chat has no scenario (no reader). */
export function readerOf(ctx: AppContext, chat: ChatRow) {
  const sc = scenarioOf(ctx, chat);
  if (!sc) return null;
  const file = ctx.scenarios.articulator;
  const art = sc.articulator;
  const state = stateOf(chat).articulator;
  const customer = ctx.db.select({ n: schema.customers.nameMasked }).from(schema.customers).where(eq(schema.customers.id, chat.customerId)).get();
  const { name, masked } = readerName(customer?.n ?? sc.customer.maskedName, file.copy.readerFallback);
  const base: LevelId = art?.reader?.words ?? "everyday";
  const level = (state.lowered.at(-1)?.to as LevelId | undefined) ?? base;
  const ctxR: ReaderCtx = { name, masked, level, emotion: chat.emotion ?? null };
  const language = art?.reader?.language ?? (parseHandover(sc.handoverSummary).language || "English");
  return { sc, file, art, state, reader: ctxR, language };
}

const messagesOf = (ctx: AppContext, chatId: string) => ctx.db.select().from(schema.messages).where(eq(schema.messages.chatId, chatId)).orderBy(asc(schema.messages.sentAt), sql`rowid`).all();

/** "How Mei Ling Reads": a pure read of the chat, the scenario and articulator.yaml. */
export function buildReader(ctx: AppContext, chat: ChatRow): ReaderProfile | null {
  const r = readerOf(ctx, chat);
  if (!r) return null;
  const { file, state, reader } = r;
  const customerMsgs = messagesOf(ctx, chat.id).filter((m) => m.sender === "customer" && !isIdentityAnswer(m.text));
  const avg = customerMsgs.length ? customerMsgs.reduce((a, m) => a + wordCount(m.text), 0) / customerMsgs.length : 0;
  const band = file.lengthBands.find((b) => b.upTo === undefined || avg <= b.upTo) ?? file.lengthBands.at(-1)!;
  const level = file.levels.find((l) => l.id === reader.level)!;
  const last = state.lowered.at(-1);
  const advice = reader.emotion ? file.moodAdvice[reader.emotion] : undefined;
  const verdicts = Object.values(state.verdicts);
  return ReaderProfile.parse({
    name: reader.name,
    words: {
      level: level.id,
      label: level.label,
      advice: level.advice,
      lowered: last ? { at: last.at, quote: last.quote, note: fill(file.copy.notes.lowered, { name: reader.name, quote: firstSentence(last.quote) }) } : null,
    },
    length: { label: band.label, advice: band.advice },
    mood: advice && reader.emotion ? { label: reader.emotion, advice } : null,
    language: r.language,
    fromMessages: customerMsgs.length,
    understood: { yes: verdicts.filter((v) => v === "understood").length, of: verdicts.length },
  });
}

/** The scenario's presenter draft, or null. */
export const demoDraftOf = (ctx: AppContext, chat: { scenarioId: string }) => scenarioOf(ctx, chat)?.articulator?.demoDraft ?? null;

/** The real provider's versions for a draft with no canned match: cached by analysis version and draft hash (like LM4), metered as "articulate". */
async function modelVersions(ctx: AppContext, chat: ChatRow, text: string, check: ArticulatorCheck, r: NonNullable<ReturnType<typeof readerOf>>): Promise<ArticulatorCheck["versions"] | null> {
  const st = stateOf(chat);
  const version = st.analysis?.version ?? customerMessageCount(ctx, chat.id);
  const key = `${version}:${check.draftHash}`;
  const hit = st.articulator.cache[key];
  if (hit) {
    ctx.ai.recordCacheHit("articulate", { ...chatMeta(ctx, chat), version });
    return hit;
  }
  const mood = r.reader.emotion ? { emotion: r.reader.emotion, advice: r.file.moodAdvice[r.reader.emotion] ?? null } : null;
  const glossary = hardWordsIn(text, r.reader.level, r.file).map((h) => ({ term: h.written, plain: h.plain }));
  const input = { scenarioId: r.sc.id, step: chat.step, draft: redact(text), reader: { name: r.reader.name, level: r.reader.level, language: r.language, mood }, hardWords: check.hardWords, glossary };
  const run = await ctx.ai.run("articulate", input, ArticulateOut, chatMeta(ctx, chat));
  if (run.confidence <= 0 || !run.output.versions.length) return null;
  patchArticulator(ctx.db, chat.id, (a) => {
    const cache = { ...a.cache, [key]: run.output.versions };
    for (const k of Object.keys(cache).slice(0, Math.max(0, Object.keys(cache).length - MAX_CACHED))) delete cache[k];
    return { cache };
  });
  return run.output.versions;
}

/**
 * The Articulator AI part of a draft check. With the Mock provider (or no usable model answer) the rules decide, and no model is called.
 * useModel false (the advise route, while the agent types): the rules only, never a model call (LM4).
 * Notes the versions offered and, the first time a draft is flagged, audits articulator.draft_flagged (the hash, never the text).
 */
export async function articulatorCheck(ctx: AppContext, chat: ChatRow, text: string, actor: string, useModel = true): Promise<ArticulatorCheck | null> {
  const r = readerOf(ctx, chat);
  if (!r) return null;
  const { check: ruled, canned } = ruleCheck(text, r.file, r.reader, r.art, matchArticulated(chat, text) === "explain");
  let check = ruled;
  if (useModel && check.fit !== "easy" && !canned && ctx.ai.provider !== "mock") {
    const versions = await modelVersions(ctx, chat, text, check, r);
    if (versions) check = withVersions(check, text, r.file, r.reader, versions);
  }
  const fresh = stateOf(ctx.db.select().from(schema.chats).where(eq(schema.chats.id, chat.id)).get() ?? chat).articulator;
  const flag = check.fit !== "easy" && !fresh.flagged.includes(check.draftHash);
  patchArticulator(ctx.db, chat.id, (a) => ({
    offered: check.versions.length ? [...a.offered.filter((o) => !check.versions.some((v) => draftHash(v.text) === o.hash)), ...check.versions.map((v) => ({ hash: draftHash(v.text), style: v.style }))].slice(-MAX_OFFERED) : a.offered,
    flagged: flag ? [...a.flagged, check.draftHash].slice(-MAX_FLAGGED) : a.flagged,
  }));
  if (flag) writeAudit(ctx.db, { actor, action: "articulator.draft_flagged", target: chat.id, payload: { fit: check.fit, hardWords: check.hardWords.length, draftHash: check.draftHash } });
  return ArticulatorCheck.parse(check);
}

/** Whether a sent text is one the agent was offered (or the current Explain Simply text). Returns the style, else null. */
export function matchArticulated(chat: ChatRow, text: string): ArticulatorStyle | "explain" | null {
  const a = stateOf(chat).articulator;
  const h = draftHash(text);
  const offered = a.offered.find((o) => o.hash === h);
  if (offered) return offered.style;
  const hints = Object.values(a.hints);
  const current = hints.at(-1);
  return current && normText(current.explain) === normText(text) ? "explain" : null;
}

/** Keep Mine: remember the choice for this draft and audit it. */
export function keepDraft(ctx: AppContext, chat: ChatRow, hash: string, actor: string) {
  patchArticulator(ctx.db, chat.id, (a) => ({ kept: a.kept.includes(hash) ? a.kept : [...a.kept, hash].slice(-MAX_FLAGGED) }));
  writeAudit(ctx.db, { actor, action: "articulator.version_kept", target: chat.id, payload: { draftHash: hash } });
}

/**
 * The feedback rules, on each customer message (no model call). The verdict is for the last agent message before the customer message.
 * Confusion lowers the reader's level one step and attaches an Explain Simply hint; an understood phrase marks it understood.
 */
export function recordFeedback(ctx: AppContext, chat: ChatRow, messageId: string | undefined, text: string): boolean {
  const r = readerOf(ctx, chat);
  if (!r || isIdentityAnswer(text)) return false;
  const msgs = messagesOf(ctx, chat.id);
  const at = messageId ? msgs.findIndex((m) => m.id === messageId) : -1;
  const prior = at >= 0 ? msgs.slice(0, at) : msgs;
  const agent = [...prior].reverse().find((m) => m.sender === "agent");
  if (!agent || r.state.verdicts[agent.id]) return false;
  const verdict = verdictOf(text, r.file);
  if (!verdict) return false;
  if (verdict === "understood") {
    patchArticulator(ctx.db, chat.id, (a) => ({ verdicts: { ...a.verdicts, [agent.id]: "understood" } }));
    writeAudit(ctx.db, { actor: AIRIS, action: "articulator.reply_understood", target: chat.id, payload: { agentMessageId: agent.id } });
    return true;
  }
  const hint = hintFor(agent.text, text, r.file, r.reader, r.art);
  const to = lowerLevel(r.file, r.reader.level);
  const lowered = to !== r.reader.level;
  patchArticulator(ctx.db, chat.id, (a) => ({
    verdicts: { ...a.verdicts, [agent.id]: "not_understood" },
    hints: messageId ? { ...a.hints, [messageId]: hint } : a.hints,
    lowered: lowered ? [...a.lowered, { at: new Date().toISOString(), from: r.reader.level, to, quote: redact(text).slice(0, 80) }] : a.lowered,
  }));
  writeAudit(ctx.db, { actor: AIRIS, action: "articulator.reply_not_understood", target: chat.id, payload: { agentMessageId: agent.id, term: hint.term } });
  if (lowered) writeAudit(ctx.db, { actor: AIRIS, action: "articulator.level_lowered", target: chat.id, payload: { from: r.reader.level, to } });
  return true;
}
