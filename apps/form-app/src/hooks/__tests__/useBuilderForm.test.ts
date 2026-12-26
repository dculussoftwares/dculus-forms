import { act, renderHook } from '@testing-library/react';

const mockClient = { query: jest.fn(), writeQuery: jest.fn() };
const mockUseQuery = jest.fn();
jest.mock('@apollo/client/react', () => ({
  useApolloClient: () => mockClient,
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
}));
jest.mock('../../graphql/queries', () => ({ GET_FORM_BY_ID: {} }));
jest.mock('../../utils/graphqlErrors', () => ({
  extractGraphQLErrorCode: (error?: { code?: string }) => error?.code,
}));

import { useBuilderForm } from '../useBuilderForm';

const data = { form: { id: 'f1', title: 'Contact' } };
const loaded = { data, loading: false, error: undefined };

const render = () => renderHook(({ id }) => useBuilderForm(id), { initialProps: { id: 'f1' } });
const nextCheck = () => act(async () => { await jest.advanceTimersByTimeAsync(30_000); });

describe('useBuilderForm', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockUseQuery.mockReturnValue(loaded);
    mockClient.query.mockResolvedValue({ data });
  });
  afterEach(() => jest.useRealTimers());

  it('checks outside the cache and copies every successful result into it', async () => {
    render();
    await nextCheck();
    await nextCheck();

    expect(mockUseQuery.mock.calls[0][1].pollInterval).toBeUndefined();
    expect(mockClient.query).toHaveBeenCalledWith(expect.objectContaining({ fetchPolicy: 'no-cache' }));
    // Twice for an unchanged result: the cache may have changed in between.
    expect(mockClient.writeQuery).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the request fails', () => mockClient.query.mockRejectedValue(new Error('offline'))],
    ['it resolves with an error', () => mockClient.query.mockResolvedValue({ error: {} })],
    ['the server returns a null form', () => mockClient.query.mockResolvedValue({ data: { form: null }, error: {} })],
  ])('leaves the cache and the builder alone when %s', async (_name, arrange) => {
    arrange();
    const { result } = render();
    await nextCheck();

    expect(mockClient.writeQuery).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ formData: data, formError: undefined, isFormClosed: false });
  });

  it.each(['FORM_NOT_FOUND', 'NO_ACCESS'])('stays closed after %s, even if a later check fails differently', async (code) => {
    const { result, rerender } = render();

    mockClient.query.mockResolvedValue({ error: { code } });
    await nextCheck();
    expect(result.current.isFormClosed).toBe(true);

    mockClient.query.mockRejectedValue(new Error('offline'));
    await nextCheck();
    expect(result.current.isFormClosed).toBe(true);

    rerender({ id: 'f2' });
    expect(result.current.isFormClosed).toBe(false);
  });

  it('closes when the first load says the form is gone', () => {
    mockUseQuery.mockReturnValue({ data: undefined, loading: false, error: { code: 'FORM_NOT_FOUND' } });
    expect(render().result.current.isFormClosed).toBe(true);
  });

  it('stops checking when the builder closes', async () => {
    render().unmount();
    await nextCheck();
    expect(mockClient.query).not.toHaveBeenCalled();
  });
});
