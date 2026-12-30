/**
 * @fileoverview Shared AI types for the dculus-forms monorepo.
 *
 * These types are used by backend routes/services and can be consumed by
 * frontend apps (e.g., for displaying AI usage stats or intent badges).
 * Import via: import type { ... } from '@dculus/types/ai.js'
 */

// ─── Telemetry ────────────────────────────────────────────────────────────────

/** Per-turn telemetry payload logged to structured logs and used for A/B. */
export interface TurnTelemetry {
  conversationId: string;
  formId: string;
  formFieldCount: number;
  /** Full model identifier as reported by the AI SDK (e.g. "gpt-5.4-mini"). */
  model: string;
  /** Tool groups preloaded from the message's keywords (the model may load more). */
  toolGroups: string[];
  /** Model calls the turn took. */
  steps: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  /** Fraction of input tokens that were served from cache (0–1). */
  cacheHitRatio: number;
  totalTokens: number;
}

/** Extracted and normalised usage stats from a LanguageModelUsage object. */
export interface UsageStats {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheHitRatio: number;
  totalTokens: number;
}

// ─── Quick Actions ────────────────────────────────────────────────────────────

/** A context-aware quick action suggestion shown in the chat UI. */
export interface QuickAction {
  id: string;
  label: string;
  prompt: string;
  /** Visual category for grouping/colouring in the UI. */
  category: 'add' | 'edit' | 'remove' | 'structure' | 'style';
  /** Icon name (Lucide). */
  icon: string;
}
