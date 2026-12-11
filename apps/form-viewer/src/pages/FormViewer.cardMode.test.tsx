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

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

/** The FormRenderer props these tests read */
interface CapturedRendererProps {
  formSchema?: { layout?: { pageMode?: string } };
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

vi.mock('../hooks/useFormAnalytics', () => ({ useFormAnalytics: () => ({}) }));
vi.mock('../hooks/useFormSubmissionAnalytics', () => ({ useFormSubmissionAnalytics: () => ({}) }));

import FormViewer from './FormViewer';

const schema = {
  pages: [
    { id: 'p1', title: 'One', fields: [{ id: 'a', type: 'text_input_field', label: 'A', required: false }] },
  ],
  layout: { theme: 'light', textColor: '#000', spacing: 'normal', code: 'L1', content: '', customCTAButtonName: 'Go', backgroundImageKey: '', pageMode: 'cards' },
  isShuffleEnabled: false,
};

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/f/abc']}>
      <Routes>
        <Route path="/f/:shortUrl" element={<FormViewer />} />
      </Routes>
    </MemoryRouter>
  );

describe('FormViewer in card mode', () => {
  beforeEach(() => {
    rendererProps.calls.length = 0;
    useQuery.mockReturnValue({
      loading: false,
      error: undefined,
      refetch: vi.fn(() => Promise.resolve({ data: undefined })),
      data: {
        formByShortUrl: {
          id: 'form-1',
          title: 'T',
          description: null,
          shortUrl: 'abc',
          formSchemaPublic: schema,
          accessStatus: 'OPEN',
          showBranding: false,
          respondentEmail: 'a@b.co',
          respondentImage: null,
          signedInEmail: 'a@b.co',
          signedInImage: null,
          closedReason: null,
          myDraft: null,
          myResponse: { id: 'r1', data: { a: 'x' }, submittedAt: new Date().toISOString(), canEdit: true },
          settings: { allowRespondentEdit: true, accessControl: { enabled: true, requireSignIn: true, allowedDomains: null } },
          organization: { id: 'o', name: 'O', slug: 'o' },
        },
      },
    });
  });

  it('renders cards when filling and classic paged when editing my response', async () => {
    renderPage();
    const last = () => rendererProps.calls[rendererProps.calls.length - 1];
    await waitFor(() => expect(screen.getByTestId('renderer')).toBeTruthy());
    expect(last().formSchema?.layout?.pageMode).toBe('cards');

    fireEvent.click(screen.getByTestId('my-response-start-edit'));
    await waitFor(() => expect(screen.getByTestId('renderer').getAttribute('data-mode')).toBe('multipage'));
  });
});
