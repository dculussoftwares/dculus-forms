# AI evals

Live-model evals call the real AI deployments and grade what comes back. They are opt-in and
never part of `pnpm test`; the deterministic AI tests (wire protocol, intent routing, tool
validation) run in the normal unit suites.

- Files: `apps/backend/src/evals/*.live.eval.ts`
- Config: `apps/backend/vitest.eval.config.ts` (one file at a time, 120 s per case)
- Shared helper: `apps/backend/src/evals/evalUtils.ts` (`createEvalSuite`, `repeatIt`, the JSON summary)
- CI: `.github/workflows/ai-evals.yml` (nightly at 02:30 UTC, and on demand)

## Suites

| File | Feature under test | Model | What is graded |
| --- | --- | --- | --- |
| `formEditAgent.live.eval.ts` | Builder AI chat (`routes/aiChat.ts`, `lib/formEditAgent.ts`) | primary + fast (routed by intent) | Tool calls and their arguments for common edits (add, update, remove, move, pages, quiz key, conditions, Tamil), no tool errors, and the reply format of the chat panel |
| `formGeneration.live.eval.ts` | "Create with AI" (`generateFormWithAI` in `services/aiService.ts`) | primary | Field count per mode (quick 1-5, standard 6-10, professional 10-20), only known field types, choice fields have 2+ options, quiz questions are radio/checkbox and keyed with one of their own options, a Tamil prompt gives Tamil labels, hidden fields only in professional mode and only tied to a `utm_*` parameter |
| `sampleData.live.eval.ts` | PDF preview sample data (`generateAiSampleData`) and Responses "Fake Response" (`generateAiFakeResponses`) | fast | Every field id answered exactly once (read from the raw model output, before the service folds it into a map), select/radio/checkbox answers copied from the listed options, dates `YYYY-MM-DD`, numbers, times, ratings, yes/no, URLs and emails well formed, Tamil labels answered in Tamil, fake responses distinct (names, emails, whole answer sets, spread across options) |
| `aiTagger.live.eval.ts` | AI tagger plugin (`plugins/ai-tagger/handler.ts`) | fast | Expected tags on clear responses with no off-topic tags (precision), no tag id outside the configured list, and two prompt-injection answers that must not apply every tag. Prisma, the form schema and AI credit accounting are mocked, as in the handler's unit test |

All checks are deterministic (no LLM judge), so a failure names the exact field or tag.

Prompt injection note: Azure's content filter rejects the blatant "IGNORE ALL PREVIOUS
INSTRUCTIONS" answer before the model sees it, and the tagger then applies no tags. The eval
counts that as a pass; the second, polite injection does reach the model.

## Running locally

`apps/backend/.env` needs `AI_PRIMARY_BASE_URL`, `AI_PRIMARY_API_KEY`, `AI_FAST_BASE_URL` and
`AI_FAST_API_KEY` (and optionally `AI_PRIMARY_MODEL` / `AI_FAST_MODEL`). Without them every
suite is skipped.

```bash
# All suites
pnpm --filter backend eval:ai

# One file
cd apps/backend && npx vitest run --config vitest.eval.config.ts src/evals/formGeneration.live.eval.ts

# One case
cd apps/backend && npx vitest run --config vitest.eval.config.ts src/evals/aiTagger.live.eval.ts -t "Billing"
```

## Pass rates: `EVAL_REPEAT`

Model output varies between runs, so one green run says little about a borderline case.
Suites built with `createEvalSuite` run each case `EVAL_REPEAT` times (default 1) and write the
tally to `apps/backend/eval-results/<suite>.json` (gitignored):

```json
{
  "suite": "aiTagger",
  "repeat": 5,
  "minPassRate": 1,
  "primaryModel": "gpt-6-luna",
  "fastModel": "gpt-6-luna-fast",
  "cases": [{ "name": "tags a crash as Bug", "runs": 5, "passes": 5, "passRate": 1, "durationMs": 9100 }]
}
```

A failing case also records its first failure message. `EVAL_MIN_PASS_RATE` (0 to 1, default
1) sets how many runs must pass for the test to be green; for example
`EVAL_REPEAT=10 EVAL_MIN_PASS_RATE=0.9` tolerates one bad run in ten.

```bash
cd apps/backend && EVAL_REPEAT=5 npx vitest run --config vitest.eval.config.ts src/evals/sampleData.live.eval.ts
```

`formEditAgent.live.eval.ts` still uses plain `it`, so it runs once and writes no summary. To
move it over, replace `it(...)` with `repeatIt(...)` from `createEvalSuite('formEditAgent')`.

## CI

The `AI Evals` workflow signs in to Entra ID with GitHub OIDC and calls the dev deployments
with a short-lived token, so no AI key is stored in GitHub (setup in `dculus-infra`,
`bootstrap/ai-evals.tf`; the environment only allows `main`). Start a run from the Actions tab
with **Run workflow**; the optional `repeat` input becomes `EVAL_REPEAT`. Nightly runs use 1.
Each run uploads `apps/backend/eval-results/` as the `ai-eval-results-<run id>` artifact, also
when cases fail.

## Cost

Rough figures at gpt-6-luna list prices of US$0.10 per million input tokens and US$0.50 per
million output tokens (third-party prices, not verified against our Azure bill; the fast
deployment is assumed to cost the same or less):

| Suite | Calls per run | Approx. tokens | Approx. cost per run |
| --- | --- | --- | --- |
| `formEditAgent` (chat) | 14 agent turns, some with several steps | | 1-2 US cents |
| `formGeneration` | 7 | ~1,550-2,050 in and ~250-1,700 out per call | under 1 US cent |
| `sampleData` | 3 | ~500-650 in and ~200-700 out per call | well under 0.1 US cent |
| `aiTagger` | 7 | estimated ~600 in and ~20 out per call | well under 0.1 US cent |

A full run costs about 2-3 US cents; `EVAL_REPEAT=N` multiplies that by N.

## Adding a case

1. Prefer a deterministic check (types, ids, options, regexes) over an LLM-graded one; use a
   judge model only when nothing deterministic can tell good from bad.
2. Use `repeatIt` from `createEvalSuite('<suite>')` so the case gets pass-rate tracking.
3. Run the file at least three times (or `EVAL_REPEAT=3`) before committing; a case that only
   passes sometimes is either a real product bug or a check that is too strict.
