import { createOpenAI } from '@ai-sdk/openai';
import {
  APICallError,
  RetryError,
  defaultSettingsMiddleware,
  wrapLanguageModel,
  type LanguageModel,
  type LanguageModelMiddleware,
} from 'ai';
import { logger } from './logger.js';

// Returns the env var value only when it is a non-empty, non-"undefined" string.
// process.env coerces undefined to the literal string "undefined" (via Object.assign
// in tests), and empty string means "not configured", so both are treated as absent.
function env(key: string): string | undefined {
  const val = process.env[key];
  if (!val || val === 'undefined') return undefined;
  return val;
}

// Both models are served via the Azure AI Services OpenAI-compatible endpoint:
//   https://{resource}.openai.azure.com/openai/v1
// This endpoint accepts Bearer auth and requires no api-version query param.
// One-shot calls use Chat Completions (.chat()), which every OpenAI-compatible provider has.
// gpt-6-luna rejects function tools on /chat/completions unless reasoning_effort
// is 'none', so it is set as a default for every call (callers can override).
// The builder chat needs tools and reasoning together, so it uses the Responses API where the
// provider has one (see getChatModel).
//
// The AI SDK only recognises 'none' for the exact ids gpt-6-sol / gpt-6-luna and silently
// drops it for deployment names like gpt-6-luna-fast, so the request then fails on tools.
// withDefaultReasoningNone adds it at the HTTP layer when the request carries tools and
// no reasoning_effort.
export const withDefaultReasoningNone: typeof fetch = async (input, init) => {
  if (typeof init?.body === 'string') {
    try {
      const body = JSON.parse(init.body);
      if (body && Array.isArray(body.tools) && body.tools.length > 0 && body.reasoning_effort == null) {
        return fetch(input, { ...init, body: JSON.stringify({ ...body, reasoning_effort: 'none' }) });
      }
    } catch {
      // non-JSON body — pass through untouched
    }
  }
  return fetch(input, init);
};

/**
 * AI_REASONING_EFFORT=omit stops sending `reasoning_effort`, for self-hosted setups whose
 * provider or model rejects the parameter (many non-reasoning models do). Unset keeps 'none'.
 */
const omitsReasoningEffort = (): boolean => env('AI_REASONING_EFFORT')?.trim().toLowerCase() === 'omit';

function buildModel(baseUrl: string, apiKey: string, model: string): LanguageModel {
  if (omitsReasoningEffort()) return createOpenAI({ baseURL: baseUrl, apiKey }).chat(model);
  return wrapLanguageModel({
    model: createOpenAI({ baseURL: baseUrl, apiKey, fetch: withDefaultReasoningNone }).chat(model),
    middleware: defaultSettingsMiddleware({
      settings: { providerOptions: { openai: { reasoningEffort: 'none' } } },
    }),
  });
}

// Primary model — form editing chat (streaming + tool calls) and form
// generation / field insights (structured output).
// Configured via AI_PRIMARY_BASE_URL / AI_PRIMARY_API_KEY / AI_PRIMARY_MODEL.
export function getPrimaryModel(): LanguageModel {
  return buildModel(
    env('AI_PRIMARY_BASE_URL')!,
    env('AI_PRIMARY_API_KEY')!,
    env('AI_PRIMARY_MODEL') ?? 'gpt-6-luna',
  );
}

/** True when a model can be called: the primary deployment has an API key. */
export function isAiConfigured(): boolean {
  return env('AI_PRIMARY_API_KEY') !== undefined;
}

// Fast tier settings fall back to the primary deployment, so a self-hosted instance only has to
// configure one model. Never to the SDK's default endpoint: that would send prompts to OpenAI.
function getFastModelId(): string {
  const model = env('AI_FAST_MODEL');
  if (model) return model;
  return env('AI_FAST_API_KEY') ? 'gpt-6-luna-fast' : (env('AI_PRIMARY_MODEL') ?? 'gpt-6-luna');
}

// Fast model — lightweight fire-and-forget tasks (auto-title generation).
// Configured via AI_FAST_BASE_URL / AI_FAST_API_KEY / AI_FAST_MODEL.
export function getFastModel(): LanguageModel {
  return buildModel(
    (env('AI_FAST_BASE_URL') ?? env('AI_PRIMARY_BASE_URL'))!,
    (env('AI_FAST_API_KEY') ?? env('AI_PRIMARY_API_KEY'))!,
    getFastModelId(),
  );
}

// Returns the resolved primary model id — used for telemetry only.
export function getPrimaryModelId(): string {
  return env('AI_PRIMARY_MODEL') ?? 'gpt-6-luna';
}

// ── Builder chat ────────────────────────────────────────────────────────────
// A little reasoning is what makes multi-part requests ("a contact form with a thank-you email")
// complete reliably, and it costs few tokens at 'low'.

const CHAT_EFFORTS = ['none', 'low', 'medium', 'high'] as const;
type ChatEffort = (typeof CHAT_EFFORTS)[number];

