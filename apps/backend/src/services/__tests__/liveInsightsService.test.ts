import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FieldType } from '@dculus/types';

const findUnique = vi.fn();
const update = vi.fn();
vi.mock('../../repositories/index.js', () => ({
  formRepository: { findUnique: (...a: any[]) => findUnique(...a), update: (...a: any[]) => update(...a) },
}));
vi.mock('../../repositories/responseRepository.js', () => ({ responseRepository: { count: vi.fn(), listByForm: vi.fn(async () => [{ id: 'r', metadata: null }]) } }));
vi.mock('../hocuspocus.js', () => ({ getFormSchemaFromHocuspocus: vi.fn(async () => null) }));
vi.mock('../fieldAnalytics/base.js', () => ({ getFormResponses: vi.fn(async () => [{ responseId: 'r1', data: {}, submittedAt: new Date() }]) }));
const getFieldAnalytics = vi.fn();
vi.mock('../fieldAnalytics/index.js', () => ({ getFieldAnalytics: (...a: any[]) => getFieldAnalytics(...a) }));
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { getPublicLiveResults, getPublicLiveResultsCached, hasFreshPublicLiveResults, invalidatePublicLiveCache, regenerateLiveResults, subscribePublicLiveUpdates, liveInsightsPubSub, setLiveResults, toPublicOptions, toPublicMatrixRows, listShareableQuestionLabels, findFormByLiveResultsToken } from '../liveInsightsService.js';

const TOKEN = 'a'.repeat(43);

const formWith = (fields: any[], over: Record<string, unknown> = {}) => ({
  id: 'form-1',
  title: 'Survey',
  liveResultsEnabled: true,
  deletedAt: null,
  formSchema: { pages: [{ id: 'p', fields }] },
  ...over,
});

