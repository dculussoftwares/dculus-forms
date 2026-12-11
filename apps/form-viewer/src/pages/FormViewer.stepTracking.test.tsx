/**
 * Card-mode forms: normal filling keeps the card layout, but a respondent editing their
 * submitted response always gets the classic paged layout (D6).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
// jsdom lacks these; @dculus/ui reads matchMedia at import time.
vi.hoisted(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

/** The FormRenderer props these tests read */
interface CapturedRendererProps {
  formSchema?: { layout?: { pageMode?: string } };
  onPageChange?: (key: string) => void;
}

const rendererProps = vi.hoisted(() => ({ calls: [] as CapturedRendererProps[] }));

vi.mock('@dculus/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dculus/ui')>();
  return {
    ...actual,
    FormRenderer: (props: CapturedRendererProps) => {
      rendererProps.calls.push(props);
      return <div data-testid="renderer" data-mode={props.formSchema?.layout?.pageMode} />;
    },
  };
});

const useQuery = vi.fn();
vi.mock('@apollo/client/react', () => ({
  useQuery: (...a: unknown[]) => useQuery(...a),
  useMutation: () => [vi.fn(), {}],
  useSubscription: () => ({}),
  useApolloClient: () => ({}),
}));

const trackStepProgress = vi.fn();
vi.mock('../hooks/useFormAnalytics', () => ({
  useFormAnalytics: () => ({ trackStepProgress, trackFormStartTime: vi.fn() }),
}));
vi.mock('../hooks/useFormSubmissionAnalytics', () => ({ useFormSubmissionAnalytics: () => ({}) }));

import FormViewer from './FormViewer';

const makeSchema = (pageMode: string) => ({
  pages: [
    {
      id: 'p1',
      title: 'One',
      fields: [
        { id: 'a', type: 'text_input_field', label: 'A', required: false },
        { id: 'b', type: 'text_input_field', label: 'B', required: false },
      ],
    },
    { id: 'p2', title: 'Two', fields: [{ id: 'c', type: 'text_input_field', label: 'C', required: false }] },
  ],
  layout: { theme: 'light', textColor: '#000', spacing: 'normal', code: 'L1', content: '', customCTAButtonName: 'Go', backgroundImageKey: '', pageMode },
  isShuffleEnabled: false,
});

const mockForm = (pageMode: string) =>
  useQuery.mockReturnValue({
    loading: false,
    error: undefined,
    refetch: vi.fn(() => Promise.resolve({ data: undefined })),
    data: {
      formByShortUrl: {
        id: 'form-1', title: 'T', description: null, shortUrl: 'abc',
        formSchemaPublic: makeSchema(pageMode), accessStatus: 'OPEN', showBranding: false,
        respondentEmail: null, respondentImage: null, signedInEmail: null, signedInImage: null,
        closedReason: null, myDraft: null, myResponse: null,
        settings: { allowRespondentEdit: false },
        organization: { id: 'o', name: 'O', slug: 'o' },
      },
    },
  });

const renderPage = (props: { trackAnalytics?: boolean } = {}) =>
  render(
    <MemoryRouter initialEntries={['/f/abc']}>
      <Routes>
        <Route path="/f/:shortUrl" element={<FormViewer {...props} />} />
      </Routes>
    </MemoryRouter>
  );

const lastOnPageChange = () => rendererProps.calls[rendererProps.calls.length - 1].onPageChange!;

describe('FormViewer card drop-off reporting', () => {
  beforeEach(() => {
    rendererProps.calls.length = 0;
    trackStepProgress.mockClear();
  });

  it('reports the step key with its index and the card count in card mode', async () => {
    mockForm('cards');
    renderPage();
    await waitFor(() => expect(screen.getByTestId('renderer')).toBeTruthy());
    lastOnPageChange()('p1::a');
    lastOnPageChange()('p2::c');
    expect(trackStepProgress).toHaveBeenNthCalledWith(1, 'p1::a', 0, 3);
    expect(trackStepProgress).toHaveBeenNthCalledWith(2, 'p2::c', 2, 3);
  });

  it('never reports for classic forms', async () => {
    mockForm('multipage');
    renderPage();
    await waitFor(() => expect(screen.getByTestId('renderer')).toBeTruthy());
    lastOnPageChange()('p1');
    lastOnPageChange()('p2');
    expect(trackStepProgress).not.toHaveBeenCalled();
  });
});