/** Hosts known to serve the Responses API; other OpenAI-compatible servers often do not. */
const RESPONSES_HOSTS = /(^|\.)(api\.openai\.com|openai\.azure\.com|services\.ai\.azure\.com|cognitiveservices\.azure\.com)$/i;

/**
 * How much the chat model thinks. AI_REASONING_EFFORT=none|low|medium|high sets it; unset means
 * 'low' where the provider has the Responses API and none elsewhere. 'none' and 'omit' keep the
 * chat on Chat Completions; an explicit level turns the Responses API on for any provider.
 */
function chatEffort(baseUrl: string | undefined): ChatEffort {
  const configured = env('AI_REASONING_EFFORT')?.trim().toLowerCase();
  if (configured === 'omit') return 'none';
  const explicit = CHAT_EFFORTS.find((effort) => effort === configured);
  if (explicit) return explicit;
  try {
    return RESPONSES_HOSTS.test(new URL(baseUrl ?? '').hostname) ? 'low' : 'none';
  } catch {
    return 'none';
  }
}

interface Deployment {
  baseUrl: string;
  apiKey: string;
  model: string;
}

function buildChatModel({ baseUrl, apiKey, model }: Deployment): Exclude<LanguageModel, string> {
  const effort = chatEffort(baseUrl);
  if (effort === 'none') return buildModel(baseUrl, apiKey, model) as Exclude<LanguageModel, string>;
  return wrapLanguageModel({
    model: createOpenAI({ baseURL: baseUrl, apiKey }).responses(model),
    middleware: defaultSettingsMiddleware({
      // store: false — the provider keeps no copy; reasoning travels with the turn instead
      settings: { providerOptions: { openai: { reasoningEffort: effort, store: false } } },
    }),
  }) as Exclude<LanguageModel, string>;
}

/** True when the provider refused because it is overloaded or a rate limit was hit. */
export function isBusyError(error: unknown): boolean {
  if (RetryError.isInstance(error)) return isBusyError(error.lastError);
  return APICallError.isInstance(error) && (error.statusCode === 429 || error.statusCode === 503);
}

/**
 * The builder chat's model: the primary deployment, and the fast one when the primary is over its
 * rate limit. The switch happens before anything is streamed, so the user only sees a normal reply.
 */
export function getChatModel(): LanguageModel {
  const primary: Deployment = {
    baseUrl: env('AI_PRIMARY_BASE_URL')!,
    apiKey: env('AI_PRIMARY_API_KEY')!,
    model: getPrimaryModelId(),
  };
  const fast: Deployment = {
    baseUrl: env('AI_FAST_BASE_URL') ?? primary.baseUrl,
    apiKey: env('AI_FAST_API_KEY') ?? primary.apiKey,
    model: getFastModelId(),
  };
  const model = buildChatModel(primary);
  if (fast.model === primary.model && fast.baseUrl === primary.baseUrl) return model;

  const useFastWhenBusy = async <T>(call: () => PromiseLike<T>, retry: (fallback: any) => PromiseLike<T>): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      if (!isBusyError(error)) throw error;
      logger.warn({ model: primary.model, fallback: fast.model }, 'AI chat model is busy; using the fast deployment');
      return retry(buildChatModel(fast));
    }
  };
  const middleware: LanguageModelMiddleware = {
    wrapStream: ({ doStream, params }) => useFastWhenBusy(doStream, (fallback) => fallback.doStream(params)),
    wrapGenerate: ({ doGenerate, params }) => useFastWhenBusy(doGenerate, (fallback) => fallback.doGenerate(params)),
  };
  return wrapLanguageModel({ model: model as any, middleware });
}

export type AIModelTier = 'nano' | 'mini';

// Credit weight per token for each tier. Both tiers currently deploy the same
// model (gpt-6-luna, same per-token price), so both weigh 1. If the tiers
// diverge again (e.g. a cheaper fast model), re-tune with AI_CREDIT_WEIGHT_NANO /
// AI_CREDIT_WEIGHT_MINI. See docs/ai/credit-weight-calibration.md.
const DEFAULT_CREDIT_WEIGHTS: Record<AIModelTier, number> = {
  nano: 1,
  mini: 1,
};

// Reads a per-tier credit weight from env, lazily (so tests can override env
// between imports). Falls back to the default when unset or not a finite
// number > 0.
function creditWeight(tier: AIModelTier): number {
  const envKey = tier === 'nano' ? 'AI_CREDIT_WEIGHT_NANO' : 'AI_CREDIT_WEIGHT_MINI';
  const raw = env(envKey);
  const parsed = raw === undefined ? NaN : Number(raw);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return DEFAULT_CREDIT_WEIGHTS[tier];
}

/** Converts a token count for the given model tier into integer milli-credits. */
export function tokensToMilliCredits(tokens: number, tier: AIModelTier): number {
  if (!Number.isFinite(tokens) || tokens < 0) return 0;
  return Math.round(tokens * creditWeight(tier));
}
