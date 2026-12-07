import { connect } from "node:net";

/**
 * Tiny mail helpers for the demo: an SMTP sender (plain text, no TLS, for Mailpit) and a client for the
 * subset of Mailpit's REST API the demo uses. Nothing here talks to a real mail service.
 */

/** Synthetic, lower-case address for a fictional customer. The domain is demo-only and never routable. */
export const CUSTOMER_MAIL_DOMAIN = "customers.kirana.demo";
export function customerEmail(fullName: string): string {
  const parts = fullName.toLowerCase().split(/\s+/).map((p) => p.replace(/[^a-z]/g, "")).filter(Boolean);
  const first = parts[0] ?? "customer";
  const last = parts.length > 1 ? parts[parts.length - 1] : "demo";
  return `${first}.${last}@${CUSTOMER_MAIL_DOMAIN}`;
}

/** "(Case DEMO-104233)" in a subject is how a reply is matched to its survey. */
export function caseIdFromSubject(subject: string): string | null {
  return subject.match(/\(Case (DEMO-\d+)\)/i)?.[1]?.toUpperCase() ?? null;
}

// ---------- SMTP ----------

export interface SmtpConfig {
  host: string;
  port: number;
  /** Whole-send timeout in ms (default 5000). */
  timeoutMs?: number;
}

export interface MailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  messageId?: string;
  inReplyTo?: string;
}

const mimeSubject = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);

/** The wire form of a message: base64 body so any character survives and no dot-stuffing is needed. */
export function renderMessage(m: MailMessage): { raw: string; messageId: string } {
  const domain = m.from.split("@")[1] ?? "kirana.demo";
  const messageId = m.messageId ?? `<${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}@${domain}>`;
  const body = (Buffer.from(m.text, "utf8").toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");
  const headers = [
    `From: ${m.from}`,
    `To: ${m.to}`,
    `Subject: ${mimeSubject(m.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
  ];
  return { raw: `${headers.join("\r\n")}\r\n\r\n${body}\r\n`, messageId };
}

/** Sends one message over SMTP. Rejects with a readable Error when the server is down, slow or refuses. */
export function sendMail(cfg: SmtpConfig, m: MailMessage): Promise<{ messageId: string }> {
  const { raw, messageId } = renderMessage(m);
  return new Promise((resolve, reject) => {
    const socket = connect({ host: cfg.host, port: cfg.port });
    let buf = "";
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve({ messageId });
    };
    const timer = setTimeout(() => finish(new Error(`SMTP server at ${cfg.host}:${cfg.port} did not answer in time`)), cfg.timeoutMs ?? 5000);
    // Each entry: the command to send once the previous reply arrives, and the reply code expected for it.
    const script: Array<{ send: string | null; expect: number }> = [
      { send: null, expect: 220 },
      { send: "EHLO dairis.demo", expect: 250 },
      { send: `MAIL FROM:<${m.from}>`, expect: 250 },
      { send: `RCPT TO:<${m.to}>`, expect: 250 },
      { send: "DATA", expect: 354 },
      { send: `${raw}.`, expect: 250 },
      { send: "QUIT", expect: 221 },
    ];
    let i = 0;
    socket.setEncoding("utf8");
    socket.on("error", (e) => finish(new Error(`SMTP server at ${cfg.host}:${cfg.port} is not reachable (${(e as NodeJS.ErrnoException).code ?? e.message})`)));
    socket.on("close", () => finish(i >= script.length ? undefined : new Error("SMTP connection closed early")));
    socket.on("data", (chunk: string) => {
      buf += chunk;
      for (;;) {
        const m2 = buf.match(/^(?:\d{3}-[^\n]*\r?\n)*(\d{3}) [^\n]*\r?\n/);
        if (!m2) return;
        buf = buf.slice(m2[0].length);
        const code = Number(m2[1]);
        if (code !== script[i].expect) return finish(new Error(`SMTP server answered ${code}, expected ${script[i].expect}`));
        i++;
        if (i >= script.length) return finish();
        socket.write(`${script[i].send}\r\n`);
      }
    });
  });
}

// ---------- Mailpit REST (subset) ----------

export interface MailAddress {
  Name: string;
  Address: string;
}
export interface MailpitSummary {
  ID: string;
  MessageID: string;
  Read: boolean;
  From: MailAddress;
  To: MailAddress[];
  Subject: string;
  Created: string;
}
export interface MailpitMessage extends MailpitSummary {
  Text: string;
  Date?: string;
}

/** GET /api/v1/messages, GET /api/v1/message/{ID}, PUT /api/v1/messages (mark read). Same calls against real Mailpit and the test fake. */
export class MailpitClient {
  private base: string;
  constructor(
    baseUrl: string,
    private timeoutMs = 3000,
  ) {
    this.base = baseUrl.replace(/\/$/, "");
  }

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.base + path, { ...init, signal: AbortSignal.timeout(this.timeoutMs), headers: { "content-type": "application/json" } });
    if (!res.ok) throw new Error(`Mailpit answered ${res.status} for ${path}`);
    const text = await res.text();
    return (/^\s*[{[]/.test(text) ? JSON.parse(text) : {}) as T;
  }

  async list(limit = 200): Promise<MailpitSummary[]> {
    const r = await this.call<{ messages?: MailpitSummary[] }>(`/api/v1/messages?limit=${limit}`);
    return r.messages ?? [];
  }

  get(id: string): Promise<MailpitMessage> {
    return this.call<MailpitMessage>(`/api/v1/message/${encodeURIComponent(id)}`);
  }

  async markRead(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.call("/api/v1/messages", { method: "PUT", body: JSON.stringify({ IDs: ids, Read: true }) });
  }
}
