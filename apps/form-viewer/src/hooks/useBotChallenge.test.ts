import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mutate, client, siteKey } = vi.hoisted(() => {
  const mutate = vi.fn();
  return { mutate, client: { mutate }, siteKey: { value: 'site-key' } };
});
vi.mock('@apollo/client/react', () => ({ useApolloClient: () => client }));
vi.mock('../lib/config', () => ({ getTurnstileSiteKey: () => siteKey.value }));

import { act, renderHook } from '@testing-library/react';
import { CombinedGraphQLErrors } from '@apollo/client';
import { useBotChallenge } from './useBotChallenge';
import { BotChallengeError, type TurnstileRenderOptions } from '../lib/turnstile';

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const passResult = (botPass: string | null, expiresAt = inMinutes(30)) => ({
  data: { verifyBotChallenge: { botPass, expiresAt: botPass ? expiresAt : null } },
});

const graphQLFailure = (code: string) => ({
  error: new CombinedGraphQLErrors({ data: null, errors: [{ message: code, extensions: { code } }] }),
});

let options: TurnstileRenderOptions | undefined;
const turnstile = {
  render: vi.fn((_container: HTMLElement, opts: TurnstileRenderOptions) => {
    options = opts;
    opts.callback?.('turnstile-token');
    return 'widget-1';
  }),
  reset: vi.fn(() => options?.callback?.('turnstile-token-2')),
  remove: vi.fn(),
};

const setup = (enabled = true) => renderHook(() => useBotChallenge({ formId: 'form-1', enabled }));

beforeEach(() => {
  mutate.mockReset();
  turnstile.render.mockClear();
  turnstile.reset.mockClear();
  turnstile.remove.mockClear();
  siteKey.value = 'site-key';
  options = undefined;
  window.turnstile = turnstile;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  delete window.turnstile;
  document.querySelectorAll('[data-testid="bot-challenge"]').forEach((el) => el.remove());
  vi.restoreAllMocks();
});

describe('useBotChallenge', () => {
  it('does nothing when protection is off', async () => {
    const { result } = setup(false);
    await expect(result.current.ensurePass()).resolves.toBeNull();
    expect(turnstile.render).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('runs the widget invisibly and exchanges its token for a pass', async () => {
    mutate.mockResolvedValue(passResult('pass-1'));
    const { result } = setup();
    let pass: string | null = null;
    await act(async () => {
      pass = await result.current.ensurePass();
    });
    expect(pass).toBe('pass-1');
    expect(turnstile.render.mock.calls[0][1]).toMatchObject({
      sitekey: 'site-key',
      appearance: 'interaction-only',
      'refresh-expired': 'manual',
    });
    expect(mutate.mock.calls[0][0].variables).toEqual({ formId: 'form-1', token: 'turnstile-token' });
  });

  it('reuses a fresh pass and gets a new one after invalidate', async () => {
    mutate.mockResolvedValueOnce(passResult('pass-1')).mockResolvedValueOnce(passResult('pass-2'));
    const { result } = setup();
    await act(async () => {
      await result.current.ensurePass();
    });
    await act(async () => {
      expect(await result.current.ensurePass()).toBe('pass-1');
    });
    expect(mutate).toHaveBeenCalledTimes(1);

    result.current.invalidate();
    await act(async () => {
      expect(await result.current.ensurePass()).toBe('pass-2');
    });
    expect(turnstile.render).toHaveBeenCalledTimes(1);
    expect(turnstile.reset).toHaveBeenCalledTimes(1);
  });

  it('replaces a pass that is about to expire', async () => {
    mutate.mockResolvedValueOnce(passResult('pass-1', inMinutes(0.5))).mockResolvedValueOnce(passResult('pass-2'));
    const { result } = setup();
    await act(async () => {
      await result.current.ensurePass();
    });
    await act(async () => {
      expect(await result.current.ensurePass()).toBe('pass-2');
    });
  });

  it('returns no pass when the server no longer wants one', async () => {
    mutate.mockResolvedValue(passResult(null));
    const { result } = setup();
    await act(async () => {
      expect(await result.current.ensurePass()).toBeNull();
    });
  });

  it('skips the widget without a site key', async () => {
    siteKey.value = '';
    mutate.mockResolvedValue(passResult('pass-1'));
    const { result } = setup();
    await act(async () => {
      expect(await result.current.ensurePass()).toBe('pass-1');
    });
    expect(turnstile.render).not.toHaveBeenCalled();
    expect(mutate.mock.calls[0][0].variables.token).toBe('unconfigured');
  });

  it('rejects when the widget reports an error', async () => {
    turnstile.render.mockImplementationOnce((_c, opts) => {
      options = opts;
      opts['error-callback']?.('300030');
      return 'widget-1';
    });
    const { result } = setup();
    await act(async () => {
      await expect(result.current.ensurePass()).rejects.toMatchObject({ kind: 'failed' });
    });
    expect(mutate).not.toHaveBeenCalled();
  });

  it('maps server rejections to a bot-check error', async () => {
    mutate.mockResolvedValue(graphQLFailure('RATE_LIMITED'));
    const { result } = setup();
    await act(async () => {
      const error = await result.current.ensurePass().catch((e) => e);
      expect(error).toBeInstanceOf(BotChallengeError);
      expect(error.kind).toBe('rate_limited');
    });
  });

  it('times out when the widget never answers', async () => {
    vi.useFakeTimers();
    try {
      turnstile.render.mockImplementationOnce((_c, opts) => {
        options = opts;
        return 'widget-1';
      });
      const { result } = setup();
      let outcome: unknown;
      await act(async () => {
        const pending = result.current.ensurePass().catch((e) => e);
        await vi.advanceTimersByTimeAsync(46_000);
        outcome = await pending;
      });
      expect(outcome).toMatchObject({ kind: 'timeout' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes the widget on unmount', async () => {
    mutate.mockResolvedValue(passResult('pass-1'));
    const { result, unmount } = setup();
    await act(async () => {
      await result.current.ensurePass();
    });
    unmount();
    expect(turnstile.remove).toHaveBeenCalledWith('widget-1');
    expect(document.querySelector('[data-testid="bot-challenge"]')).toBeNull();
  });
});