describe('public live results', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getFieldAnalytics.mockResolvedValue({
      options: [
        { option: 'A', count: 3, percentage: 75 },
        { option: 'Other (removed options)', count: 1, percentage: 25 },
      ],
    });
  });

  it('only exposes choice questions and never calls analytics for PII field types', async () => {
    findUnique.mockResolvedValue(
      formWith([
        { id: 'name', type: FieldType.TEXT_INPUT_FIELD, label: 'Name' },
        { id: 'mail', type: FieldType.EMAIL_FIELD, label: 'Email' },
        { id: 'file', type: FieldType.FILE_UPLOAD_FIELD, label: 'CV' },
        { id: 'sig', type: FieldType.SIGNATURE_FIELD, label: 'Sig' },
        { id: 'addr', type: FieldType.ADDRESS_FIELD, label: 'Address' },
        { id: 'pick', type: FieldType.RADIO_FIELD, label: 'Pick', options: ['A', 'B'] },
      ])
    );
    const res = await getPublicLiveResults(TOKEN);
    expect(res?.questions.map((q) => q.fieldId)).toEqual(['pick']);
    const analyzed = getFieldAnalytics.mock.calls.map((c) => c[1]);
    expect(analyzed).toEqual(['pick']);
    expect(res?.formTitle).toBe('Survey');
    expect(res?.totalResponses).toBe(1);
  });

  it('drops the removed-options bucket and skips choice fields without a configured option list', async () => {
    findUnique.mockResolvedValue(
      formWith([
        { id: 'pick', type: FieldType.RADIO_FIELD, label: 'Pick', options: ['A'] },
        { id: 'free', type: FieldType.SELECT_FIELD, label: 'No options', options: [] },
      ])
    );
    const res = await getPublicLiveResults(TOKEN);
    expect(res?.questions).toHaveLength(1);
    expect(res?.questions[0].options).toEqual([{ label: 'A', count: 3, percent: 75 }]);
    expect(JSON.stringify(res)).not.toContain('removed');
  });

  it('returns null for unknown, disabled or deleted links and malformed tokens', async () => {
    findUnique.mockResolvedValue(null);
    expect(await getPublicLiveResults(TOKEN)).toBeNull();
    findUnique.mockResolvedValue(formWith([], { liveResultsEnabled: false }));
    expect(await findFormByLiveResultsToken(TOKEN)).toBeNull();
    findUnique.mockResolvedValue(formWith([], { deletedAt: new Date() }));
    expect(await findFormByLiveResultsToken(TOKEN)).toBeNull();
    findUnique.mockClear();
    expect(await findFormByLiveResultsToken('short')).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('includes matrix questions as aggregated rows and yes/no + rating questions', async () => {
    findUnique.mockResolvedValue(
      formWith([
        { id: 'm', type: FieldType.MATRIX_FIELD, label: 'Grid', rows: [{ id: 'r1', label: 'Service' }], columns: [{ id: 'c1', label: 'Good' }] },
        { id: 'yn', type: FieldType.YES_NO_FIELD, label: 'Happy?' },
        { id: 'rt', type: FieldType.RATING_FIELD, label: 'Rate' },
      ])
    );
    getFieldAnalytics.mockImplementation(async (_f: string, id: string) => {
      if (id === 'm') {
        return {
          rows: [
            {
              rowId: 'r1',
              label: 'Service',
              answered: 2,
              average: 1,
              distribution: [{ columnId: 'c1', label: 'Good', count: 2, percentage: 100 }],
            },
          ],
          columns: [{ id: 'c1', label: 'Good' }],
        };
      }
      if (id === 'yn') return { options: [{ option: 'Yes', count: 1, percentage: 100 }] };
      return { distribution: [{ value: 5, count: 1, percentage: 100 }] };
    });
    const res = await getPublicLiveResults(TOKEN);
    expect(res?.questions.map((q) => q.fieldId)).toEqual(['m', 'yn', 'rt']);
    expect(res?.questions[0]).toEqual({
      fieldId: 'm',
      label: 'Grid',
      type: FieldType.MATRIX_FIELD,
      options: [],
      rows: [{ label: 'Service', options: [{ label: 'Good', count: 2, percent: 100 }] }],
    });
    expect(Object.keys(res!.questions[0].rows![0].options[0]).sort()).toEqual(['count', 'label', 'percent']);
  });

  it('skips a matrix without rows or columns', async () => {
    findUnique.mockResolvedValue(formWith([{ id: 'm', type: FieldType.MATRIX_FIELD, label: 'Empty', rows: [], columns: [] }]));
    const res = await getPublicLiveResults(TOKEN);
    expect(res?.questions).toEqual([]);
    expect(getFieldAnalytics).not.toHaveBeenCalled();
    expect(toPublicMatrixRows({ rows: [] })).toBeNull();
  });

  it('lists shareable question labels from the schema alone', () => {
    const schema = {
      pages: [
        {
          fields: [
            { id: 'n', type: FieldType.TEXT_INPUT_FIELD, label: 'Name' },
            { id: 'p', type: FieldType.RADIO_FIELD, label: 'Pick', options: ['A'] },
            { id: 'q', type: FieldType.SELECT_FIELD, label: 'No opts', options: [] },
            { id: 'y', type: FieldType.YES_NO_FIELD, label: 'Yes?' },
          ],
        },
      ],
    };
    expect(listShareableQuestionLabels(schema)).toEqual(['Pick', 'Yes?']);
    expect(listShareableQuestionLabels(null)).toEqual([]);
  });

  it('toPublicOptions handles checkbox, rating and rejects text shapes', () => {
    expect(toPublicOptions({ individualOptions: [{ option: 'X', count: 2, percentage: 66.666 }] })).toEqual([
      { label: 'X', count: 2, percent: 66.7 },
    ]);
    expect(toPublicOptions({ distribution: [{ value: 5, count: 1, percentage: 100 }] })).toEqual([
      { label: '5', count: 1, percent: 100 },
    ]);
    expect(toPublicOptions({ recentResponses: [{ value: 'secret@example.com' }], wordCloud: [] })).toBeNull();
  });
});

