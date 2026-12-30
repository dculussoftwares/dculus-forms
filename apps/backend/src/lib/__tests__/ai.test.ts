import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock provider SDK — model construction must not require real credentials.
const doGenerate = vi.fn(async (params: unknown) => params);
const doStream = vi.fn(async (params: unknown) => params);
const openaiChat = vi.fn((modelId: string) => ({
  specificationVersion: 'v4',
  provider: 'openai.chat',
  modelId,
  supportedUrls: {},
  doGenerate,
  doStream,
}));
const openaiResponses = vi.fn((modelId: string) => ({ ...openaiChat(modelId), provider: 'openai.responses' }));
const openaiCallable = Object.assign(vi.fn(), { chat: openaiChat, responses: openaiResponses });
const createOpenAI = vi.fn(() => openaiCallable);

vi.mock('@ai-sdk/openai', () => ({ createOpenAI }));

const PRIMARY_BASE_URL = 'https://my-resource.openai.azure.com/openai/v1';
const PRIMARY_API_KEY = 'primary-key';
const FAST_BASE_URL = 'https://my-resource.openai.azure.com/openai/v1';
const FAST_API_KEY = 'fast-key';

function setEnv(overrides: Record<string, string | undefined> = {}) {
  const defaults: Record<string, string> = {
    AI_PRIMARY_BASE_URL: PRIMARY_BASE_URL,
    AI_PRIMARY_API_KEY: PRIMARY_API_KEY,
    AI_PRIMARY_MODEL: 'gpt-6-luna',
    AI_FAST_BASE_URL: FAST_BASE_URL,
    AI_FAST_API_KEY: FAST_API_KEY,
    AI_FAST_MODEL: 'gpt-6-luna-fast',
  };
  Object.assign(process.env, defaults, overrides);
}

function clearEnv() {
  for (const k of [
    'AI_PRIMARY_BASE_URL', 'AI_PRIMARY_API_KEY', 'AI_PRIMARY_MODEL',
    'AI_FAST_BASE_URL', 'AI_FAST_API_KEY', 'AI_FAST_MODEL',
  ]) delete process.env[k];
}

describe('getPrimaryModel', () => {
  beforeEach(() => { vi.resetModules(); clearEnv(); });

  it('uses createOpenAI with the primary base URL and key', async () => {
    setEnv();
    const { getPrimaryModel } = await import('../ai.js');
    const model = getPrimaryModel();
    expect(model).toMatchObject({ provider: 'openai.chat', modelId: 'gpt-6-luna' });
    expect(createOpenAI).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: PRIMARY_BASE_URL, apiKey: PRIMARY_API_KEY }),
    );
  });

  it('falls back to gpt-6-luna when AI_PRIMARY_MODEL is unset', async () => {
    setEnv({ AI_PRIMARY_MODEL: undefined });
    const { getPrimaryModel } = await import('../ai.js');
    const model = getPrimaryModel();
    expect(model).toMatchObject({ modelId: 'gpt-6-luna' });
  });
});

// gpt-6-luna rejects function tools on /chat/completions unless reasoning_effort is 'none'.
describe('reasoningEffort default', () => {
  beforeEach(() => { vi.resetModules(); clearEnv(); doGenerate.mockClear(); doStream.mockClear(); });

  it.each(['getPrimaryModel', 'getFastModel'] as const)(
    '%s sends reasoningEffort none on generate and stream calls',
    async (getter) => {
      setEnv();
      const ai = await import('../ai.js');
      const model = ai[getter]() as unknown as {
        doGenerate: (p: object) => Promise<unknown>;
        doStream: (p: object) => Promise<unknown>;
      };
      await model.doGenerate({ prompt: [] });
      await model.doStream({ prompt: [] });
      const expected = expect.objectContaining({
        providerOptions: { openai: { reasoningEffort: 'none' } },
      });
      expect(doGenerate).toHaveBeenCalledWith(expected);
      expect(doStream).toHaveBeenCalledWith(expected);
    },
  );

  it('lets a call-level reasoningEffort override the default', async () => {
    setEnv();
    const { getPrimaryModel } = await import('../ai.js');
    const model = getPrimaryModel() as unknown as { doGenerate: (p: object) => Promise<unknown> };
    await model.doGenerate({ prompt: [], providerOptions: { openai: { reasoningEffort: 'low' } } });
    expect(doGenerate).toHaveBeenCalledWith(
      expect.objectContaining({ providerOptions: { openai: { reasoningEffort: 'low' } } }),
    );
  });
});

