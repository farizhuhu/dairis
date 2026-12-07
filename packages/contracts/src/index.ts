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
