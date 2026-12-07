import type { z } from "zod";
import {
  AgentStatusResponse, AgentView, AirisPanel, ChatActionResponse, ChatDetail, ChatList, CloseChatResponse, DisplaySettings, Health, Journey, Meta,
  RevealResponse, SendMessageResponse, Session, WebhookResponse,
  type ChatAction, type CloseChat, type RevealField, type SendMessage, type SetAgentStatus, type DemoSignIn, type Intervention, type WhatsAppWebhook,
} from "@dairis/contracts";
import { getSession } from "./session";
import { recordCall, redact, shortBody } from "./lastCall";

/** Every call returns a result; nothing throws. 404 and 501 read as "not available yet" for routes still being built. */
export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; unavailable: boolean };

type Opts<S extends z.ZodTypeAny> = { method?: string; body?: unknown; schema: S };

async function call<S extends z.ZodTypeAny>(path: string, { method = "GET", body, schema }: Opts<S>): Promise<ApiResult<z.infer<S>>> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const token = getSession()?.token;
  if (token) headers.authorization = `Bearer ${token}`;
  const shown = body === undefined ? path : `${path} ${shortBody(redact(body), 80)}`;
  let status = 0;
  let json: unknown;
  try {
    const res = await fetch(path, { method, headers, credentials: "same-origin", body: body === undefined ? undefined : JSON.stringify(body) });
    status = res.status;
    json = await res.json().catch(() => undefined);
  } catch {
    recordCall({ method, path: shown, body: "Airis API is not reachable" });
    return { ok: false, status: 0, error: "The Airis API is not reachable.", unavailable: false };
  }
  recordCall({ method, path: shown, status, body: shortBody(redact(json)) });
  if (status >= 200 && status < 300) {
    const parsed = schema.safeParse(json);
    if (parsed.success) return { ok: true, status, data: parsed.data };
    return { ok: false, status, error: "The API answered in an unexpected shape.", unavailable: false };
  }
  const error = json && typeof json === "object" && "error" in json && typeof (json as { error: unknown }).error === "string" ? (json as { error: string }).error : `Request failed (${status}).`;
  return { ok: false, status, error, unavailable: status === 404 || status === 501 };
}

const enc = encodeURIComponent;
const post = <S extends z.ZodTypeAny>(path: string, body: unknown, schema: S) => call(path, { method: "POST", body, schema });

// ---------- Phase 2 routes ----------
export const getHealth = () => call("/health", { schema: Health });
export const getMeta = () => call("/v1/meta", { schema: Meta });
export const signInDemo = (body: z.infer<typeof DemoSignIn>) => post("/v1/auth/demo", body, Session);
export const getAgent = (agentId: string) => call(`/v1/agents/${enc(agentId)}`, { schema: AgentView });
export const setAgentStatus = (agentId: string, status: z.infer<typeof SetAgentStatus>["status"]) => post(`/v1/agents/${enc(agentId)}/status`, { status }, AgentStatusResponse);
export const postWhatsAppWebhook = (body: z.infer<typeof WhatsAppWebhook>) => post("/v1/channels/whatsapp/webhook", body, WebhookResponse);
export const listChats = (agent?: string) => call(`/v1/chats${agent ? `?agent=${enc(agent)}` : ""}`, { schema: ChatList });
export const getChat = (id: string) => call(`/v1/chats/${enc(id)}`, { schema: ChatDetail });
export const sendMessage = (id: string, body: z.infer<typeof SendMessage>) => post(`/v1/chats/${enc(id)}/messages`, body, SendMessageResponse);
export const getJourney = (customerId: string) => call(`/v1/customers/${enc(customerId)}/journey`, { schema: Journey });

// ---------- Phase 4 routes (may answer 404 or 501 until built) ----------
export const getAirisPanel = (id: string) => call(`/v1/chats/${enc(id)}/airis`, { schema: AirisPanel });
export const chatAction = (id: string, type: z.infer<typeof ChatAction>["type"]) => post(`/v1/chats/${enc(id)}/actions`, { type }, ChatActionResponse);
export const revealField = (id: string, field: z.infer<typeof RevealField>["field"]) => post(`/v1/chats/${enc(id)}/reveal`, { field }, RevealResponse);
export const postIntervention = (id: string, body: z.infer<typeof Intervention>) => post(`/v1/chats/${enc(id)}/interventions`, body, ChatActionResponse);
export const closeChat = (id: string, reason: z.infer<typeof CloseChat>["reason"]) => post(`/v1/chats/${enc(id)}/close`, { reason }, CloseChatResponse);
export const getSettings = () => call("/v1/settings", { schema: DisplaySettings });
export const putSettings = (s: DisplaySettings) => call("/v1/settings", { method: "PUT", body: s, schema: DisplaySettings });