describe('withDefaultReasoningNone', () => {
  const fetchMock = vi.fn(async () => new Response('{}'));
  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  async function sentBody(body: unknown) {
    const { withDefaultReasoningNone } = await import('../ai.js');
    await withDefaultReasoningNone('https://x', { method: 'POST', body: JSON.stringify(body) });
    return JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
  }

  it('adds reasoning_effort none when tools are present and no effort is set', async () => {
    expect(await sentBody({ model: 'm', tools: [{ type: 'function' }] })).toMatchObject({
      reasoning_effort: 'none',
    });
  });

  it('keeps an explicit reasoning_effort', async () => {
    expect(
      await sentBody({ model: 'm', tools: [{ type: 'function' }], reasoning_effort: 'low' }),
    ).toMatchObject({ reasoning_effort: 'low' });
  });

  it('does not add reasoning_effort to requests without tools', async () => {
    expect(await sentBody({ model: 'm' })).not.toHaveProperty('reasoning_effort');
  });
});

describe('getFastModel', () => {
  beforeEach(() => { vi.resetModules(); clearEnv(); });

  it('uses createOpenAI with the fast base URL and key', async () => {
    setEnv();
    const { getFastModel } = await import('../ai.js');
    const model = getFastModel();
    expect(model).toMatchObject({ provider: 'openai.chat', modelId: 'gpt-6-luna-fast' });
    expect(createOpenAI).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: FAST_BASE_URL, apiKey: FAST_API_KEY }),
    );
  });

  it('falls back to gpt-6-luna-fast when AI_FAST_MODEL is unset', async () => {
    setEnv({ AI_FAST_MODEL: undefined });
    const { getFastModel } = await import('../ai.js');
    const model = getFastModel();
    expect(model).toMatchObject({ modelId: 'gpt-6-luna-fast' });
  });
});

describe('getPrimaryModelId', () => {
  beforeEach(() => { vi.resetModules(); clearEnv(); });

  it('returns AI_PRIMARY_MODEL env var', async () => {
    setEnv({ AI_PRIMARY_MODEL: 'gpt-6-luna' });
    const { getPrimaryModelId } = await import('../ai.js');
    expect(getPrimaryModelId()).toBe('gpt-6-luna');
  });

  it('falls back to gpt-6-luna when unset', async () => {
    setEnv({ AI_PRIMARY_MODEL: undefined });
    const { getPrimaryModelId } = await import('../ai.js');
    expect(getPrimaryModelId()).toBe('gpt-6-luna');
  });
});

// The builder chat reasons a little, which needs the Responses API; other calls stay on chat completions.
describe('getChatModel', () => {
  beforeEach(() => {
    vi.resetModules();
    clearEnv();
    delete process.env.AI_REASONING_EFFORT;
    doStream.mockReset().mockImplementation(async (params: unknown) => params);
  });

  type Streams = { provider: string; doStream: (p: object) => Promise<unknown> };
  const chatModel = async () => (await import('../ai.js')).getChatModel() as unknown as Streams;

  it('uses the Responses API with low reasoning and no stored copy on Azure', async () => {
    setEnv();
    const model = await chatModel();
    expect(model.provider).toBe('openai.responses');
    await model.doStream({ prompt: [] });
    expect(doStream).toHaveBeenCalledWith(
      expect.objectContaining({ providerOptions: { openai: { reasoningEffort: 'low', store: false } } })
    );
  });

  it.each([
    ['another provider', { AI_PRIMARY_BASE_URL: 'http://my-llm.internal/v1' }],
    ['AI_REASONING_EFFORT=none', { AI_REASONING_EFFORT: 'none' }],
    ['AI_REASONING_EFFORT=omit', { AI_REASONING_EFFORT: 'omit' }],
    ['a host that only looks like OpenAI', { AI_PRIMARY_BASE_URL: 'https://api.openai.com.evil.example/v1' }],
  ])('keeps chat completions for %s', async (_name, overrides) => {
    setEnv(overrides);
    expect((await chatModel()).provider).toBe('openai.chat');
  });

  it('turns reasoning on for any provider when a level is set', async () => {
    setEnv({ AI_PRIMARY_BASE_URL: 'http://my-llm.internal/v1', AI_REASONING_EFFORT: 'medium' });
    expect((await chatModel()).provider).toBe('openai.responses');
  });

  it('switches to the fast deployment when the primary is rate limited, and only then', async () => {
    setEnv();
    const { APICallError } = await import('ai');
    const failure = (statusCode: number) =>
      new APICallError({ message: 'x', url: 'https://x', requestBodyValues: {}, statusCode });
    const model = await chatModel();

    doStream.mockRejectedValueOnce(failure(429));
    await expect(model.doStream({ prompt: [] })).resolves.toBeDefined();
    expect(openaiResponses).toHaveBeenLastCalledWith('gpt-6-luna-fast');
    expect(doStream).toHaveBeenCalledTimes(2);

    doStream.mockRejectedValueOnce(failure(400));
    await expect(model.doStream({ prompt: [] })).rejects.toThrow();
    expect(doStream).toHaveBeenCalledTimes(3);
  });
});

