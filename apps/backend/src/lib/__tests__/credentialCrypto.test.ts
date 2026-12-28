import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CredentialCryptoError,
  isSealed,
  openAutomationGraph,
  openCredential,
  sealActionConfig,
  sealAutomationGraph,
  sealCredential,
} from '../credentialCrypto.js';
import { withCredentialEncryption } from '../credentialEncryptionExtension.js';

const KEY_ENV = 'CREDENTIAL_ENCRYPTION_KEY';

const webhookConfig = {
  type: 'webhook',
  url: 'https://example.com/hook',
  secret: 'hmac-secret',
  headers: { Authorization: 'Bearer abc', 'X-Trace': 'on' },
};

const graphOf = (config: unknown) => ({ nodes: [{ id: 'a', type: 'action', data: { config } }], edges: [] });
const configOf = (graph: any) => graph.nodes[0].data.config;

describe('credentialCrypto', () => {
  beforeEach(() => {
    process.env[KEY_ENV] = 'unit-test-key';
  });

  afterEach(() => {
    delete process.env[KEY_ENV];
  });

  it('round-trips a credential and never stores it in the clear', () => {
    const sealed = sealCredential('hmac-secret');
    expect(isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain('hmac-secret');
    expect(openCredential(sealed)).toBe('hmac-secret');
  });

  it('uses a fresh IV per value and does not seal twice', () => {
    expect(sealCredential('same')).not.toBe(sealCredential('same'));
    const sealed = sealCredential('once');
    expect(sealCredential(sealed)).toBe(sealed);
  });

  it('is a no-op for writes when no key is configured, and reads legacy plaintext', () => {
    delete process.env[KEY_ENV];
    expect(sealCredential('plain')).toBe('plain');
    expect(openCredential('plain')).toBe('plain');
  });

  it('throws rather than returning ciphertext when the key is missing or wrong', () => {
    const sealed = sealCredential('hmac-secret');

    delete process.env[KEY_ENV];
    expect(() => openCredential(sealed)).toThrow(CredentialCryptoError);

    process.env[KEY_ENV] = 'a-different-key';
    expect(() => openCredential(sealed)).toThrow(CredentialCryptoError);
  });

  it('seals only credential fields of an action config', () => {
    const sealed = sealActionConfig(webhookConfig) as typeof webhookConfig;

    expect(isSealed(sealed.secret)).toBe(true);
    expect(isSealed(sealed.headers.Authorization)).toBe(true);
    expect(sealed.url).toBe(webhookConfig.url);
    expect(sealed.type).toBe('webhook');
    expect(configOf(openAutomationGraph(graphOf(sealed)))).toEqual(webhookConfig);
  });

  it('seals OAuth tokens but leaves the connected account readable', () => {
    const config = { googleToken: { accessToken: 'at', refreshToken: 'rt', email: 'a@example.com' } };
    const sealed = sealActionConfig(config);

    expect(isSealed(sealed.googleToken.accessToken)).toBe(true);
    expect(isSealed(sealed.googleToken.refreshToken)).toBe(true);
    expect(sealed.googleToken.email).toBe('a@example.com');
    expect(configOf(openAutomationGraph(graphOf(sealed)))).toEqual(config);
  });

  it('seals every action node of an automation graph', () => {
    const graph = {
      nodes: [
        { id: 't', type: 'trigger', data: { secret: 'untouched' } },
        { id: 'a', type: 'action', data: { config: webhookConfig } },
      ],
      edges: [],
    };
    const sealed = sealAutomationGraph(graph) as any;

    expect(sealed.nodes[0].data.secret).toBe('untouched');
    expect(isSealed(sealed.nodes[1].data.config.secret)).toBe(true);
    expect(openAutomationGraph(sealed)).toEqual(graph);
  });
});

describe('withCredentialEncryption (Prisma extension)', () => {
  beforeEach(() => {
    process.env[KEY_ENV] = 'unit-test-key';
  });

  afterEach(() => {
    delete process.env[KEY_ENV];
  });

  it('seals data on write and opens the returned row', async () => {
    let stored: any;
    const query = vi.fn(async (args: any) => {
      stored = args.data;
      return { id: 'a1', graph: args.data.graph };
    });

    const result: any = await withCredentialEncryption({
      model: 'Automation',
      operation: 'create',
      args: { data: { id: 'a1', graph: graphOf(webhookConfig) } },
      query,
    });

    expect(isSealed(configOf(stored.graph).secret)).toBe(true);
    expect(configOf(result.graph)).toEqual(webhookConfig);
  });

  it('opens rows from list reads and nested automation relations', async () => {
    const sealedGraph = sealAutomationGraph({
      nodes: [{ id: 'a', type: 'action', data: { config: webhookConfig } }],
      edges: [],
    });

    const run: any = await withCredentialEncryption({
      model: 'AutomationRun',
      operation: 'findUnique',
      args: {},
      query: async () => ({ id: 'r1', graphSnapshot: sealedGraph, automation: { id: 'a1', graph: sealedGraph } }),
    });
    expect(run.graphSnapshot.nodes[0].data.config).toEqual(webhookConfig);
    expect(run.automation.graph.nodes[0].data.config).toEqual(webhookConfig);

    const automations: any = await withCredentialEncryption({
      model: 'Automation',
      operation: 'findMany',
      args: {},
      query: async () => [{ id: 'a1', graph: sealedGraph }, null],
    });
    expect(configOf(automations[0].graph)).toEqual(webhookConfig);
  });

  it('seals both branches of an upsert and leaves other models alone', async () => {
    const seen: any[] = [];
    await withCredentialEncryption({
      model: 'Automation',
      operation: 'upsert',
      args: { create: { graph: graphOf(webhookConfig) }, update: { graph: graphOf(webhookConfig) } },
      query: async (args: any) => {
        seen.push(args);
        return null;
      },
    });
    expect(isSealed(configOf(seen[0].create.graph).secret)).toBe(true);
    expect(isSealed(configOf(seen[0].update.graph).secret)).toBe(true);

    const args = { data: { config: webhookConfig } };
    const query = vi.fn(async () => null);
    await withCredentialEncryption({ model: 'Form', operation: 'create', args, query });
    expect(query).toHaveBeenCalledWith(args);
  });

  it('opens credentials in rows nested under a Form or Automation read', async () => {
    const form: any = await withCredentialEncryption({
      model: 'Form',
      operation: 'findUnique',
      args: { include: { automations: true } },
      query: async () => ({ id: 'f1', automations: [{ id: 'a1', graph: sealAutomationGraph(graphOf(webhookConfig)) }] }),
    });
    expect(configOf(form.automations[0].graph)).toEqual(webhookConfig);

    const automation: any = await withCredentialEncryption({
      model: 'Automation',
      operation: 'findUnique',
      args: { include: { runs: true } },
      query: async () => ({ id: 'a1', graph: null, runs: [{ id: 'r1', graphSnapshot: null }] }),
    });
    expect(automation.runs).toHaveLength(1);
  });

  it('seals the tokens of a connected account and refuses to write them through its owner', async () => {
    const credentials = { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: '2026-01-01' };
    let stored: any;
    const result: any = await withCredentialEncryption({
      model: 'Connection',
      operation: 'create',
      args: { data: { id: 'c1', credentials } },
      query: async (args: any) => (stored = args.data),
    });
    expect(isSealed(stored.credentials.accessToken)).toBe(true);
    expect(isSealed(stored.credentials.refreshToken)).toBe(true);
    expect(stored.credentials.expiresAt).toBe('2026-01-01');
    expect(result.credentials).toEqual(credentials);

    for (const model of ['Organization', 'User']) {
      await expect(
        withCredentialEncryption({
          model,
          operation: 'update',
          args: { data: { connections: { create: [{ credentials }] } } },
          query: async () => null,
        })
      ).rejects.toThrow(/bypass credential encryption/);
    }
  });

  it('allows nested writes when encryption is not enabled, since nothing is sealed', async () => {
    delete process.env[KEY_ENV];
    const query = vi.fn(async () => null);
    await withCredentialEncryption({
      model: 'Form',
      operation: 'create',
      args: { data: { automations: { create: [{ graph: graphOf(webhookConfig) }] } } },
      query,
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('rejects nested writes that would create credential rows unsealed, but allows link-only ones', async () => {
    const query = vi.fn(async () => null);
    await expect(
      withCredentialEncryption({
        model: 'Form',
        operation: 'create',
        args: { data: { automations: { create: [{ graph: graphOf(webhookConfig) }] } } },
        query,
      })
    ).rejects.toThrow(/bypass credential encryption/);
    expect(query).not.toHaveBeenCalled();

    await withCredentialEncryption({
      model: 'Form',
      operation: 'update',
      args: { data: { automations: { disconnect: [{ id: 'a1' }] } } },
      query,
    });
    expect(query).toHaveBeenCalledTimes(1);
  });
});
