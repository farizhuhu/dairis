import type { z } from "zod";
import type { ChatDetail, ChatSummary, ChatMessage, CloseChat, RevealField, SendMessageResponse } from "@dairis/contracts";

export type ChatSummaryT = z.infer<typeof ChatSummary>;
export type ChatDetailT = z.infer<typeof ChatDetail>;
export type ChatMessageT = z.infer<typeof ChatMessage>;
export type CloseReason = z.infer<typeof CloseChat>["reason"];
export type FieldName = z.infer<typeof RevealField>["field"];
export type SendMessageResponseT = z.infer<typeof SendMessageResponse>;
