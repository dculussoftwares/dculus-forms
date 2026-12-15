import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRepeated, writeEvalSummary } from './evalUtils.js';

describe('evalUtils', () => {
  it('counts passes across repeated runs and keeps the first failure', async () => {
    const result = await runRepeated(
      'flaky case',
      async (run) => {
        if (run % 2 === 0) throw new Error(`boom ${run}`);
      },
      4
    );
    expect(result).toMatchObject({ name: 'flaky case', runs: 4, passes: 2, passRate: 0.5, firstFailure: 'run 2: boom 2' });
  });

  it('writes a JSON summary per suite', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-results-'));
    const file = writeEvalSummary('demo', [{ name: 'a', runs: 1, passes: 1, passRate: 1, durationMs: 5 }], dir);
    const summary = JSON.parse(readFileSync(file, 'utf8'));
    expect(summary).toMatchObject({ suite: 'demo', repeat: 1, cases: [{ name: 'a', passes: 1 }] });
  });
});
