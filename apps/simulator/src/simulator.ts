import { loadScenarios, type ChatScenario } from "@dairis/scenarios";

/**
 * The chat simulator plays the customers and decides nothing: the API runs all Airis logic.
 * It signs in, listens to the API's event stream, and posts scripted customer messages to the
 * WhatsApp webhook. Message ids are fixed per scripted line, so a repeat is ignored by the API.
 */
export interface SimTimings {
  /** Gap between the four customers' first messages. */
  arrivalMs: number;
  /** Pause before a customer answers an Airis or agent message (random between min and max). */
  replyMinMs: number;
  replyMaxMs: number;
  /** Pause between lines of one scripted reply (the three identity-check tokens). */
  gapMs: number;
  /** Wait before reconnecting to the event stream. */
  reconnectMs: number;
}

export const DEFAULT_TIMINGS: SimTimings = { arrivalMs: 6000, replyMinMs: 1500, replyMaxMs: 3500, gapMs: 400, reconnectMs: 1000 };

export function timingsFromEnv(env: Record<string, string | undefined> = process.env): SimTimings {
  const num = (v: string | undefined, d: number) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    ...DEFAULT_TIMINGS,
    arrivalMs: num(env.SIM_ARRIVAL_SECONDS, DEFAULT_TIMINGS.arrivalMs / 1000) * 1000,
    replyMinMs: num(env.SIM_REPLY_MIN_MS, DEFAULT_TIMINGS.replyMinMs),
    replyMaxMs: num(env.SIM_REPLY_MAX_MS, DEFAULT_TIMINGS.replyMaxMs),
  };
}

export interface SimulatorOptions {
  apiUrl: string;
  timings?: Partial<SimTimings>;
  log?: (line: string) => void;
}

const digits = (s: string) => s.replace(/\D/g, "");
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** WhatsApp Cloud API message webhook shape (see WhatsAppWebhook in packages/contracts). */
export function whatsappPayload(sc: ChatScenario, id: string, text: string) {
  const from = digits(sc.customer.phoneFull);
  return { entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: sc.customer.fullName } }], messages: [{ id, from, timestamp: String(Math.floor(Date.now() / 1000)), type: "text" as const, text: { body: text } }] } }] }] };
}

