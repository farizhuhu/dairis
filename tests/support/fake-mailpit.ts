import { createServer as createHttp, type Server as HttpServer } from "node:http";
import { createServer as createTcp, type Server as TcpServer, type Socket } from "node:net";

/**
 * A stand-in for Mailpit for tests: a small SMTP receiver plus the subset of Mailpit's REST API the demo uses
 * (GET /api/v1/messages, GET /api/v1/message/{ID}, PUT /api/v1/messages, DELETE /api/v1/messages).
 * Field names follow Mailpit's documented responses (ID, MessageID, Read, From, To, Subject, Created, Text).
 * Listens on 127.0.0.1 with free ports; nothing leaves the machine.
 */
export interface FakeMail {
  ID: string;
  MessageID: string;
  Read: boolean;
  From: { Name: string; Address: string };
  To: Array<{ Name: string; Address: string }>;
  Subject: string;
  Created: string;
  Text: string;
}

export interface FakeMailpit {
  smtpPort: number;
  apiPort: number;
  apiUrl: string;
  messages: FakeMail[];
  /** Waits until a message matching the filter exists; rejects after timeoutMs. */
  waitFor(filter: (m: FakeMail) => boolean, timeoutMs?: number): Promise<FakeMail>;
  reset(): void;
  stop(): Promise<void>;
}

const addr = (s: string) => {
  const m = s.match(/^\s*(?:"?([^"<]*)"?\s*)?<([^>]+)>\s*$/);
  return m ? { Name: (m[1] ?? "").trim(), Address: m[2].trim() } : { Name: "", Address: s.trim() };
};

function decodeMime(raw: string): { headers: Record<string, string>; text: string } {
  const cut = raw.indexOf("\r\n\r\n");
  const head = cut >= 0 ? raw.slice(0, cut) : raw;
  const body = cut >= 0 ? raw.slice(cut + 4) : "";
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  const enc = (headers["content-transfer-encoding"] ?? "").toLowerCase();
  const text = enc === "base64" ? Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8") : body;
  const subj = headers.subject?.match(/^=\?UTF-8\?B\?(.+)\?=$/i);
  if (subj) headers.subject = Buffer.from(subj[1], "base64").toString("utf8");
  return { headers, text: text.replace(/\r\n$/, "") };
}

export async function startFakeMailpit(ports: { smtp?: number; api?: number } = {}): Promise<FakeMailpit> {
  const messages: FakeMail[] = [];
  let seq = 0;
  const sockets = new Set<Socket>();
  const waiters = new Set<() => void>();

  const store = (raw: string, envelopeTo: string[], envelopeFrom: string) => {
    const { headers, text } = decodeMime(raw);
    messages.push({
      ID: `fake-${++seq}`,
      MessageID: (headers["message-id"] ?? `<fake-${seq}@fake>`).replace(/^<|>$/g, ""),
      Read: false,
      From: addr(headers.from ?? envelopeFrom),
      To: (headers.to ? headers.to.split(",") : envelopeTo).map(addr),
      Subject: headers.subject ?? "",
      Created: new Date().toISOString(),
      Text: text,
    });
    for (const w of [...waiters]) w();
  };

  const smtp: TcpServer = createTcp((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined);
    socket.setEncoding("utf8");
    let buf = "";
    let data: string | null = null;
    let from = "";
    let to: string[] = [];
    socket.write("220 fake-mailpit ESMTP\r\n");
    socket.on("data", (chunk: string) => {
      buf += chunk;
      for (;;) {
        if (data !== null) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          store(buf.slice(0, end), to, from);
          buf = buf.slice(end + 5);
          data = null;
          socket.write("250 OK\r\n");
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") socket.write("250-fake-mailpit\r\n250 8BITMIME\r\n");
        else if (cmd === "MAIL") {
          from = line.match(/<([^>]*)>/)?.[1] ?? "";
          to = [];
          socket.write("250 OK\r\n");
        } else if (cmd === "RCPT") {
          to.push(line.match(/<([^>]*)>/)?.[1] ?? "");
          socket.write("250 OK\r\n");
        } else if (cmd === "DATA") {
          data = "";
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (cmd === "QUIT") {
          socket.write("221 Bye\r\n");
          socket.end();
          return;
        } else socket.write("250 OK\r\n");
      }
    });
  });

  const summary = ({ Text, ...m }: FakeMail) => ({ ...m, Snippet: Text.slice(0, 120), Size: Text.length });
  const http: HttpServer = createHttp((req, res) => {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://x");
      if (req.method === "GET" && url.pathname === "/api/v1/messages") {
        const limit = Number(url.searchParams.get("limit") ?? 50);
        const newest = [...messages].reverse().slice(0, limit);
        const unread = messages.filter((m) => !m.Read).length;
        return send(200, { total: messages.length, unread, count: newest.length, messages_count: messages.length, messages_unread: unread, start: 0, tags: [], messages: newest.map(summary) });
      }
      const one = url.pathname.match(/^\/api\/v1\/message\/([^/]+)$/);
      if (req.method === "GET" && one) {
        const m = messages.find((x) => x.ID === decodeURIComponent(one[1]));
        if (!m) return send(404, "Not found");
        m.Read = true; // like Mailpit, opening a message marks it read
        return send(200, { ...summary(m), Text: m.Text, HTML: "", Date: m.Created });
      }
      if (req.method === "PUT" && url.pathname === "/api/v1/messages") {
        const { IDs = [], Read = true } = JSON.parse(body || "{}") as { IDs?: string[]; Read?: boolean };
        for (const m of messages) if (IDs.includes(m.ID)) m.Read = Read;
        return send(200, "ok");
      }
      if (req.method === "DELETE" && url.pathname === "/api/v1/messages") {
        const { IDs } = JSON.parse(body || "{}") as { IDs?: string[] };
        for (let i = messages.length - 1; i >= 0; i--) if (!IDs || IDs.includes(messages[i].ID)) messages.splice(i, 1);
        return send(200, "ok");
      }
      send(404, "Not found");
    });
  });

  const listen = (s: TcpServer | HttpServer, port = 0) => new Promise<number>((resolve) => s.listen(port, "127.0.0.1", () => resolve((s.address() as { port: number }).port)));
  const [smtpPort, apiPort] = await Promise.all([listen(smtp, ports.smtp), listen(http, ports.api)]);

  return {
    smtpPort,
    apiPort,
    apiUrl: `http://127.0.0.1:${apiPort}`,
    messages,
    waitFor(filter, timeoutMs = 10000) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const m = messages.find(filter);
          if (m) {
            waiters.delete(check);
            clearTimeout(t);
            resolve(m);
          }
        };
        const t = setTimeout(() => {
          waiters.delete(check);
          reject(new Error("fake Mailpit: timed out waiting for a message"));
        }, timeoutMs);
        waiters.add(check);
        check();
      });
    },
    reset() {
      messages.length = 0;
    },
    async stop() {
      for (const s of sockets) s.destroy();
      http.closeAllConnections();
      await Promise.all([new Promise((r) => smtp.close(r)), new Promise((r) => http.close(r))]);
    },
  };
}
