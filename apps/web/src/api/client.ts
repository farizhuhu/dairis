import type { z } from "zod";
import {
  AgentStatusResponse, AgentView, AirisPanel, ChatActionResponse, ChatDetail, ChatList, CloseChatResponse, DisplaySettings, CheckDraftResponse, OpenCaseResponse, DisplaySettingsUpdate, CaseAction, Health, Journey, Meta,
  RevealResponse, SendMessageResponse, Session, WebhookResponse,
  ApproveRecommendationResponse, CoverageMetrics, EvaluationDetail, EvaluationList, ImprovementsMetrics, MailboxReadResponse, ReviewQueue, ReviewResponse,
  RoutingMetrics, SendSurveyResponse, SpendMetrics, StartEvaluationResponse, SurveyDetailResponse, SurveyInsightsView,
  type EvaluationListQuery, type ReviewSubmission, type SendSurvey, type StartEvaluation,
  type ChatAction, type CloseChat,  type RevealField, type SendMessage, type SetAgentStatus, type DemoSignIn, type Intervention, type WhatsAppWebhook,
} from "@dairis/contracts";
import { getSession } from "./session";
import { recordCall, redact, shortBody } from "./lastCall";

/** Every call returns a result; nothing throws. 404, 501 and 503 read as "not available yet" for routes still being built. */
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
  return { ok: false, status, error, unavailable: status === 404 || status === 501 || status === 503 };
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
export const putSettings = (s: z.infer<typeof DisplaySettingsUpdate>) => call("/v1/settings", { method: "PUT", body: s, schema: DisplaySettings });

// ---------- Workbench Option 1 routes ----------
export const checkDraft = (id: string, text: string) => post(`/v1/chats/${enc(id)}/messages/check`, { text }, CheckDraftResponse);
export const openCase = (id: string, action: z.infer<typeof CaseAction>) => post(`/v1/chats/${enc(id)}/case`, { action }, OpenCaseResponse);

// ---------- Phase 5 routes: Caira surveys, evaluations ----------
const query = (q: Record<string, string | number | undefined>) => {
  const p = Object.entries(q).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${k}=${enc(String(v))}`);
  return p.length ? `?${p.join("&")}` : "";
};
export const sendSurvey = (body: SendSurvey) => post("/v1/surveys", body, SendSurveyResponse);
export const listSurveys = (status?: "held" | "sent" | "replied") => call(`/v1/surveys${query({ status })}`, { schema: SurveyInsightsView });
export const getSurvey = (id: string) => call(`/v1/surveys/${enc(id)}`, { schema: SurveyDetailResponse });
export const readMailbox = (unreadOnly = true) => post("/v1/surveys/mailbox/read", { unreadOnly }, MailboxReadResponse);
export const startEvaluation = (body: StartEvaluation) => post("/v1/evaluations", body, StartEvaluationResponse);
export const listEvaluations = (q: EvaluationListQuery = {}) => call(`/v1/evaluations${query(q)}`, { schema: EvaluationList });
export const getEvaluation = (id: string) => call(`/v1/evaluations/${enc(id)}`, { schema: EvaluationDetail });
export const approveRecommendation = (id: string, note?: string) => post(`/v1/evaluations/${enc(id)}/recommendation/approve`, note ? { note } : {}, ApproveRecommendationResponse);

// ---------- Phase 6 routes: reviews and metrics ----------
export const listReviews = (status: "pending" | "completed" | "all" = "pending") => call(`/v1/reviews${query({ status })}`, { schema: ReviewQueue });
export const submitReview = (evaluationId: string, body: ReviewSubmission) => post(`/v1/reviews/${enc(evaluationId)}`, body, ReviewResponse);
export const getCoverage = () => call("/v1/metrics/coverage", { schema: CoverageMetrics });
/** The API recalculates every figure for the given QA cost per person. React never computes them. */
export const getSpend = (qaCostPerPersonRm?: number) => call(`/v1/metrics/spend${query({ qaCostPerPersonRm })}`, { schema: SpendMetrics });
export const getRouting = () => call("/v1/metrics/routing", { schema: RoutingMetrics });
export const getImprovements = () => call("/v1/metrics/improvements", { schema: ImprovementsMetrics });
