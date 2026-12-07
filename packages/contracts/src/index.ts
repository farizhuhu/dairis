import { z } from "zod";

/**
 * The Airis API contract. Every request, response and event is defined here first,
 * then used by the API, the web app, the simulator and the tests.
 * Mirrors the calls shown in the canvas mock-up's API bar (docs/reference/).
 */
export const API_VERSION = "v1";

// ---------- shared ----------
export const Channel = z.enum(["whatsapp", "email", "live_chat", "voice", "facebook", "self_service"]);
export const ChatSection = z.enum(["pulse", "active", "warm", "ended"]);
export const Emotion = z.enum(["Calm", "Concerned", "Angry", "Positive"]);
export const CaseAction = z.enum(["new", "reopen", "follow_up"]);
export const CheckResult = z.enum(["passed", "blocked"]);
export const EvaluationRoute = z.enum(["distilled_only", "reference_model", "human_reviewer"]);
export const Risk = z.enum(["low", "high"]);

// ---------- requests ----------
export const DemoSignIn = z.object({ mode: z.enum(["simulator", "production"]), email: z.string().email().optional() });
export const SetAgentStatus = z.object({ status: z.enum(["available", "offline"]) });

/** Same shape as a WhatsApp Cloud API message webhook, reduced to what the demo uses. */
export const WhatsAppWebhook = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            contacts: z.array(z.object({ wa_id: z.string(), profile: z.object({ name: z.string() }) })),
            messages: z.array(z.object({ id: z.string(), from: z.string(), timestamp: z.string(), type: z.literal("text"), text: z.object({ body: z.string() }) })),
          }),
        }),
      ),
    }),
  ),
});

export const ChatAction = z.object({ type: z.enum(["pulse_check", "verify_identity"]), auto: z.boolean().optional() });
export const SendMessage = z.object({ text: z.string().min(1).max(4000), useRewrite: z.boolean().optional() });
export const RevealField = z.object({ field: z.enum(["name", "nric", "phone"]) });
export const CloseChat = z.object({ reason: z.enum(["resolved", "pending_technician", "pending_delivery", "abuse_policy"]) });
export const ReviewOutcome = z.object({ outcome: z.enum(["upheld", "overridden"]), reason: z.string().optional() });

// ---------- responses ----------
export const MessageCheck = z.object({ result: CheckResult, reason: z.string().optional(), rewrite: z.string().optional() });
export const RevealResponse = z.object({ field: RevealField.shape.field, value: z.string(), ttlSeconds: z.literal(3), auditId: z.string() });
export const CaseCheck = z.object({ action: CaseAction, linkedTicket: z.string().optional(), reasons: z.array(z.string()), confidence: z.number().min(0).max(1) });
export const AiCall = z.object({
  provider: z.enum(["mock", "openai", "anthropic"]),
  model: z.string(),
  confidence: z.number().min(0).max(1),
  tokensIn: z.number().int().nonnegative(),
  tokensOut: z.number().int().nonnegative(),
  costRm: z.number().nonnegative(),
  route: EvaluationRoute,
});

// ---------- events (SSE: GET /v1/events) ----------
export const Event = z.discriminatedUnion("type", [
  z.object({ type: z.literal("agent.status_changed"), agentId: z.string(), status: SetAgentStatus.shape.status, at: z.string() }),
  z.object({ type: z.literal("chat.assigned"), chatId: z.string(), agentId: z.string(), section: ChatSection }),
  z.object({ type: z.literal("message.received"), chatId: z.string(), from: z.enum(["customer", "agent", "airis"]), text: z.string() }),
  z.object({ type: z.literal("airis.pulse_sent"), chatId: z.string() }),
  z.object({ type: z.literal("airis.verified"), chatId: z.string(), passed: z.number(), of: z.number() }),
  z.object({ type: z.literal("airis.check"), chatId: z.string(), check: MessageCheck }),
  z.object({ type: z.literal("airis.abuse_warning"), chatId: z.string(), number: z.union([z.literal(1), z.literal(2)]) }),
  z.object({ type: z.literal("airis.updated"), chatId: z.string(), emotion: Emotion.optional(), caseCheck: CaseCheck.optional() }),
  z.object({ type: z.literal("chat.closed"), chatId: z.string(), reason: CloseChat.shape.reason, incidentId: z.string().optional() }),
  z.object({ type: z.literal("survey.sent"), surveyId: z.string(), ticketId: z.string() }),
  z.object({ type: z.literal("survey.replied"), surveyId: z.string(), score: z.number() }),
  z.object({ type: z.literal("evaluation.created"), evaluationId: z.string(), route: EvaluationRoute }),
  z.object({ type: z.literal("review.completed"), reviewId: z.string(), outcome: ReviewOutcome.shape.outcome }),
]);
export type Event = z.infer<typeof Event>;

