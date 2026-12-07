import { RealAirisModel, type RawReply } from "./real.js";

export const OPENAI_DEFAULT_BASE_URL = "https://api.openai.com/v1";
export const OPENAI_DEFAULT_MODEL = "gpt-4o-mini";
export const OPENAI_DEFAULT_REFERENCE_MODEL = "gpt-4o";

/** OpenAI Chat Completions over plain fetch, with strict JSON-schema structured output. */
export class OpenAiAirisModel extends RealAirisModel {
  readonly provider = "openai" as const;

  protected buildRequest(system: string, user: string, jsonSchema: Record<string, unknown>, summary?: string) {
    return {
      url: `${this.opts.baseUrl.replace(/\/$/, "")}/chat/completions`,
      headers: { authorization: `Bearer ${this.opts.apiKey}` },
      body: {
        model: this.model,
        max_completion_tokens: 2048,
        messages: [
          { role: "system", content: summary ? `${system}\n\nConversation summary: ${summary}` : system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_schema", json_schema: { name: "airis_task", strict: true, schema: jsonSchema } },
      },
    };
  }

  protected readReply(json: unknown): RawReply {
    const r = json as { choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } };
    const base = { tokensIn: r.usage?.prompt_tokens ?? 0, tokensOut: r.usage?.completion_tokens ?? 0, tokensCached: r.usage?.prompt_tokens_details?.cached_tokens ?? 0 };
    const c = r.choices?.[0];
    if (c?.message?.refusal) return { ...base, text: "", stopped: "refusal" };
    if (c?.finish_reason === "length") return { ...base, text: "", stopped: "max_tokens" };
    return { ...base, text: c?.message?.content ?? "" };
  }
}
