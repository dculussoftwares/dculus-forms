import { act, render, screen } from '@testing-library/react';
import { AnimatedNumber } from '../AnimatedNumber';

const setReducedMotion = (reduce: boolean) => {
  (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
    matches: reduce && query.includes('reduce'),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
};

describe('AnimatedNumber', () => {
  let now = 0;
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    now = 0;
    frames = [];
    jest.spyOn(performance, 'now').mockImplementation(() => now);
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    (global as any).requestAnimationFrame = window.requestAnimationFrame;
    (global as any).cancelAnimationFrame = window.cancelAnimationFrame;
  });
  afterEach(() => jest.restoreAllMocks());

  const runFrame = (t: number) => act(() => { now = t; const cbs = frames; frames = []; cbs.forEach((cb) => cb(t)); });

  it('eases to the new value when motion is allowed', () => {
    setReducedMotion(false);
    const { rerender } = render(<AnimatedNumber value={10} duration={400} />);
    expect(screen.getByText('10')).toBeTruthy();
    rerender(<AnimatedNumber value={20} duration={400} />);
    runFrame(200);
    const mid = Number(screen.getByText(/\d+/).textContent);
    expect(mid).toBeGreaterThan(10);
    expect(mid).toBeLessThan(20);
    runFrame(400);
    expect(screen.getByText('20')).toBeTruthy();
  });

  it('jumps straight to the value under prefers-reduced-motion', () => {
    setReducedMotion(true);
    const { rerender } = render(<AnimatedNumber value={10} />);
    rerender(<AnimatedNumber value={20} />);
    expect(screen.getByText('20')).toBeTruthy();
    expect(frames).toHaveLength(0);
  });
});