export function createSimulator(opts: SimulatorOptions) {
  const t: SimTimings = { ...DEFAULT_TIMINGS, ...opts.timings };
  const scenarios = loadScenarios().chats;
  const log = opts.log ?? (() => undefined);
  const api = opts.apiUrl.replace(/\/$/, "");

  const sent = new Set<string>(); // message ids already posted
  const arrived = new Set<string>(); // scenarios whose first message went out
  const replyTimers = new Map<string, NodeJS.Timeout>();
  let available = false;
  let arrivals: Promise<void> | null = null;
  let stopped = false;
  let connected = false;
  let abort: AbortController | null = null;
  let firstConnect: (() => void) | null = null;

  async function postLine(sc: ChatScenario, step: number, i: number, text: string) {
    const id = `sim-${sc.chatId}-${step}-${i}`;
    if (sent.has(id)) return;
    const res = await fetch(`${api}/v1/channels/whatsapp/webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(whatsappPayload(sc, id, text)) });
    if (res.ok) {
      sent.add(id);
      log(`${sc.customer.fullName} · step ${step} · line ${i + 1} posted`);
    } else log(`${sc.customer.fullName} · webhook answered ${res.status}`);
  }

  async function runArrivals() {
    for (const sc of scenarios) {
      if (stopped || !available) return;
      if (arrived.has(sc.chatId)) continue;
      arrived.add(sc.chatId);
      const lines = sc.steps[0]?.customerReplies ?? [];
      for (let i = 0; i < lines.length; i++) await postLine(sc, 0, i, lines[i].text);
      if (lines.some((_, i) => !sent.has(`sim-${sc.chatId}-0-${i}`))) arrived.delete(sc.chatId); // the API refused it: try again next time
      if (scenarios.some((x) => !arrived.has(x.chatId))) await sleep(t.arrivalMs);
    }
  }

  function startArrivals() {
    if (arrivals) return;
    arrivals = runArrivals().catch((e) => log(`arrivals stopped: ${(e as Error).message}`)).finally(() => (arrivals = null));
  }

  /** Answer the chat's current step with the scripted lines not yet sent. The API says which step that is. */
  async function replyTo(chatId: string) {
    const sc = scenarios.find((s) => s.chatId === chatId);
    if (!sc) return;
    const res = await fetch(`${api}/v1/chats/${chatId}/airis`);
    if (!res.ok) return;
    const { step } = (await res.json()) as { step: number };
    const lines = sc.steps[step]?.customerReplies ?? [];
    for (let i = 0; i < lines.length; i++) {
      if (stopped) return;
      if (sent.has(`sim-${chatId}-${step}-${i}`)) continue;
      await postLine(sc, step, i, lines[i].text);
      if (i < lines.length - 1) await sleep(t.gapMs);
    }
  }

  function scheduleReply(chatId: string) {
    if (stopped || replyTimers.has(chatId)) return;
    const wait = t.replyMinMs + Math.random() * Math.max(0, t.replyMaxMs - t.replyMinMs);
    const timer = setTimeout(() => {
      replyTimers.delete(chatId);
      replyTo(chatId).catch((e) => log(`reply failed: ${(e as Error).message}`));
    }, wait);
    replyTimers.set(chatId, timer);
  }

  /** A fresh database (pnpm db:reset) has no chats: forget what was sent so the run can start over. */
  async function reconcile() {
    try {
      const res = await fetch(`${api}/v1/chats`);
      const { chats } = (await res.json()) as { chats: unknown[] };
      if (chats.length === 0) {
        sent.clear();
        arrived.clear();
      }
    } catch {
      // the API is not reachable; the next event will retry
    }
  }

  async function onEvent(type: string, data: string) {
    if (type === "hello") {
      connected = true;
      firstConnect?.();
      firstConnect = null;
      return;
    }
    let e: { type?: string; status?: string; chatId?: string; from?: string };
    try {
      e = JSON.parse(data);
    } catch {
      return;
    }
    if (type === "agent.status_changed") {
      available = e.status === "available";
      if (available) {
        await reconcile();
        startArrivals();
      }
    } else if (type === "message.received" && e.chatId && (e.from === "airis" || e.from === "agent")) scheduleReply(e.chatId);
  }

  async function connectOnce() {
    const signIn = await fetch(`${api}/v1/auth/demo`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "simulator" }) });
    if (!signIn.ok) throw new Error(`sign-in answered ${signIn.status}`);
    const { token } = (await signIn.json()) as { token: string };
    abort = new AbortController();
    const res = await fetch(`${api}/v1/events?token=${encodeURIComponent(token)}`, { signal: abort.signal });
    if (!res.ok || !res.body) throw new Error(`event stream answered ${res.status}`);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buf += dec.decode(value, { stream: true });
      let cut: number;
      while ((cut = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        const type = block.match(/^event: (.+)$/m)?.[1];
        const data = block.match(/^data: (.+)$/m)?.[1];
        if (type && data) await onEvent(type, data);
      }
    }
  }

  async function loop() {
    while (!stopped) {
      try {
        await connectOnce();
      } catch (e) {
        if (!stopped) log(`event stream: ${(e as Error).message}; retrying`);
      }
      connected = false;
      if (!stopped) await sleep(t.reconnectMs);
    }
  }

  return {
    /** Connects and resolves once the event stream is open. Keeps reconnecting if the API restarts. */
    start(): Promise<void> {
      stopped = false;
      const ready = new Promise<void>((r) => (firstConnect = r));
      void loop();
      return ready;
    },
    stop() {
      stopped = true;
      abort?.abort();
      for (const timer of replyTimers.values()) clearTimeout(timer);
      replyTimers.clear();
    },
    status: () => ({ connected, available, arrived: [...arrived], sent: [...sent] }),
  };
}
