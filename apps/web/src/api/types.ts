import type { z } from "zod";
import type { AccountMatch, AccountSearchResponse, Inquiry, SearchType, ChatDetail, ChatSummary, ChatMessage, CloseChat, RevealField, SendMessageResponse, NextStepFlag, NextStepDetails, AuditTrailRow } from "@dairis/contracts";

export type ChatSummaryT = z.infer<typeof ChatSummary>;
export type ChatDetailT = z.infer<typeof ChatDetail>;
export type ChatMessageT = z.infer<typeof ChatMessage>;
export type CloseReason = z.infer<typeof CloseChat>["reason"];
export type FieldName = z.infer<typeof RevealField>["field"];
export type SendMessageResponseT = z.infer<typeof SendMessageResponse>;
export type InquiryT = z.infer<typeof Inquiry>;
export type AccountMatchT = z.infer<typeof AccountMatch>;
export type AccountSearchResponseT = z.infer<typeof AccountSearchResponse>;
export type SearchTypeT = z.infer<typeof SearchType>;
export type NextStepFlagT = z.infer<typeof NextStepFlag>;
export type NextStepDetailsT = z.infer<typeof NextStepDetails>;
export type AuditTrailRowT = z.infer<typeof AuditTrailRow>;
