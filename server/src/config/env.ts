import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  APP_URL: z.string().default("http://localhost:5173"),
  API_PORT: z.coerce.number().default(4100),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  DATABASE_URL: z.string(),
  /** pg pool size for Prisma adapter — rematch needs headroom beyond the default 10. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(5).max(50).default(25),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default("30m"),
  JWT_REFRESH_TTL: z.string().default("7d"),
  COOKIE_SECURE: z
    .string()
    .default("false")
    .transform((v) => v === "true"),

  // ── AI provider ─────────────────────────────────────────────
  // none      → rule-based answers from the matching engine
  // openai    → OpenAI on this Mac (OPENAI_API_KEY, api.openai.com)
  // azure     → Azure OpenAI on the VM, same as SciNova: key + endpoint + deployment name
  // anthropic → Anthropic API direct
  AI_PROVIDER: z.enum(["none", "openai", "azure", "anthropic"]).default("none"),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_BASE_URL: z.string().optional().default(""),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  AZURE_OPENAI_API_KEY: z.string().optional().default(""),
  AZURE_OPENAI_ENDPOINT: z.string().optional().default(""),
  AZURE_OPENAI_DEPLOYMENT: z.string().default("gpt-5-mini"),
  AZURE_OPENAI_API_VERSION: z.string().default("2024-10-21"),
  ANTHROPIC_API_KEY: z.string().optional().default(""),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-4-5"),
  AI_MAX_TOKENS: z.coerce.number().default(2000),
  AI_TIMEOUT_MS: z.coerce.number().default(30000),

  // Matching
  MATCH_TOP_N: z.coerce.number().int().nonnegative().default(50),
  MATCH_ENGINE: z.enum(["indexed", "verify", "legacy"]).default("indexed"),
  // 0 keeps scoring in-process. Limit worker copies on small API hosts.
  MATCH_WORKERS: z.coerce.number().int().min(0).max(8).default(2),
  UPLOAD_MAX_MB: z.coerce.number().default(200),

  SEED_SUPERADMIN_EMAIL: z.string().default("admin@ramp.local"),
  SEED_SUPERADMIN_PASSWORD: z.string().default("Ramp@12345"),
  SEED_SAMPLE_DATA: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
});

export const env = schema.parse(process.env);

export function aiEnabled() {
  if (env.AI_PROVIDER === "openai") return Boolean(env.OPENAI_API_KEY);
  if (env.AI_PROVIDER === "azure") return Boolean(env.AZURE_OPENAI_API_KEY && env.AZURE_OPENAI_ENDPOINT);
  if (env.AI_PROVIDER === "anthropic") return Boolean(env.ANTHROPIC_API_KEY);
  return false;
}

/** SciNova calls Azure through the OpenAI-compatible /openai/v1 route, with the deployment name as the model. */
export function azureOpenAIBase(): string {
  const endpoint = env.AZURE_OPENAI_ENDPOINT.replace(/\/$/, "");
  if (endpoint.endsWith("/openai/v1")) return endpoint;
  if (endpoint.endsWith("/openai")) return `${endpoint}/v1`;
  return `${endpoint}/openai/v1`;
}
