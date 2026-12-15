/**
 * Shared helpers for the live-model evals (src/evals/*.live.eval.ts).
 *
 * - `EVAL_REPEAT` (env, default 1): how many times each case runs. Models are not
 *   deterministic, so one green run says little; `EVAL_REPEAT=5` gives a pass rate.
 * - `createEvalSuite(name)` returns `repeatIt`, a drop-in for `it` that runs the case
 *   EVAL_REPEAT times and records passes per case. After the file finishes, the counts are
 *   written to apps/backend/eval-results/<name>.json (gitignored; uploaded as a CI artifact).
 *
 * A case fails when its pass rate is below `EVAL_MIN_PASS_RATE` (env, 0..1, default 1, i.e.
 * every run must pass). The first failure message of each case is kept in the summary.
 */
import { afterAll, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function readPositiveInt(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 1 ? n : fallback;
}

function readRate(value: string | undefined, fallback: number): number {
  const n = Number.parseFloat(value ?? '');
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : fallback;
}

export const EVAL_REPEAT = readPositiveInt(process.env.EVAL_REPEAT, 1);
export const EVAL_MIN_PASS_RATE = readRate(process.env.EVAL_MIN_PASS_RATE, 1);

/** Default per-run timeout; the test timeout is this times EVAL_REPEAT. */
const RUN_TIMEOUT_MS = 120_000;

export const EVAL_RESULTS_DIR = fileURLToPath(new URL('../../eval-results/', import.meta.url));

export interface EvalCaseResult {
  name: string;
  runs: number;
  passes: number;
  passRate: number;
  durationMs: number;
  firstFailure?: string;
}

export interface EvalSuiteSummary {
  suite: string;
  repeat: number;
  minPassRate: number;
  primaryModel: string | null;
  fastModel: string | null;
  finishedAt: string;
  cases: EvalCaseResult[];
}

/** Runs `fn` `repeat` times, never throwing; returns the per-case tally. Exported for unit tests. */
export async function runRepeated(
  name: string,
  fn: (run: number) => Promise<void>,
  repeat: number
): Promise<EvalCaseResult> {
  const started = Date.now();
  let passes = 0;
  let firstFailure: string | undefined;
  for (let run = 1; run <= repeat; run++) {
    try {
      await fn(run);
      passes++;
    } catch (error) {
      firstFailure ??= `run ${run}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 1000);
    }
  }
  return {
    name,
    runs: repeat,
    passes,
    passRate: passes / repeat,
    durationMs: Date.now() - started,
    ...(firstFailure ? { firstFailure } : {}),
  };
}

export function writeEvalSummary(suite: string, cases: EvalCaseResult[], dir = EVAL_RESULTS_DIR): string {
  const summary: EvalSuiteSummary = {
    suite,
    repeat: EVAL_REPEAT,
    minPassRate: EVAL_MIN_PASS_RATE,
    primaryModel: process.env.AI_PRIMARY_MODEL || null,
    fastModel: process.env.AI_FAST_MODEL || null,
    finishedAt: new Date().toISOString(),
    cases,
  };
  mkdirSync(dir, { recursive: true });
  const file = `${dir.replace(/\/$/, '')}/${suite}.json`;
  writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  return file;
}

/**
 * Registers a suite: returns `repeatIt(name, fn)` and writes the summary after the file's tests.
 * Call it once at module top level.
 */
export function createEvalSuite(suite: string) {
  const results: EvalCaseResult[] = [];

  afterAll(() => {
    if (results.length > 0) writeEvalSummary(suite, results);
  });

  function repeatIt(name: string, fn: (run: number) => Promise<void>, runTimeoutMs = RUN_TIMEOUT_MS) {
    it(
      name,
      async () => {
        const result = await runRepeated(name, fn, EVAL_REPEAT);
        results.push(result);
        if (result.passRate < EVAL_MIN_PASS_RATE) {
          throw new Error(
            `${result.passes}/${result.runs} runs passed (minimum pass rate ${EVAL_MIN_PASS_RATE}). ${result.firstFailure ?? ''}`
          );
        }
      },
      runTimeoutMs * EVAL_REPEAT
    );
  }

  return { repeatIt };
}

/** Tamil script block — used to check that a Tamil prompt yields Tamil text. */
export const TAMIL = /[஀-௿]/;

/** True when the AI_PRIMARY_* and AI_FAST_* credentials are present. */
export const aiConfigured = ['AI_PRIMARY_BASE_URL', 'AI_PRIMARY_API_KEY', 'AI_FAST_BASE_URL', 'AI_FAST_API_KEY'].every(
  (key) => Boolean(process.env[key])
);
