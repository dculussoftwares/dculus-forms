import { describe, it, expect, beforeEach } from 'vitest';
import { hitBotRateLimit, resetBotRateLimits } from '../botRateLimit.js';

describe('hitBotRateLimit', () => {
  beforeEach(() => resetBotRateLimits());

  it('allows up to max hits in a window, then limits', () => {
    for (let i = 0; i < 3; i++) expect(hitBotRateLimit('k', 3, 1000, 0)).toBe(false);
    expect(hitBotRateLimit('k', 3, 1000, 10)).toBe(true);
  });

  it('starts a new window after it elapses', () => {
    for (let i = 0; i < 4; i++) hitBotRateLimit('k', 3, 1000, 0);
    expect(hitBotRateLimit('k', 3, 1000, 1000)).toBe(false);
  });

  it('counts keys independently', () => {
    for (let i = 0; i < 4; i++) hitBotRateLimit('a', 3, 1000, 0);
    expect(hitBotRateLimit('b', 3, 1000, 0)).toBe(false);
  });
});
