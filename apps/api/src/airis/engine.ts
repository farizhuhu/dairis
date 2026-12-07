import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { schema } from "@dairis/db";
import { CheckDraftResponse, OpenCaseResponse, Emotion, RevealResponse, SendMessageResponse, type AirisPanel, type CloseChat, type RevealField } from "@dairis/contracts";
import type { ChatScenario } from "@dairis/scenarios";
import { AbuseOut, CaseCheckOut, EmotionOut, HandoverOut, SuggestOut } from "../ai/types.js";
import { writeAudit } from "../audit/index.js";
import { HttpError, type AppContext } from "../context.js";
import { checkMessage } from "./check.js";
import { applyCaseAction, caseCheckOf, ticketStatusOf } from "./cases.js";
import { closeChat } from "./close.js";
import { postMessage } from "./messages.js";
import { buildPanel, scenarioOf } from "./panel.js";
import { airisOf, DEFAULTS, parseTicketDraft, expectedReplies, findTaggedStep, hasBlock, isPolicyStep, nextAgentMessageStep } from "./scripts.js";
import { patchState, stateOf } from "./state.js";
import { playbookKey, playbookRun } from "../gold/brief.js";

type ChatRow = typeof schema.chats.$inferSelect;
type Reason = z.infer<typeof CloseChat>["reason"];
type Field = z.infer<typeof RevealField>["field"];

const TOKEN_ANSWER = /^\[answer:[^\]]*\]$/i;
const REVEAL_TTL_MS = 3000;
const AIRIS = "airis";

/**
 * The step engine. It owns every Airis behaviour on a chat: Pulse Check, identity checks, message checks,
 * the abuse policy, emotion and case check, close. chats.step is the last scripted step that has run.
 * Customer replies are never faked: the simulator posts them through the webhook, and the engine counts them.
 * All work on one chat is serialised through lock(), so a webhook, a timer and an agent click cannot interleave.
 */
export class Engine {
  private tails = new Map<string, Promise<unknown>>();
  private pending = new Set<Promise<void>>();
  private timers = new Set<NodeJS.Timeout>();
  private scheduled = new Set<string>();
  private revealed = new Map<string, { field: Field; until: number }>();
  private stopped = false;

  constructor(private ctx: AppContext) {
    // Any assignment (webhook, status change, a slot freed by close) starts Airis on that chat.
    ctx.bus.subscribe((e) => {
      if (e.type === "chat.assigned") this.spawn(e.chatId, () => this.onAssigned(e.chatId));
    });
  }

  // ---------- plumbing ----------

  private delay() {
    const n = Number(this.ctx.env.AIRIS_AUTO_DELAY_MS ?? 800);
    return Number.isFinite(n) && n >= 0 ? n : 800;
  }

