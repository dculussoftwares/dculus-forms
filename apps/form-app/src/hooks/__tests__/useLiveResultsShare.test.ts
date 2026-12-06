import { renderHook, act } from '@testing-library/react';
import { getLiveResultsUrl, useLiveResultsShare } from '../useLiveResultsShare';

jest.mock('@apollo/client', () => ({ gql: (s: TemplateStringsArray) => s.join('') }));
const mockUseQuery = jest.fn();
const mockMutate = jest.fn();
const mockRefetch = jest.fn();
jest.mock('@apollo/client/react', () => ({
  useQuery: (...a: unknown[]) => mockUseQuery(...a),
  useMutation: () => [(...a: unknown[]) => mockMutate(...a), { loading: false }],
}));
jest.mock('../../lib/config', () => ({ getFormViewerBaseUrl: () => 'https://viewer.example.com' }));

describe('getLiveResultsUrl', () => {
  it('builds the public viewer URL from the configured base', () => {
    expect(getLiveResultsUrl('abc_123')).toBe('https://viewer.example.com/live/abc_123');
  });
  it('encodes the token', () => {
    expect(getLiveResultsUrl('a/b')).toBe('https://viewer.example.com/live/a%2Fb');
  });
});

describe('useLiveResultsShare', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRefetch.mockResolvedValue({});
    mockUseQuery.mockReturnValue({
      data: { form: { id: 'f1', liveResultsEnabled: true, liveResultsToken: 'tok' } },
      loading: false,
      error: undefined,
      refetch: mockRefetch,
    });
  });

  it('derives enabled state and URL from the form', () => {
    const { result } = renderHook(() => useLiveResultsShare('f1'));
    expect(result.current.enabled).toBe(true);
    expect(result.current.url).toBe('https://viewer.example.com/live/tok');
  });

  it('is off without a token (non-editors get null)', () => {
    mockUseQuery.mockReturnValue({
      data: { form: { id: 'f1', liveResultsEnabled: null, liveResultsToken: null } },
      loading: false,
      refetch: mockRefetch,
    });
    const { result } = renderHook(() => useLiveResultsShare('f1'));
    expect(result.current.enabled).toBe(false);
    expect(result.current.url).toBeNull();
  });

  it('skips the query when asked to', () => {
    renderHook(() => useLiveResultsShare('f1', true));
    expect(mockUseQuery.mock.calls[0][1].skip).toBe(true);
  });

  it('regenerate rotates the token with one server call', async () => {
    mockMutate.mockResolvedValueOnce({ data: { regenerateFormLiveResults: 'new' } });
    const { result } = renderHook(() => useLiveResultsShare('f1'));
    let token: string | null = null;
    await act(async () => {
      token = await result.current.regenerate();
    });
    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate.mock.calls[0][0].variables).toEqual({ formId: 'f1' });
    expect(mockRefetch).toHaveBeenCalled();
    expect(token).toBe('new');
  });

  it('regenerate surfaces mutation errors', async () => {
    mockMutate.mockResolvedValue({ error: new Error('denied') });
    const { result } = renderHook(() => useLiveResultsShare('f1'));
    await expect(result.current.regenerate()).rejects.toThrow('denied');
  });

  it('throws when the mutation reports an error', async () => {
    mockMutate.mockResolvedValue({ error: new Error('denied') });
    const { result } = renderHook(() => useLiveResultsShare('f1'));
    await expect(result.current.setEnabled(true)).rejects.toThrow('denied');
  });
});
