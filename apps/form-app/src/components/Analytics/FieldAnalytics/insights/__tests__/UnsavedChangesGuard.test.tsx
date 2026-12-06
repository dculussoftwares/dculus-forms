import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router';
import { UnsavedChangesGuard } from '../UnsavedChangesGuard';

jest.mock('../../../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k, locale: 'en' }) }));
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const pass = ({ children }: any) => React.createElement('div', null, children);
  return {
    Button: ({ children, ...p }: any) => React.createElement('button', { type: 'button', ...p, variant: undefined }, children),
    Dialog: ({ open, children }: any) => (open ? React.createElement('div', { role: 'dialog' }, children) : null),
    DialogContent: pass, DialogHeader: pass, DialogFooter: pass, DialogTitle: pass, DialogDescription: pass,
  };
});

// jsdom has no fetch primitives; a data router builds a Request per navigation
class FakeHeaders {
  private map = new Map<string, string>();
  constructor(init?: Record<string, string>) { Object.entries(init ?? {}).forEach(([k, v]) => this.map.set(k.toLowerCase(), v)); }
  get(k: string) { return this.map.get(k.toLowerCase()) ?? null; }
  set(k: string, v: string) { this.map.set(k.toLowerCase(), v); }
  has(k: string) { return this.map.has(k.toLowerCase()); }
}
class FakeRequest {
  url: string; method: string; signal: AbortSignal; headers: FakeHeaders; body = null;
  constructor(url: string | { url: string }, init: { method?: string; signal?: AbortSignal; headers?: Record<string, string> } = {}) {
    this.url = typeof url === 'string' ? url : url.url;
    this.method = init.method ?? 'GET';
    this.signal = init.signal ?? new AbortController().signal;
    this.headers = new FakeHeaders(init.headers);
  }
}
beforeAll(() => {
  Object.assign(global, { Request: FakeRequest, Headers: FakeHeaders });
});

const renderWithRouter = (when: boolean) => {
  const router = createMemoryRouter(
    [
      { path: '/', element: <UnsavedChangesGuard when={when} /> },
      { path: '/other', element: <div>other page</div> },
    ],
    { initialEntries: ['/'] }
  );
  render(<RouterProvider router={router} />);
  return router;
};

describe('UnsavedChangesGuard', () => {
  it('blocks in-app navigation while dirty; Stay cancels it and Leave continues', async () => {
    const router = renderWithRouter(true);
    await act(async () => { await router.navigate('/other'); });
    expect(screen.getByText('guard.title')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
    fireEvent.click(screen.getByText('guard.stay'));
    expect(screen.queryByText('guard.title')).toBeNull();
    expect(router.state.location.pathname).toBe('/');

    await act(async () => { await router.navigate('/other'); });
    await act(async () => { fireEvent.click(screen.getByText('guard.leave')); });
    expect(router.state.location.pathname).toBe('/other');
  });

  it('does not block when there is nothing unsaved', async () => {
    const router = renderWithRouter(false);
    await act(async () => { await router.navigate('/other'); });
    expect(router.state.location.pathname).toBe('/other');
    expect(screen.queryByText('guard.title')).toBeNull();
  });

  it('asks the browser to confirm closing the tab only while dirty', () => {
    const { rerender } = render(<MemoryRouter><UnsavedChangesGuard when /></MemoryRouter>);
    const dirtyEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);
    rerender(<MemoryRouter><UnsavedChangesGuard when={false} /></MemoryRouter>);
    const cleanEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);
  });

  it('works without a data router (no blocker, no crash)', () => {
    expect(() => render(<MemoryRouter><UnsavedChangesGuard when /></MemoryRouter>)).not.toThrow();
  });
});
