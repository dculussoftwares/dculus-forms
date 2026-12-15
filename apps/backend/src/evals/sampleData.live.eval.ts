/**
 * Live evals for the two "fill the form with AI" generators in services/aiService.ts:
 * generateAiSampleData (PDF template preview) and generateAiFakeResponses (Responses table
 * "Fake Response"). All checks are deterministic: every field id answered exactly once, choice
 * answers copied from the listed options, dates as YYYY-MM-DD, and distinct personas.
 *
 * Opt-in — needs AI_PRIMARY_* and AI_FAST_* in apps/backend/.env:
 *   pnpm --filter backend eval:ai
 * EVAL_REPEAT=N runs each case N times (see evalUtils.ts).
 */
import { describe, expect, vi } from 'vitest';
import * as ai from 'ai';
import { generateAiFakeResponses, generateAiSampleData } from '../services/aiService.js';
import { aiConfigured, createEvalSuite, TAMIL } from './evalUtils.js';

// Pass-through spy: the services fold answers into a map, which would hide a duplicated or
// invented field id. The raw model output is read from the spy instead.
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return { ...actual, generateText: vi.fn(actual.generateText) };
});

type RawAnswer = { fieldId: string; value: string };

/** The structured output of the most recent generateText call. */
async function lastRawOutput<T>(): Promise<T> {
  const results = vi.mocked(ai.generateText).mock.results;
  const last = results[results.length - 1];
  return ((await last.value) as { output: T }).output;
}

const { repeatIt } = createEvalSuite('sampleData');

type Entry = { id: string; type: string; label: string; options?: string[]; range?: string };

// Field type strings as fakeResponseService / pdfTemplateService build them ("text_input_field" → "text input").
const ENTRIES: Entry[] = [
  { id: 'f-name', type: 'text input', label: 'Full name' },
  { id: 'f-email', type: 'email', label: 'Email address' },
  { id: 'f-dob', type: 'date', label: 'Date of birth' },
  { id: 'f-guests', type: 'number', label: 'Number of guests' },
  { id: 'f-meal', type: 'radio', label: 'Meal preference', options: ['Vegetarian', 'Vegan', 'Chicken', 'Fish'] },
  { id: 'f-city', type: 'select', label: 'City', options: ['Chennai', 'Madurai', 'Coimbatore', 'Trichy'] },
  { id: 'f-sessions', type: 'checkbox', label: 'Sessions to attend', options: ['Keynote', 'Workshop', 'Panel', 'Networking'] },
  { id: 'f-arrival', type: 'time', label: 'Arrival time' },
  { id: 'f-rating', type: 'rating', label: 'How excited are you?' },
  { id: 'f-first', type: 'yes no', label: 'Is this your first event with us?' },
  { id: 'f-site', type: 'url', label: 'Personal website' },
  { id: 'f-notes', type: 'text area', label: 'Anything else we should know?' },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Type-specific checks on one answer map (field id → value). */
function expectValidAnswers(answers: Record<string, string>, entries: Entry[] = ENTRIES) {
  for (const entry of entries) {
    const value = answers[entry.id];
    expect(value, `answer for ${entry.id}`).toBeTypeOf('string');
    const where = `${entry.id} = ${JSON.stringify(value)}`;
    switch (entry.type) {
      case 'radio':
      case 'select':
        expect(entry.options, where).toContain(value.trim());
        break;
      case 'checkbox': {
        const picked = value.split(',').map((v) => v.trim()).filter(Boolean);
        expect(picked.length, where).toBeGreaterThan(0);
        for (const option of picked) expect(entry.options, where).toContain(option);
        break;
      }
      case 'date':
        expect(value, where).toMatch(DATE);
        expect(Number.isNaN(Date.parse(value)), where).toBe(false);
        break;
      case 'number':
        expect(value.trim(), where).toMatch(/^-?\d+(\.\d+)?$/);
        break;
      case 'rating':
        expect(['1', '2', '3', '4', '5'], where).toContain(value.trim());
        break;
      case 'time':
        expect(value.trim(), where).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
        break;
      case 'yes no':
        expect(['yes', 'no'], where).toContain(value.trim().toLowerCase());
        break;
      case 'url':
        expect(value.trim(), where).toMatch(/^https:\/\/\S+$/);
        break;
      case 'email':
        expect(value.trim(), where).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
        break;
      default:
        expect(value.trim().length, where).toBeGreaterThan(0);
    }
  }
}

/** Every field id appears exactly once in the raw output, and no unknown id is invented. */
function expectEachFieldOnce(raw: RawAnswer[], entries: Entry[] = ENTRIES) {
  const ids = raw.map((a) => a.fieldId);
  expect([...ids].sort()).toEqual(entries.map((e) => e.id).sort());
}

describe.skipIf(!aiConfigured)('AI sample data (live model)', () => {
  repeatIt('answers every field once with valid values', async () => {
    const result = await generateAiSampleData({ formTitle: 'Tech meetup registration', entries: ENTRIES });
    expectEachFieldOnce((await lastRawOutput<{ answers: RawAnswer[] }>()).answers);
    expectValidAnswers(result.answers);
  });

  repeatIt('answers Tamil labels in Tamil and keeps options verbatim', async () => {
    const entries: Entry[] = [
      { id: 't-name', type: 'text input', label: 'முழு பெயர்' }, // Full name
      { id: 't-address', type: 'text area', label: 'உங்கள் முகவரி' }, // Your address
      { id: 't-class', type: 'radio', label: 'வகுப்பு', options: ['ஆறாம் வகுப்பு', 'ஏழாம் வகுப்பு', 'எட்டாம் வகுப்பு'] }, // Class
      { id: 't-date', type: 'date', label: 'பிறந்த தேதி' }, // Date of birth
    ];
    const result = await generateAiSampleData({ formTitle: 'மாணவர் பதிவு', entries });
    expectEachFieldOnce((await lastRawOutput<{ answers: RawAnswer[] }>()).answers, entries);
    expectValidAnswers(result.answers, entries);
    expect(result.answers['t-name']).toMatch(TAMIL);
    expect(result.answers['t-address']).toMatch(TAMIL);
  });
});

describe.skipIf(!aiConfigured)('AI fake responses (live model)', () => {
  const COUNT = 4;

  repeatIt('returns the requested number of valid, distinct responses', async () => {
    const result = await generateAiFakeResponses({ formTitle: 'Tech meetup registration', entries: ENTRIES, count: COUNT });
    const raw = (await lastRawOutput<{ responses: { answers: RawAnswer[] }[] }>()).responses;

    expect(result.responses).toHaveLength(COUNT);
    for (const response of raw) expectEachFieldOnce(response.answers);
    for (const answers of result.responses) expectValidAnswers(answers);

    // Distinct personas: no repeated name or email, and no two identical answer sets.
    const distinct = (id: string) => new Set(result.responses.map((r) => r[id].trim().toLowerCase())).size;
    expect(distinct('f-name'), 'names').toBe(COUNT);
    expect(distinct('f-email'), 'emails').toBe(COUNT);
    expect(new Set(result.responses.map((r) => JSON.stringify(r))).size).toBe(COUNT);
    // Spread across options rather than every response picking the same one.
    expect(distinct('f-meal'), 'meal choices').toBeGreaterThan(1);
  });
});
