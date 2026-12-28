import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { googleSheetsHandler } from '../../google-sheets/handler.js';
import { microsoftSheetsHandler } from '../../microsoft-sheets/handler.js';
import type { SheetStore } from '../sheetStore.js';

vi.mock('@dculus/types', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dculus/types')>()),
  deserializeFormSchema: () => ({ pages: [] }),
}));

const submittedAt = new Date('2026-01-01T00:00:00Z');
const event = (type: string, data: Record<string, unknown>) =>
  ({ type, formId: 'f1', organizationId: 'o1', timestamp: submittedAt, data }) as any;

/** The path automations use: tokens, file and receipts come from the store, never from the config. */
describe.each([
  ['google', googleSheetsHandler, { spreadsheetId: 'file-1', spreadsheetUrl: 'u' }],
  ['microsoft', microsoftSheetsHandler, { workbookId: 'file-1', workbookUrl: 'u' }],
] as const)('%s sheet handler with a sheet store', (_provider, handler, document) => {
  const sent = new Set<string>();
  const fetchMock = vi.fn();
  let store: SheetStore;
  let context: any;

  const run = (ev: unknown) => handler({ id: 'd1', config: { connectionId: 'c1' } } as any, ev as any, context);
  const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET');

  beforeEach(() => {
    vi.clearAllMocks();
    sent.clear();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ updates: { updatedRange: 'Sheet1!A2:B2' }, index: 1, id: 'x', address: 'Sheet1!A2:B2', value: [] }))
    );
    store = {
      getAccessToken: vi.fn().mockResolvedValue('secret-token'),
      onUnauthorized: vi.fn(),
      document: { ...document, sheetColumns: [{ id: '__submittedAt', label: 'Submitted At' }, { id: '__responseId', label: 'Response ID' }] },
      saveDocument: vi.fn(),
      receipts: {
        unsent: async (ids) => new Set(ids.filter((id) => !sent.has(id))),
        markSent: vi.fn(async (ids: string[]) => ids.forEach((id) => sent.add(id))),
      },
    };
    context = {
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      getFormById: vi.fn().mockResolvedValue({ id: 'f1', title: 'Form', formSchema: {} }),
      getResponseById: vi.fn(async (id: string) => ({ id, data: {}, submittedAt })),
      updatePluginConfig: vi.fn(),
      sheetStore: store,
    };
  });
  afterEach(() => vi.unstubAllGlobals());

  it('writes a submission once, however often it is delivered', async () => {
    expect((await run(event('form.submitted', { responseId: 'r1' }))).success).toBe(true);
    const before = fetchMock.mock.calls.length;
    expect(await run(event('form.submitted', { responseId: 'r1' }))).toMatchObject({ success: true, alreadyAdded: true });

    expect(fetchMock.mock.calls.length).toBe(before);
    expect(context.updatePluginConfig).not.toHaveBeenCalled();
  });

  it('adds a new row for an edited response', async () => {
    sent.add('r1');
    expect(await run(event('response.edited', { responseId: 'r1' }))).toMatchObject({ success: true });
    expect(writes().length).toBeGreaterThan(0);
  });

  it('adds only the missing responses of a batch and records them', async () => {
    sent.add('r1');
    const rows = ['r1', 'r2', 'r3'].map((id) => ({ id, data: {}, submittedAt: submittedAt.toISOString() }));
    const result = await run(event('automation.backfill', { __digestResponses: rows }));
    expect(result).toMatchObject({ success: true, rowsAppended: 2 });
    expect(store.receipts!.markSent).toHaveBeenCalledWith(['r2', 'r3']);
  });

  it('records nothing when the provider refuses the row', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: { message: 'Quota' } }), { status: 429 }));
    const result = await run(event('form.submitted', { responseId: 'r1' }));
    expect(result).toMatchObject({ success: false });
    expect(result).not.toHaveProperty('nonRetryable');
    expect(sent.size).toBe(0);
  });

  it('stops retrying when the account has to be connected again, and never leaks the token', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 401 }));
    vi.mocked(store.onUnauthorized!).mockRejectedValue(Object.assign(new Error('Connect again'), { nonRetryable: true }));
    const result = await run(event('form.submitted', { responseId: 'r1' }));
    expect(result).toMatchObject({ success: false, error: 'Connect again', nonRetryable: true });
    const logged = Object.values(context.logger).flatMap((fn: any) => fn.mock.calls);
    expect(JSON.stringify([result, logged])).not.toContain('secret-token');
  });
});