  private lock<T>(chatId: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.tails.get(chatId) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => undefined);
    this.tails.set(chatId, tail);
    void tail.then(() => {
      if (this.tails.get(chatId) === tail) this.tails.delete(chatId);
    });
    return run;
  }

  /** Runs fn on the chat after ms, under its lock. Tracked so tests can await settled(). */
  private later(chatId: string, ms: number, fn: () => Promise<void> | void) {
    if (this.stopped) return;
    const p = new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        this.timers.delete(t);
        this.lock(chatId, fn)
          .catch((err) => console.error(`[airis] ${chatId}: ${(err as Error).message}`))
          .finally(resolve);
      }, ms);
      this.timers.add(t);
      t.unref();
    });
    this.pending.add(p);
    void p.then(() => this.pending.delete(p));
  }

  /** Runs fn on the chat under its lock, so a reminder or auto-close cannot interleave with a webhook, an agent click or a close. */
  exclusive<T>(chatId: string, fn: () => Promise<T> | T): Promise<T> {
    return this.lock(chatId, fn);
  }

  /** Runs fn on the chat at once (behind any work already queued for it). Tracked like later(). */
  private spawn(chatId: string, fn: () => Promise<void> | void) {
    if (this.stopped) return;
    const p = this.lock(chatId, fn)
      .catch((err) => console.error(`[airis] ${chatId}: ${(err as Error).message}`))
      .then(() => undefined);
    this.pending.add(p);
    void p.then(() => this.pending.delete(p));
  }

  /** Resolves when no scheduled Airis action is waiting. For tests. */
  async settled() {
    while (this.pending.size) await Promise.all([...this.pending]);
    await Promise.all([...this.tails.values()]);
  }

  stop() {
    this.stopped = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  private chat(id: string): ChatRow | undefined {
    return this.ctx.db.select().from(schema.chats).where(eq(schema.chats.id, id)).get();
  }
  private mustChat(id: string): ChatRow {
    const c = this.chat(id);
    if (!c) throw new HttpError(404, `Chat ${id} not found`);
    return c;
  }
  private live(id: string): ChatRow {
    const c = this.mustChat(id);
    if (!c.agentId) throw new HttpError(409, "This chat is still waiting for an agent");
    if (c.section === "ended") throw new HttpError(409, "This chat has ended");
    return c;
  }
  private audit(actor: string, action: string, target: string, payload: Record<string, unknown>) {
    return writeAudit(this.ctx.db, { actor, action, target, payload });
  }

  /** Sets the step, resets the per-step counters and clears the cached suggestion and block. */
  private enterStep(chatId: string, idx: number) {
    this.ctx.db.update(schema.chats).set({ step: idx }).where(eq(schema.chats.id, chatId)).run();
    patchState(this.ctx.db, chatId, { replies: 0, suggestion: null, lastBlock: null });
  }

  // ---------- assignment ----------

  /** Step 0 runs when the chat is assigned: handover summary, case check and first emotion through the provider. */
  private async onAssigned(chatId: string) {
    const chat = this.chat(chatId);
    const sc = chat && scenarioOf(this.ctx, chat);
    if (!chat || !sc || !chat.agentId || chat.section === "ended") return;
    const input = { scenarioId: sc.id, step: 0 };
    const meta = { chatId };
    const [handover, caseCheck, emo] = await Promise.all([
      this.ctx.ai.run("handover_summary", input, HandoverOut, meta),
      this.ctx.ai.run("case_check", input, CaseCheckOut, meta),
      this.ctx.ai.run("emotion", input, EmotionOut, meta),
    ]);
    patchState(this.ctx.db, chatId, { handover: handover.output, caseCheck: caseCheck.output });
    this.ctx.db.update(schema.chats).set({ emotion: emo.output.emotion, section: "pulse" }).where(eq(schema.chats.id, chatId)).run();
    const { action, linkedTicket, reasons, confidence } = caseCheck.output;
    this.ctx.bus.publish({ type: "airis.updated", chatId, emotion: emo.output.emotion, caseCheck: { action, ...(linkedTicket ? { linkedTicket } : {}), reasons, confidence } });
    this.audit(AIRIS, "airis.step_run", chatId, { step: 0, trigger: "chat_assigned", agentId: chat.agentId });
    // A queued chat already holds the customer's first message: step 0 is complete, so Pulse Check can go out.
    if (stateOf(this.chat(chatId)!).replies >= expectedReplies(sc, 0)) this.scheduleAuto(chatId);
  }

  // ---------- auto steps (Pulse Check) ----------

  /** If the current step is complete and the next one is automatic, run it after the short pause. */
  private scheduleAuto(chatId: string) {
    const chat = this.chat(chatId);
    const sc = chat && scenarioOf(this.ctx, chat);
    if (!chat || !sc || !chat.agentId || chat.section === "ended") return;
    const idx = chat.step + 1;
    const next = sc.steps[idx];
    if (!next || next.trigger !== "airis_auto" || isPolicyStep(next)) return;
    if (stateOf(chat).replies < expectedReplies(sc, chat.step)) return;
    const key = `${chatId}:${idx}`;
    if (this.scheduled.has(key)) return;
    this.scheduled.add(key);
    this.later(chatId, this.delay(), () => this.runAuto(chatId, idx));
  }

  private async runAuto(chatId: string, idx: number) {
    this.scheduled.delete(`${chatId}:${idx}`);
    const chat = this.chat(chatId);
    const sc = chat && scenarioOf(this.ctx, chat);
    if (!chat || !sc || chat.section === "ended" || chat.step !== idx - 1) return;
    if (stateOf(chat).replies < expectedReplies(sc, chat.step)) return;
    await this.runStep(chat, sc, idx, "airis_auto");
  }

  /** Runs one scripted step: moves chats.step, posts the step's Airis messages, and settles it if no reply is expected. */
  private async runStep(chat: ChatRow, sc: ChatScenario, idx: number, trigger: string) {
    const step = sc.steps[idx];
    this.enterStep(chat.id, idx);
    for (const m of step.messages ?? []) if (m.from === "airis") postMessage(this.ctx, chat.id, "airis", m.text, m.tag ?? null);
    if (idx === 1 && (step.messages ?? []).some((m) => /Pulse Check/i.test(m.tag ?? ""))) this.ctx.bus.publish({ type: "airis.pulse_sent", chatId: chat.id });
    this.audit(AIRIS, "airis.step_run", chat.id, { step: idx, trigger });
    if (expectedReplies(sc, idx) === 0) await this.settle(chat.id);
  }

  /** The current step has all its customer replies: update emotion, section and suggestion, then look for the next auto step. */
  private async settle(chatId: string) {
    const chat = this.chat(chatId);
    const sc = chat && scenarioOf(this.ctx, chat);
    if (!chat || !sc || !chat.agentId || chat.section === "ended") return;
    const meta = { chatId };
    const input = { scenarioId: sc.id, step: chat.step };
    const emo = await this.ctx.ai.run("emotion", input, EmotionOut, meta);
    const step = sc.steps[chat.step];
    let suggestion: string | null = null;
    if (typeof airisOf(step).sug === "string") suggestion = (await this.ctx.ai.run("suggest_reply", input, SuggestOut, meta)).output.reply;
    const section = chat.step === 0 || (chat.step === 1 && stateOf(this.chat(chatId)!).replies < expectedReplies(sc, 1)) ? "pulse" : "active";
    this.ctx.db.update(schema.chats).set({ emotion: emo.output.emotion, section }).where(eq(schema.chats.id, chatId)).run();
    patchState(this.ctx.db, chatId, { suggestion });
    this.ctx.bus.publish({ type: "airis.updated", chatId, emotion: emo.output.emotion });
    this.scheduleAuto(chatId);
  }

  // ---------- customer messages (from the webhook) ----------

  /** Called by the webhook after it stores a customer message and tries to assign the chat. */
  onCustomerMessage(chatId: string, text: string): Promise<void> {
    return this.lock(chatId, () => this.customerMessage(chatId, text));
  }

  private async customerMessage(chatId: string, text: string) {
    const chat = this.chat(chatId);
    const sc = chat && scenarioOf(this.ctx, chat);
    if (!chat || !sc || chat.section === "ended") return;
    // A customer reply also ends the silence: the reminder count starts again from 0.
    let state = patchState(this.ctx.db, chatId, { replies: stateOf(chat).replies + 1, reminders: null });

    // A queued chat only keeps the customer warm; Airis starts when it is assigned.
    if (!chat.agentId) return;

    // Identity answers are tokens only: count them, never store or log what they stand for.
    const isToken = state.verifyRequested && !chat.verified && TOKEN_ANSWER.test(text.trim());
    if (isToken) {
      state = patchState(this.ctx.db, chatId, { verifyPassed: Math.min(3, state.verifyPassed + 1) });
      if (state.verifyPassed >= 3) {
        this.ctx.db.update(schema.chats).set({ verified: true }).where(eq(schema.chats.id, chatId)).run();
        this.ctx.bus.publish({ type: "airis.verified", chatId, passed: 3, of: 3 });
        this.audit(AIRIS, "airis.verified", chatId, { passed: 3, of: 3, method: "airis", values: "tokens only" });
      }
    }

    if (!isToken && !state.policyPending) {
      const abuse = await this.ctx.ai.run("abuse_detect", { scenarioId: sc.id, step: chat.step, text }, AbuseOut, { chatId });
      if (abuse.output.abusive) {
        const n = stateOf(this.chat(chatId)!).warnings + 1;
        patchState(this.ctx.db, chatId, { policyPending: true });
        this.audit(AIRIS, "airis.abuse_detected", chatId, { severity: abuse.output.severity, abusiveCount: n, confidence: abuse.confidence });
        this.later(chatId, this.delay(), () => this.runPolicy(chatId, n));
      }
    }

    if (stateOf(this.chat(chatId)!).replies >= expectedReplies(sc, this.chat(chatId)!.step)) await this.settle(chatId);
  }

  // ---------- abuse policy ----------

  /** n = 1 or 2: respectful warning; 3: polite closure under policy. */
  private async runPolicy(chatId: string, n: number) {
    const chat = this.chat(chatId);
    if (!chat || chat.section === "ended") return;
    if (n <= 2) await this.warn(chat, n as 1 | 2, AIRIS, "auto");
    else await this.policyClose(chat);
  }

  private async warn(chat: ChatRow, n: 1 | 2, actor: string, trigger: "auto" | "agent") {
    const sc = scenarioOf(this.ctx, chat);
    const found = sc ? findTaggedStep(sc, new RegExp(`Respectful Warning ${n} of 2`, "i")) : null;
    const name = (sc?.customer.fullName ?? "").split(" ")[0];
    const text = found?.text ?? (n === 1 ? `I want to help you${name ? `, ${name}` : ""}. ${DEFAULTS.warning1}` : DEFAULTS.warning2);
    const tag = found?.tag ?? `Airis to Customer · Respectful Warning ${n} of 2`;
    if (found && found.idx > chat.step) this.enterStep(chat.id, found.idx);
    patchState(this.ctx.db, chat.id, { warnings: n, policyPending: false });
    postMessage(this.ctx, chat.id, "airis", text, tag);
    this.ctx.db.insert(schema.interventions).values({ id: `int-${randomUUID()}`, chatId: chat.id, kind: "abuse_warning", number: n, original: null, rewrite: null, at: new Date().toISOString() }).run();
    this.ctx.bus.publish({ type: "airis.abuse_warning", chatId: chat.id, number: n });
    this.audit(actor, "airis.abuse_warning", chat.id, { number: n, trigger });
    if (n === 2) {
      patchState(this.ctx.db, chat.id, { supervisorAlerted: true });
      this.ctx.bus.publish({ type: "airis.supervisor_alerted", chatId: chat.id, reason: "second_abuse_warning" });
      this.audit(AIRIS, "airis.supervisor_alerted", chat.id, { reason: "second_abuse_warning" });
    }
    const now = this.chat(chat.id)!;
    this.ctx.bus.publish({ type: "airis.updated", chatId: chat.id, ...(Emotion.safeParse(now.emotion).success ? { emotion: now.emotion as z.infer<typeof Emotion> } : {}) });
    if (sc && expectedReplies(sc, now.step) === 0) await this.settle(chat.id);
  }

  private async policyClose(chat: ChatRow) {
    const sc = scenarioOf(this.ctx, chat);
    const found = sc ? findTaggedStep(sc, /Polite Closure/i) : null;
    if (found && found.idx > chat.step) this.enterStep(chat.id, found.idx);
    postMessage(this.ctx, chat.id, "airis", found?.text ?? DEFAULTS.closure, found?.tag ?? "Airis to Customer · Polite Closure Under Policy");
    await closeChat(this.ctx, chat.id, "abuse_policy", AIRIS, "abuse_policy");
  }

  /** POST /v1/chats/:id/interventions: the agent triggers a warning by hand. Same effects as the automatic one. */
  intervene(chatId: string, number: 1 | 2, actor: string): Promise<AirisPanel> {
    return this.lock(chatId, async () => {
      const chat = this.live(chatId);
      const sent = stateOf(chat).warnings;
      if (number <= sent) throw new HttpError(409, `Warning ${number} of 2 has already been sent`);
      if (number > sent + 1) throw new HttpError(409, `Send warning ${sent + 1} of 2 first`);
      await this.warn(chat, number, actor, "agent");
      return buildPanel(this.ctx, this.mustChat(chatId));
    });
  }

  // ---------- agent actions ----------

  /** POST /v1/chats/:id/actions */
  action(chatId: string, type: "pulse_check" | "verify_identity", actor: string, auto: boolean) {
    return this.lock(chatId, async () => {
      const chat = this.live(chatId);
      const sc = scenarioOf(this.ctx, chat);
      const state = stateOf(chat);
      let result = "noop";
      if (type === "pulse_check") {
        const next = sc?.steps[chat.step + 1];
        if (sc && chat.step === 0 && next?.trigger === "airis_auto" && !isPolicyStep(next) && state.replies >= expectedReplies(sc, 0)) {
          await this.runStep(chat, sc, 1, "pulse_check");
          result = "sent";
        } else result = "already_sent";
      } else if (chat.verified || state.verifyRequested) {
        result = chat.verified ? "already_verified" : "already_requested";
      } else {
        const scripted = sc && sc.steps[chat.step].nextAgentAction === "Verify Identity" && sc.steps[chat.step + 1]?.trigger === "agent_action";
        if (scripted && state.replies < expectedReplies(sc, chat.step)) throw new HttpError(409, "Wait for the customer to reply first");
        patchState(this.ctx.db, chatId, { verifyRequested: true });
        if (scripted) await this.runStep(chat, sc, chat.step + 1, "agent_action");
        else {
          postMessage(this.ctx, chatId, "airis", DEFAULTS.verifyQuestion, DEFAULTS.verifyTag);
        }
        result = "requested";
      }
      this.audit(actor, `chat.action.${type}`, chatId, { result, auto, step: this.mustChat(chatId).step });
      return buildPanel(this.ctx, this.mustChat(chatId));
    });
  }

  // ---------- agent messages ----------

  /** POST /v1/chats/:id/messages. Airis checks the text first; a blocked message never reaches the customer. */
  send(chatId: string, body: { text: string; useRewrite?: boolean }, actor: string) {
    return this.lock(chatId, async () => {
      const chat = this.live(chatId);
      const sc = scenarioOf(this.ctx, chat);
      const state = stateOf(chat);
      const useRewrite = !!body.useRewrite && !!state.lastBlock;
      const text = useRewrite ? state.lastBlock!.rewrite : body.text;

      const { confidence: _confidence, ...check } = await checkMessage(this.ctx, chat, text);
      const complete = !sc || state.replies >= expectedReplies(sc, chat.step);
      let message: z.infer<typeof SendMessageResponse>["message"] = null;

      if (check.result === "blocked") {
        const block = { original: text, reason: check.reason ?? "unconfirmed_promise", rewrite: check.rewrite ?? DEFAULTS.rewrite };
        this.ctx.db.insert(schema.interventions).values({ id: `int-${randomUUID()}`, chatId, kind: "message_block", number: null, original: text, rewrite: block.rewrite, at: new Date().toISOString() }).run();
        const nxt = sc?.steps[chat.step + 1];
        if (sc && complete && nxt?.trigger === "agent_action" && hasBlock(nxt)) {
          this.enterStep(chatId, chat.step + 1);
          await this.settle(chatId);
        }
        patchState(this.ctx.db, chatId, { lastBlock: block });
        this.ctx.bus.publish({ type: "airis.check", chatId, check });
      } else {
        const adv = sc && complete ? nextAgentMessageStep(sc, chat.step) : null;
        const tag = adv?.tag ?? (useRewrite ? "Articulator AI · Passed by Airis" : "Passed by Airis");
        if (adv) this.enterStep(chatId, adv.idx);
        else patchState(this.ctx.db, chatId, { lastBlock: null });
        this.ctx.bus.publish({ type: "airis.check", chatId, check });
        const m = postMessage(this.ctx, chatId, "agent", text, tag, "passed");
        message = { id: m.id, sender: "agent", text: m.text, tag: m.tag, sentAt: m.sentAt, verificationCheck: null };
        if (adv && sc && expectedReplies(sc, adv.idx) === 0) await this.settle(chatId);
      }
      this.audit(actor, check.result === "blocked" ? "chat.message_blocked" : "chat.message_sent", chatId, { messageId: message?.id ?? null, check: check.result, reason: check.reason ?? null, length: text.length, useRewrite, step: this.mustChat(chatId).step });
      return SendMessageResponse.parse({ message, check });
    });
  }

  /**
   * POST /v1/chats/:id/messages/check: the same Airis check that send() runs, on a draft. Read-only: no message,
   * no step change, no block state, no chat event. It audits the result, never the text. The AI service meters the call.
   */
  checkDraft(chatId: string, text: string, actor: string) {
    return this.lock(chatId, async () => {
      const chat = this.live(chatId);
      const { confidence: _confidence, ...check } = await checkMessage(this.ctx, chat, text);
      this.audit(actor, "chat.draft_checked", chatId, { result: check.result, reason: check.reason ?? null, length: text.length });
      return CheckDraftResponse.parse({ chatId, text, check });
    });
  }

  // ---------- open case ----------

  /**
   * POST /v1/chats/:id/case: opens, reopens or attaches to the case Airis recommends, with the ticket logic Close Chat uses.
   * The action must match the Case Check. Idempotent per chat: the opened case is kept in the chat state and Close Chat reuses it.
   */
  openCase(chatId: string, action: "new" | "reopen" | "follow_up", actor: string) {
    return this.lock(chatId, async () => {
      const chat = this.live(chatId);
      const sc = scenarioOf(this.ctx, chat);
      const check = await caseCheckOf(this.ctx, chat);
      if (check.action !== action) throw new HttpError(409, `Airis recommends "${check.action}" for this chat, not "${action}"`);
      const existing = stateOf(chat).openedCase;
      const view = (c: { ticketId: string; action: typeof action; linkedTicket: string | null }, alreadyOpen: boolean) =>
        OpenCaseResponse.parse({ chatId, caseAction: c.action, ticketId: c.ticketId, ticketStatus: ticketStatusOf(this.ctx, c.ticketId) ?? "open", linkedTicket: c.linkedTicket, linkedTicketStatus: ticketStatusOf(this.ctx, c.linkedTicket), alreadyOpen });
      if (existing) return view(existing, true);
      const draft = sc ? parseTicketDraft(sc) : null;
      const { ticketId, linkedTicket } = applyCaseAction(this.ctx, { customerId: chat.customerId, agentId: chat.agentId }, check, draft, action === "follow_up" ? "unchanged" : "open", new Date().toISOString());
      const opened = { ticketId, action, linkedTicket };
      patchState(this.ctx.db, chatId, { openedCase: opened });
      this.audit(actor, "case.opened", chatId, { action, ticketId, linkedTicket });
      this.ctx.bus.publish({ type: "airis.updated", chatId });
      return view(opened, false);
    });
  }

  // ---------- playbook (Gold Cases) ----------

  /**
   * POST /v1/chats/:id/playbook/confirm: the agent confirms an item Daisy cannot verify, or picks the path at a decision point.
   * Stored per playbook version in chats.state: state.playbook["PB-022:v1"][itemId] = { branch, at }. Ids and indexes only, no customer text.
   */
  confirmPlaybookItem(chatId: string, body: { playbookId: string; itemId: string; branch?: number }, actor: string) {
    return this.lock(chatId, () => {
      const chat = this.live(chatId);
      const handover = scenarioOf(this.ctx, chat)?.handoverSummary ?? "";
      const run = playbookRun(this.ctx, chat, body.playbookId, handover);
      const item = run.items.find((i) => i.id === body.itemId);
      if (!item) throw new HttpError(404, `Item ${body.itemId} is not in this playbook`);
      if (item.checkSource === "system") throw new HttpError(409, "Daisy checks this from system records");
      let branch: number | null = null;
      if (item.kind === "decision") {
        if (!Number.isInteger(body.branch) || body.branch! < 0 || body.branch! >= item.branches.length) throw new HttpError(400, "Choose one of the paths for this decision");
        branch = body.branch!;
      }
      const key = playbookKey(run.playbookId, run.version);
      const state = stateOf(chat);
      patchState(this.ctx.db, chatId, { playbook: { ...state.playbook, [key]: { ...(state.playbook[key] ?? {}), [item.id]: { branch, at: new Date().toISOString() } } } });
      this.audit(actor, "playbook.item_confirmed", chatId, { chatId, playbookId: run.playbookId, version: run.version, itemId: item.id, branch });
      this.ctx.bus.publish({ type: "airis.updated", chatId });
      const fresh = this.mustChat(chatId);
      return { panel: buildPanel(this.ctx, fresh), run: playbookRun(this.ctx, fresh, body.playbookId, handover) };
    });
  }

  // ---------- reveal ----------

  /** POST /v1/chats/:id/reveal. 403 before verification; one field at a time; never audits the value. */
  reveal(chatId: string, field: Field, actor: string) {
    return this.lock(chatId, () => {
      const chat = this.live(chatId);
      // Every field needs a passed identity check, whatever the scenario's needsVerify says.
      if (!chat.verified) {
        this.audit(actor, "chat.reveal_denied", chatId, { field, reason: "verify_identity_required" });
        throw new HttpError(403, "verify_identity_required: verify the customer's identity before revealing this field");
      }
      const c = this.ctx.db.select().from(schema.customers).where(eq(schema.customers.id, chat.customerId)).get();
      if (!c) throw new HttpError(404, "Customer not found");
      const value = field === "name" ? c.nameFull : field === "nric" ? c.nricFull : c.phoneFull;
      const now = Date.now();
      const prev = this.revealed.get(chatId);
      const endedPrevious = prev && prev.until > now ? prev.field : null;
      this.revealed.set(chatId, { field, until: now + REVEAL_TTL_MS });
      const auditId = this.audit(actor, "chat.field_revealed", chatId, { field, ttlSeconds: 3, endedPrevious, customerId: c.id });
      return RevealResponse.parse({ field, value, ttlSeconds: 3, auditId });
    });
  }

  // ---------- close, panel ----------

  close(chatId: string, reason: Reason, actor: string) {
    return this.lock(chatId, () => closeChat(this.ctx, chatId, reason, actor, "agent"));
  }

  panel(chatId: string) {
    return buildPanel(this.ctx, this.mustChat(chatId));
  }
}