describe('setLiveResults', () => {
  beforeEach(() => vi.clearAllMocks());

  it('generates a long unguessable token and a different one after re-enable', async () => {
    findUnique.mockResolvedValue({ liveResultsEnabled: false, liveResultsToken: null });
    const t1 = await setLiveResults('form-1', true);
    const t2 = await setLiveResults('form-1', true);
    expect(t1).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(t2).not.toBe(t1);
    expect(update).toHaveBeenLastCalledWith({ where: { id: 'form-1' }, data: { liveResultsEnabled: true, liveResultsToken: t2 } });
  });

  it('keeps the existing token when already enabled and revokes on disable', async () => {
    findUnique.mockResolvedValue({ liveResultsEnabled: true, liveResultsToken: 'existing-token-value' });
    expect(await setLiveResults('form-1', true)).toBe('existing-token-value');
    expect(update).not.toHaveBeenCalled();
    expect(await setLiveResults('form-1', false)).toBeNull();
    expect(update).toHaveBeenCalledWith({ where: { id: 'form-1' }, data: { liveResultsEnabled: false, liveResultsToken: null } });
  });
});

describe('public live results cache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidatePublicLiveCache();
    findUnique.mockResolvedValue(formWith([{ id: 'q', type: FieldType.YES_NO_FIELD, label: 'Q' }]));
    getFieldAnalytics.mockResolvedValue({ options: [{ option: 'Yes', count: 1, percentage: 100 }] });
  });

  it('dedupes concurrent calls and serves repeats from the cache', async () => {
    const [a, b] = await Promise.all([getPublicLiveResultsCached(TOKEN), getPublicLiveResultsCached(TOKEN)]);
    await getPublicLiveResultsCached(TOKEN);
    expect(a).toBe(b);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(hasFreshPublicLiveResults(TOKEN)).toBe(true);
    expect(hasFreshPublicLiveResults(TOKEN, Date.now() + 2500)).toBe(false);
  });

  it('does not cache unknown tokens', async () => {
    findUnique.mockResolvedValue(null);
    await getPublicLiveResultsCached(TOKEN);
    await Promise.resolve();
    expect(hasFreshPublicLiveResults(TOKEN)).toBe(false);
  });

  it('is invalidated when the link is disabled or rotated', async () => {
    await getPublicLiveResultsCached(TOKEN);
    expect(hasFreshPublicLiveResults(TOKEN)).toBe(true);
    await setLiveResults('form-1', false);
    expect(hasFreshPublicLiveResults(TOKEN)).toBe(false);
    await getPublicLiveResultsCached(TOKEN);
    findUnique.mockResolvedValue({ liveResultsEnabled: true });
    await regenerateLiveResults('form-1');
    expect(hasFreshPublicLiveResults(TOKEN)).toBe(false);
  });
});

describe('regenerateLiveResults', () => {
  beforeEach(() => vi.clearAllMocks());
  it('rotates the token in a single update', async () => {
    findUnique.mockResolvedValue({ liveResultsEnabled: true });
    const token = await regenerateLiveResults('form-1');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ where: { id: 'form-1' }, data: { liveResultsToken: token } });
  });
  it('does nothing when the link is off', async () => {
    findUnique.mockResolvedValue({ liveResultsEnabled: false });
    expect(await regenerateLiveResults('form-1')).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });
});

describe('subscribePublicLiveUpdates', () => {
  it('exposes only the total and completes when the link is disabled', async () => {
    const it = subscribePublicLiveUpdates('form-9');
    expect(liveInsightsPubSub.listenerCount('form-9')).toBe(1);
    const first = it.next();
    liveInsightsPubSub.publish('form-9', 'resp-1');
    expect(await first).toEqual({ value: { totalResponses: 1 }, done: false });
    const pending = it.next();
    await setLiveResults('form-9', false);
    await expect(pending).resolves.toEqual({ value: undefined, done: true });
    expect(liveInsightsPubSub.listenerCount('form-9')).toBe(0);
  });
  it('return() unsubscribes immediately', async () => {
    const it = subscribePublicLiveUpdates('form-8');
    const pending = it.next();
    await it.return(undefined);
    await pending;
    expect(liveInsightsPubSub.listenerCount('form-8')).toBe(0);
  });
});