describe('tokensToMilliCredits', () => {
  beforeEach(() => {
    vi.resetModules();
    delete process.env.AI_CREDIT_WEIGHT_NANO;
    delete process.env.AI_CREDIT_WEIGHT_MINI;
  });

  it('converts 2000 nano tokens to 2000 mCr using the default weight (1)', async () => {
    const { tokensToMilliCredits } = await import('../ai.js');
    expect(tokensToMilliCredits(2000, 'nano')).toBe(2000);
  });

  it('converts 2000 mini tokens to 2000 mCr using the default weight (1, same model as nano)', async () => {
    const { tokensToMilliCredits } = await import('../ai.js');
    expect(tokensToMilliCredits(2000, 'mini')).toBe(2000);
  });

  it('honors AI_CREDIT_WEIGHT_MINI env override', async () => {
    process.env.AI_CREDIT_WEIGHT_MINI = '2.5';
    const { tokensToMilliCredits } = await import('../ai.js');
    expect(tokensToMilliCredits(2000, 'mini')).toBe(5000);
  });

  it('restores the old 3.75x mini weight when AI_CREDIT_WEIGHT_MINI=3.75', async () => {
    process.env.AI_CREDIT_WEIGHT_MINI = '3.75';
    const { tokensToMilliCredits } = await import('../ai.js');
    expect(tokensToMilliCredits(2000, 'mini')).toBe(7500);
    expect(tokensToMilliCredits(2000, 'nano')).toBe(2000);
  });

  it('honors AI_CREDIT_WEIGHT_NANO env override', async () => {
    process.env.AI_CREDIT_WEIGHT_NANO = '0.5';
    const { tokensToMilliCredits } = await import('../ai.js');
    expect(tokensToMilliCredits(2000, 'nano')).toBe(1000);
    expect(tokensToMilliCredits(2000, 'mini')).toBe(2000);
  });

  it.each(['abc', '0', '-1'])(
    'falls back to the default mini weight when AI_CREDIT_WEIGHT_MINI=%s is invalid',
    async (invalid) => {
      process.env.AI_CREDIT_WEIGHT_MINI = invalid;
      const { tokensToMilliCredits } = await import('../ai.js');
      expect(tokensToMilliCredits(2000, 'mini')).toBe(2000);
    },
  );

  it('returns 0 for zero tokens', async () => {
    const { tokensToMilliCredits } = await import('../ai.js');
    expect(tokensToMilliCredits(0, 'nano')).toBe(0);
  });

  it('returns 0 for negative tokens', async () => {
    const { tokensToMilliCredits } = await import('../ai.js');
    expect(tokensToMilliCredits(-100, 'nano')).toBe(0);
  });

  it('rounds fractional results using Math.round semantics', async () => {
    process.env.AI_CREDIT_WEIGHT_MINI = '0.5';
    const { tokensToMilliCredits } = await import('../ai.js');
    expect(tokensToMilliCredits(1, 'mini')).toBe(1);
  });
});
