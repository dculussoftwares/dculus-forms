import { renderHook } from '@testing-library/react';

const mockWriteQuery = jest.fn();
const mockClient = { writeQuery: mockWriteQuery };
const mockMain = jest.fn();
const mockCheck = jest.fn();
jest.mock('@apollo/client/react', () => ({
  useApolloClient: () => mockClient,
  useQuery: (_query: unknown, options: { fetchPolicy?: string }) =>
    options.fetchPolicy === 'no-cache' ? mockCheck(options) : mockMain(options),
}));
jest.mock('../../graphql/queries', () => ({ GET_FORM_BY_ID: {} }));
jest.mock('../../utils/graphqlErrors', () => ({
  extractGraphQLErrorCode: (error?: { code?: string }) => error?.code,
}));

import { useBuilderForm } from '../useBuilderForm';

const data = { form: { id: 'f1', title: 'Contact' } };
const loaded = { data, loading: false, error: undefined };
const failed = (code?: string) => ({ data: undefined, loading: false, error: { code } });

const render = () => renderHook(({ id }) => useBuilderForm(id), { initialProps: { id: 'f1' } });

describe('useBuilderForm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMain.mockReturnValue(loaded);
    mockCheck.mockReturnValue(loaded);
  });

  it('polls outside the cache, without reporting loading for each poll', () => {
    render();
    expect(mockCheck.mock.calls[0][0]).toMatchObject({
      fetchPolicy: 'no-cache',
      pollInterval: 30_000,
      notifyOnNetworkStatusChange: false,
    });
    expect(mockMain.mock.calls[0][0].pollInterval).toBeUndefined();
  });

  it('copies a successful check into the cache', () => {
    render();
    expect(mockWriteQuery).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { id: 'f1' }, data })
    );
  });

  it.each([
    ['the request fails', failed()],
    ['the server returns a null form', { data: { form: null }, loading: false, error: {} }],
  ])('leaves the cache and the builder alone when %s', (_name, result_) => {
    mockCheck.mockReturnValue(result_);
    const { result } = render();
    expect(mockWriteQuery).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ formData: data, formError: undefined, isFormClosed: false });
  });

  it.each(['FORM_NOT_FOUND', 'NO_ACCESS'])('stays closed after %s, even if a later check fails differently', (code) => {
    const { result, rerender } = render();

    mockCheck.mockReturnValue(failed(code));
    rerender({ id: 'f1' });
    expect(result.current.isFormClosed).toBe(true);

    mockCheck.mockReturnValue(failed());
    rerender({ id: 'f1' });
    expect(result.current.isFormClosed).toBe(true);

    mockCheck.mockReturnValue({ data: undefined, loading: false, error: undefined });
    mockMain.mockReturnValue({ data: undefined, loading: true, error: undefined });
    rerender({ id: 'f2' });
    expect(result.current.isFormClosed).toBe(false);
  });
});
