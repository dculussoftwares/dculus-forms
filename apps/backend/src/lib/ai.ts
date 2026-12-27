import { createOpenAI } from '@ai-sdk/openai';
import { defaultSettingsMiddleware, wrapLanguageModel, type LanguageModel } from 'ai';
import type { IntentTier } from './intentClassifier.js';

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
// .chat() forces Chat Completions (/chat/completions); the default provider call
// uses the newer Responses API (/responses) which Azure does not support.
// gpt-6-luna rejects function tools on /chat/completions unless reasoning_effort
// is 'none', so it is set as a default for every call (callers can override).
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

/**
 * Route a request to the appropriate model tier based on classified intent.
 *
 * Two-tier routing:
 *   'nano' → fast deployment (AI_FAST_*)       — simple CRUD ops + questions
 *   'mini' → primary deployment (AI_PRIMARY_*) — complex analysis, remix, bulk edits
 *
 * Today both deployments (gpt-6-luna-fast and gpt-6-luna) serve the same
 * model, gpt-6-luna; the tiers differ only in step budget and tool set.
 */
export function getRoutedModel(tier: 'nano' | 'mini'): LanguageModel {
  if (tier === 'nano') return getFastModel();
  return getPrimaryModel();
}

/** Returns the model ID string for the given tier — used for telemetry logging. */
export function getRoutedModelId(tier: 'nano' | 'mini'): string {
  if (tier === 'nano') return getFastModelId();
  return env('AI_PRIMARY_MODEL') ?? 'gpt-6-luna';
}

/**
 * Convenience: resolve intent tier → model tier → model in one call.
 * Avoids importing intentToModelTier in the ai.ts module (keeps deps clean).
 */
export function getModelForIntent(intent: IntentTier): LanguageModel {
  return intent === 'complex' ? getPrimaryModel() : getFastModel();
}

export function getModelIdForIntent(intent: IntentTier): string {
  return intent === 'complex'
    ? (env('AI_PRIMARY_MODEL') ?? 'gpt-6-luna')
    : getFastModelId();
}

// GPT models on Azure AI Services use automatic prompt caching — no explicit
// cache key is needed. Always returns undefined; callers handle this
// with `...(providerOptions ? { providerOptions } : {})`.
export function buildPromptCacheOptions(
  _cacheKey: string | undefined,
): undefined {
  return undefined;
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