// ---------- Phase 2 responses ----------
export const ApiError = z.object({ error: z.string() });
export const Health = z.object({ ok: z.literal(true), service: z.string(), version: z.string() });
export const Meta = z.object({ version: z.string(), dataMode: z.literal("simulated"), liveProductionEnabled: z.boolean(), aiProvider: z.string() });

/** POST /v1/auth/demo. The token authorises GET /v1/events (?token= or the airis_session cookie). */
export const Session = z.object({
  token: z.string(),
  agentId: z.string(),
  agentName: z.string(),
  mode: DemoSignIn.shape.mode,
  expiresAt: z.string(),
});

/** POST /v1/agents/{id}/status */
export const AgentStatusResponse = z.object({
  agentId: z.string(),
  status: SetAgentStatus.shape.status,
  statusSince: z.string(),
  maxSlots: z.number().int(),
  assignedChatIds: z.array(z.string()),
});

/** POST /v1/channels/whatsapp/webhook */
export const WebhookResponse = z.object({
  accepted: z.number().int().nonnegative(),
  results: z.array(z.object({ messageId: z.string(), chatId: z.string(), duplicate: z.boolean(), assignedTo: z.string().nullable() })),
});

export const ChatMessage = z.object({
  id: z.string(),
  sender: z.enum(["customer", "agent", "airis"]),
  text: z.string(),
  tag: z.string().nullable(),
  sentAt: z.string(),
});

/** One inbox row. Customer fields are masked; full values only leave through POST /v1/chats/{id}/reveal. */
export const ChatSummary = z.object({
  id: z.string(),
  customerId: z.string(),
  customerName: z.string(),
  channel: Channel,
  agentId: z.string().nullable(),
  section: ChatSection,
  emotion: Emotion.nullable(),
  queued: z.boolean(),
  unread: z.number().int().nonnegative(),
  lastMessage: z.object({ sender: ChatMessage.shape.sender, text: z.string(), sentAt: z.string() }).nullable(),
  createdAt: z.string(),
});
export const ChatList = z.object({ chats: z.array(ChatSummary) });

export const ChatDetail = ChatSummary.extend({
  verified: z.boolean(),
  customer: z.object({ id: z.string(), nameMasked: z.string(), nricMasked: z.string(), phoneMasked: z.string(), account: z.string() }),
  messages: z.array(ChatMessage),
});

/** POST /v1/chats/{id}/messages. message is null when Airis blocked the draft. */
export const SendMessageResponse = z.object({ message: ChatMessage.nullable(), check: MessageCheck });

/** GET /v1/customers/{id}/journey */
export const Journey = z.object({
  customerId: z.string(),
  headline: z.string().nullable(),
  contacts: z.array(z.object({ id: z.string(), date: z.string(), channel: z.string(), summary: z.string(), ticketId: z.string().nullable() })),
  today: z.object({ chatId: z.string(), channel: Channel, startedAt: z.string(), summary: z.string().nullable() }).nullable(),
  caseCheck: CaseCheck.extend({ verdict: z.string(), tone: z.string() }).nullable(),
});
export type Journey = z.infer<typeof Journey>;
