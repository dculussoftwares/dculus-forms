import { useCallback, useEffect, useRef } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { VERIFY_BOT_CHALLENGE } from '../graphql/queries';
import { getTurnstileSiteKey } from '../lib/config';
import {
  BotChallengeError,
  botErrorFromGraphQL,
  isBotChallengeError,
  loadTurnstile,
  type TurnstileApi,
} from '../lib/turnstile';
import { botProtectionLabels } from '../locales/botProtection';

const TOKEN_TIMEOUT_MS = 45_000;
// A visible challenge waits on the respondent, so it gets longer.
const INTERACTIVE_TIMEOUT_MS = 180_000;
// A pass this close to expiring is replaced before it is used.
const PASS_REFRESH_MARGIN_MS = 60_000;
// Sent when no site key is configured (local dev); a server without a
// Turnstile secret accepts it, a configured one rejects it.
const UNCONFIGURED_TOKEN = 'unconfigured';

interface Pass {
  formId: string | undefined;
  value: string;
  expiresAt: number;
}

interface PendingToken {
  resolve: (token: string) => void;
  reject: (error: BotChallengeError) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface Options {
  formId: string | undefined;
  enabled: boolean;
}

export interface BotChallenge {
  enabled: boolean;
  /** Resolves a pass for the form (`null` when the server wants none). */
  ensurePass: () => Promise<string | null>;
  /** Drops the cached pass, e.g. after the server rejected it. */
  invalidate: () => void;
}

function createContainer(): HTMLDivElement {
  const el = document.createElement('div');
  el.setAttribute('data-testid', 'bot-challenge');
  Object.assign(el.style, {
    position: 'fixed',
    left: '50%',
    bottom: '16px',
    transform: 'translateX(-50%)',
    zIndex: '2147483000',
  });
  document.body.appendChild(el);
  return el;
}

function styleInteractive(el: HTMLElement, interactive: boolean) {
  if (interactive) {
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', botProtectionLabels.challengePrompt);
    Object.assign(el.style, {
      padding: '12px',
      background: 'var(--background, #fff)',
      borderRadius: '12px',
      boxShadow: '0 8px 30px rgba(0,0,0,0.18)',
    });
  } else {
    el.removeAttribute('role');
    el.removeAttribute('aria-label');
    Object.assign(el.style, { padding: '', background: '', borderRadius: '', boxShadow: '' });
  }
}

/**
 * Cloudflare Turnstile "verify once" flow for forms with bot protection: the
 * widget runs invisibly, its token is exchanged for a short-lived pass, and
 * the pass is reused for the submit and any file uploads.
 */
export function useBotChallenge({ formId, enabled }: Options): BotChallenge {
  const client = useApolloClient();
  const passRef = useRef<Pass | null>(null);
  const inflightRef = useRef<{ formId: string; promise: Promise<string | null> } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const apiRef = useRef<TurnstileApi | null>(null);
  const pendingRef = useRef<PendingToken | null>(null);
  const disposedRef = useRef(false);

  const settle = useCallback((outcome: { token: string } | { error: BotChallengeError }) => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    clearTimeout(pending.timer);
    if ('token' in outcome) pending.resolve(outcome.token);
    else pending.reject(outcome.error);
  }, []);

  const armTimeout = useCallback(
    (ms: number) => {
      const pending = pendingRef.current;
      if (!pending) return;
      clearTimeout(pending.timer);
      pending.timer = setTimeout(() => settle({ error: new BotChallengeError('timeout') }), ms);
    },
    [settle]
  );

  const requestToken = useCallback(
    async (siteKey: string): Promise<string> => {
      const api = apiRef.current ?? (await loadTurnstile());
      if (disposedRef.current) throw new BotChallengeError('failed');
      apiRef.current = api;
      if (!containerRef.current) containerRef.current = createContainer();
      const container = containerRef.current;

      // A challenge left over from another form must not stay unsettled.
      settle({ error: new BotChallengeError('failed') });

      return new Promise<string>((resolve, reject) => {
        pendingRef.current = { resolve, reject, timer: setTimeout(() => undefined, 0) };
        armTimeout(TOKEN_TIMEOUT_MS);

        if (widgetIdRef.current !== null) {
          // A widget that already issued a token must be reset to issue another.
          api.reset(widgetIdRef.current);
          return;
        }
        widgetIdRef.current = api.render(container, {
          sitekey: siteKey,
          appearance: 'interaction-only',
          execution: 'render',
          theme: 'auto',
          language: 'auto',
          'refresh-expired': 'manual',
          callback: (token) => settle({ token }),
          'error-callback': () => {
            settle({ error: new BotChallengeError('failed') });
            return true;
          },
          'timeout-callback': () => settle({ error: new BotChallengeError('timeout') }),
          'unsupported-callback': () => settle({ error: new BotChallengeError('unsupported') }),
          'before-interactive-callback': () => {
            styleInteractive(container, true);
            armTimeout(INTERACTIVE_TIMEOUT_MS);
          },
          'after-interactive-callback': () => styleInteractive(container, false),
        });
      });
    },
    [armTimeout, settle]
  );

  const exchangeToken = useCallback(
    async (token: string): Promise<string | null> => {
      if (!formId) throw new BotChallengeError('failed');
      const { data, error } = await client.mutate({
        mutation: VERIFY_BOT_CHALLENGE,
        variables: { formId, token },
      });
      if (error) throw botErrorFromGraphQL(error) ?? new BotChallengeError('failed');
      const result = data?.verifyBotChallenge;
      // The server wants no pass (protection was switched off meanwhile).
      if (!result?.botPass) return null;
      passRef.current = { formId, value: result.botPass, expiresAt: Date.parse(result.expiresAt ?? '') };
      return result.botPass;
    },
    [client, formId]
  );

  const ensurePass = useCallback(async (): Promise<string | null> => {
    if (!enabled || !formId) return null;
    const cached = passRef.current;
    if (cached && cached.formId === formId && cached.expiresAt - Date.now() > PASS_REFRESH_MARGIN_MS) return cached.value;
    // Concurrent callers (warm-up and submit) for the same form share one challenge.
    if (!inflightRef.current || inflightRef.current.formId !== formId) {
      const promise = (async () => {
        const siteKey = getTurnstileSiteKey();
        if (!siteKey) {
          console.warn('VITE_TURNSTILE_SITE_KEY is not set; skipping the Turnstile widget.');
          return exchangeToken(UNCONFIGURED_TOKEN);
        }
        return exchangeToken(await requestToken(siteKey));
      })().finally(() => {
        if (inflightRef.current?.promise === promise) inflightRef.current = null;
      });
      inflightRef.current = { formId, promise };
    }
    return inflightRef.current.promise;
  }, [enabled, formId, exchangeToken, requestToken]);

  const invalidate = useCallback(() => {
    passRef.current = null;
  }, []);

  // Warm up while the respondent fills the form so submit is instant and any
  // visible challenge appears early. Failures resurface at submit.
  useEffect(() => {
    if (!enabled || !formId) return;
    ensurePass().catch((error) => {
      if (!isBotChallengeError(error)) console.warn('Bot check warm-up failed:', error);
    });
  }, [enabled, formId, ensurePass]);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      settle({ error: new BotChallengeError('failed') });
      if (apiRef.current && widgetIdRef.current !== null) {
        try {
          apiRef.current.remove(widgetIdRef.current);
        } catch {
          /* widget already gone */
        }
      }
      widgetIdRef.current = null;
      containerRef.current?.remove();
      containerRef.current = null;
      passRef.current = null;
    };
  }, [settle]);

  return { enabled, ensurePass, invalidate };
}
