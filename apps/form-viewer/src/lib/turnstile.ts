import { CombinedGraphQLErrors } from '@apollo/client';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { botProtectionLabels } from '../locales/botProtection';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const SCRIPT_LOAD_TIMEOUT_MS = 15_000;

export interface TurnstileRenderOptions {
  sitekey: string;
  appearance?: 'always' | 'execute' | 'interaction-only';
  execution?: 'render' | 'execute';
  theme?: 'auto' | 'light' | 'dark';
  language?: string;
  'refresh-expired'?: 'auto' | 'manual' | 'never';
  callback?: (token: string) => void;
  'error-callback'?: (code?: string) => boolean | void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
  'unsupported-callback'?: () => void;
  'before-interactive-callback'?: () => void;
  'after-interactive-callback'?: () => void;
}

export interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export type BotChallengeErrorKind =
  | 'blocked'
  | 'failed'
  | 'timeout'
  | 'unsupported'
  | 'rate_limited'
  | 'required';

const MESSAGE_BY_KIND: Record<BotChallengeErrorKind, string> = {
  blocked: botProtectionLabels.blocked,
  failed: botProtectionLabels.failed,
  timeout: botProtectionLabels.timeout,
  unsupported: botProtectionLabels.unsupported,
  rate_limited: botProtectionLabels.rateLimited,
  required: botProtectionLabels.required,
};

/** A failed bot check, carrying a message the respondent can act on. */
export class BotChallengeError extends Error {
  readonly kind: BotChallengeErrorKind;

  constructor(kind: BotChallengeErrorKind) {
    super(MESSAGE_BY_KIND[kind]);
    this.name = 'BotChallengeError';
    this.kind = kind;
  }
}

export const isBotChallengeError = (error: unknown): error is BotChallengeError =>
  error instanceof BotChallengeError;

export const graphQLErrorCode = (error: unknown): string | undefined =>
  CombinedGraphQLErrors.is(error) ? (error.errors[0]?.extensions?.code as string | undefined) : undefined;

/** Maps a GraphQL failure to a bot-check error, or `null` when it is something else. */
export function botErrorFromGraphQL(error: unknown): BotChallengeError | null {
  switch (graphQLErrorCode(error)) {
    case GRAPHQL_ERROR_CODES.BOT_CHECK_REQUIRED:
      return new BotChallengeError('required');
    case GRAPHQL_ERROR_CODES.BOT_CHECK_FAILED:
      return new BotChallengeError('failed');
    case GRAPHQL_ERROR_CODES.RATE_LIMITED:
      return new BotChallengeError('rate_limited');
    default:
      return null;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's script once; only protected forms ever call this. */
export function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      clearTimeout(timer);
      scriptPromise = null;
      script.remove();
      reject(new BotChallengeError('blocked'));
    };
    const timer = setTimeout(fail, SCRIPT_LOAD_TIMEOUT_MS);
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** Test helper: forget a cached (possibly failed) script load. */
export function resetTurnstileLoader(): void {
  scriptPromise = null;
}
