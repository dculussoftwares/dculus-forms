import { renderHook } from '@testing-library/react';
import { useAllFieldsAnalytics } from '../useFieldAnalytics';

jest.mock('@apollo/client', () => ({ gql: (s: TemplateStringsArray) => s.join('') }));
const mockUseQuery = jest.fn();
jest.mock('@apollo/client/react', () => ({ useQuery: (...a: unknown[]) => mockUseQuery(...a) }));
jest.mock('../usePerformanceMonitor', () => ({
  usePerformanceMonitor: () => ({ startDataFetch: jest.fn(), endDataFetch: jest.fn(), markLoadComplete: jest.fn() }),
}));

const payload = (formId: string) => ({ allFieldsAnalytics: { formId, totalResponses: 1, overallResponses: 1, fields: [] } });

describe('useAllFieldsAnalytics previousData', () => {
  it('keeps the same form\'s previous numbers while a scope change reloads', () => {
    mockUseQuery.mockReturnValue({ data: undefined, previousData: payload('f1'), loading: true, refetch: jest.fn() });
    const { result } = renderHook(() => useAllFieldsAnalytics('f1'));
    expect(result.current.data?.formId).toBe('f1');
    expect(result.current.loading).toBe(false);
  });

  it('never shows another form\'s previous numbers after the form changes', () => {
    mockUseQuery.mockReturnValue({ data: undefined, previousData: payload('f1'), loading: true, refetch: jest.fn() });
    const { result } = renderHook(() => useAllFieldsAnalytics('f2'));
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(true);
  });
});
