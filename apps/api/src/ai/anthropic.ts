import { RealAirisModel, type RawReply, type RealModelOptions } from "./real.js";

export const ANTHROPIC_DEFAULT_BASE_URL = "https://api.anthropic.com";
/** Fast, cheap Claude as the main ("distilled") model; a stronger one as the reference. Ids from the Claude API model table. */
export const ANTHROPIC_DEFAULT_MODEL = "claude-haiku-5-5";
export const ANTHROPIC_DEFAULT_REFERENCE_MODEL = "claude-sonnet-5-5";

export interface AnthropicOptions extends RealModelOptions {
  /** output_config.effort (default "low": these are short judgements). Empty string leaves it out. */
  effort?: string;
  maxTokens?: number;
}

/** Claude Messages API over plain fetch. JSON comes from structured output (output_config.format with a JSON schema). */
export class AnthropicAirisModel extends RealAirisModel {
  readonly provider = "anthropic" as const;
  private effort: string;
  private maxTokens: number;

  constructor(opts: AnthropicOptions) {
    super(opts);
    this.effort = opts.effort ?? "low";
    this.maxTokens = opts.maxTokens ?? 4096;
  }

  protected buildRequest(system: string, user: string, jsonSchema: Record<string, unknown>, summary?: string) {
    return {
      url: `${this.opts.baseUrl.replace(/\/$/, "")}/v1/messages`,
      headers: { "x-api-key": this.opts.apiKey, "anthropic-version": "2023-06-01" },
      body: {
        model: this.model,
        max_tokens: this.maxTokens,
        // With a summary the stable part is two cacheable blocks; without one the request is exactly as before.
        system: summary ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }, { type: "text", text: `Conversation summary: ${summary}`, cache_control: { type: "ephemeral" } }] : system,
        messages: [{ role: "user", content: user }],
        output_config: { ...(this.effort ? { effort: this.effort } : {}), format: { type: "json_schema", schema: jsonSchema } },
      },
    };
  }

  protected readReply(json: unknown): RawReply {
    const r = json as { content?: Array<{ type: string; text?: string }>; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } };
    const u = r.usage ?? {};
    const tokensIn = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    const base = { tokensIn, tokensOut: u.output_tokens ?? 0, tokensCached: u.cache_read_input_tokens ?? 0 };
    if (r.stop_reason === "refusal") return { ...base, text: "", stopped: "refusal" };
    if (r.stop_reason === "max_tokens") return { ...base, text: "", stopped: "max_tokens" };
    // Thinking blocks can come first; only text blocks hold the JSON.
    const text = (r.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    return { ...base, text };
  }
}
