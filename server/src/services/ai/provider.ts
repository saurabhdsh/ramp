/**
 * Provider abstraction (same shape as SEAL): OpenAI / Azure OpenAI or Anthropic, or none.
 * The browser never sees keys. Every call is bounded by a timeout and token cap.
 */
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { aiEnabled, azureOpenAIBase, env } from "../../config/env.js";

export type Completion = { text: string; inputTokens: number; outputTokens: number; provider: string; model: string };

let openai: OpenAI | null = null;
let anthropic: Anthropic | null = null;

export function providerLabel() {
  if (!aiEnabled()) return "deterministic";
  if (env.AI_PROVIDER === "azure") return `azure:${env.AZURE_OPENAI_DEPLOYMENT}`;
  if (env.AI_PROVIDER === "openai") return `openai:${env.OPENAI_MODEL}`;
  return `anthropic:${env.ANTHROPIC_MODEL}`;
}

function samplingLocked(model: string) {
  const name = model.toLowerCase();
  return name.startsWith("gpt-5") || name.startsWith("o1") || name.startsWith("o3") || name.startsWith("o4");
}

export async function complete(system: string, user: string, opts: { maxTokens?: number; json?: boolean } = {}): Promise<Completion> {
  if (!aiEnabled()) throw new Error("AI provider not configured");
  const maxTokens = opts.maxTokens ?? env.AI_MAX_TOKENS;
  if (env.AI_PROVIDER === "openai" || env.AI_PROVIDER === "azure") {
    const model = env.AI_PROVIDER === "azure" ? env.AZURE_OPENAI_DEPLOYMENT : env.OPENAI_MODEL;
    const baseURL = env.AI_PROVIDER === "azure" ? azureOpenAIBase() : env.OPENAI_BASE_URL || "https://api.openai.com/v1";
    const apiKey = env.AI_PROVIDER === "azure" ? env.AZURE_OPENAI_API_KEY : env.OPENAI_API_KEY;
    openai ??= new OpenAI({ apiKey, baseURL, timeout: env.AI_TIMEOUT_MS });
    const locked = samplingLocked(model);
    const messages = [
      { role: "system" as const, content: system },
      { role: "user" as const, content: user },
    ];
    let res;
    try {
      res = await openai.chat.completions.create({
        model,
        messages,
        ...(locked ? { max_completion_tokens: maxTokens } : { temperature: opts.json ? 0 : 0.1, max_completion_tokens: maxTokens }),
        ...(opts.json ? { response_format: { type: "json_object" as const } } : {}),
      });
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status !== 400) throw err;
      res = await openai.chat.completions.create({ model, messages, max_completion_tokens: maxTokens });
    }
    return {
      text: res.choices[0]?.message?.content ?? "",
      inputTokens: res.usage?.prompt_tokens ?? 0,
      outputTokens: res.usage?.completion_tokens ?? 0,
      provider: env.AI_PROVIDER,
      model,
    };
  }
  anthropic ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: env.AI_TIMEOUT_MS });
  const res = await anthropic.messages.create({
    model: env.ANTHROPIC_MODEL,
    max_tokens: maxTokens,
    temperature: 0.2,
    system,
    messages: [{ role: "user", content: user }],
  });
  return {
    text: res.content.map((b) => (b.type === "text" ? b.text : "")).join("\n"),
    inputTokens: res.usage.input_tokens,
    outputTokens: res.usage.output_tokens,
    provider: "anthropic",
    model: env.ANTHROPIC_MODEL,
  };
}

export function extractJson<T>(text: string): T | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) return null;
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  if (end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
