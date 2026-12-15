/**
 * Live evals for the "Create with AI" form generator (generateFormWithAI in services/aiService.ts).
 * Every check is deterministic: field-count bounds per mode, valid types, choice fields with
 * options, quiz keys, Tamil labels and the hidden-field policy.
 *
 * Opt-in — needs AI_PRIMARY_* and AI_FAST_* in apps/backend/.env:
 *   pnpm --filter backend eval:ai
 * EVAL_REPEAT=N runs each case N times (see evalUtils.ts).
 */
import { describe, expect } from 'vitest';
import { AI_FORM_FIELD_TYPES, generateFormWithAI, type AIFormMode, type AIGeneratedForm } from '../services/aiService.js';
import { aiConfigured, createEvalSuite, TAMIL } from './evalUtils.js';

const { repeatIt } = createEvalSuite('formGeneration');

const CHOICE_TYPES = new Set(['select', 'radio', 'checkbox', 'imageChoice', 'ranking', 'matrix']);

// The field counts each mode's system prompt asks for.
const FIELD_BOUNDS: Record<AIFormMode, [number, number]> = {
  quick: [1, 5],
  standard: [6, 10],
  professional: [10, 20],
};

type Field = AIGeneratedForm['fields'][number];

/** Checks every generated form must pass whatever the prompt. */
function expectWellFormed(form: AIGeneratedForm, mode: AIFormMode) {
  const [min, max] = FIELD_BOUNDS[mode];
  const count = form.fields.length;
  expect(count, `${mode}: field count`).toBeGreaterThanOrEqual(min);
  expect(count, `${mode}: field count`).toBeLessThanOrEqual(max);
  expect(form.suggestedTitle.trim().length).toBeGreaterThan(0);
  for (const field of form.fields) {
    expect(AI_FORM_FIELD_TYPES, `type of "${field.label}"`).toContain(field.type);
    expect(field.label.trim().length, 'label must not be empty').toBeGreaterThan(0);
    if (CHOICE_TYPES.has(field.type)) {
      const labels = (field.options ?? []).map((o) => o.label.trim()).filter(Boolean);
      expect(labels.length, `options of ${field.type} "${field.label}"`).toBeGreaterThanOrEqual(2);
    }
    if (field.type === 'hidden') {
      expect(field.required, 'hidden fields are never required').toBe(false);
      expect(field.settings?.paramName, 'hidden fields need a URL parameter').toBeTruthy();
    }
  }
}

const hiddenFields = (form: AIGeneratedForm): Field[] => form.fields.filter((f) => f.type === 'hidden');

describe.skipIf(!aiConfigured)('form generation (live model)', () => {
  repeatIt('quick: a short single-page form without hidden fields', async () => {
    const form = await generateFormWithAI('a contact form for a small bakery', 'quick');
    expectWellFormed(form, 'quick');
    expect(hiddenFields(form)).toHaveLength(0);
  });

  repeatIt('standard: a balanced form split into sections', async () => {
    const form = await generateFormWithAI('registration for a weekend tech meetup', 'standard');
    expectWellFormed(form, 'standard');
    expect(form.fields.some((f) => CHOICE_TYPES.has(f.type)), 'at least one choice field').toBe(true);
  });

  repeatIt('professional: a comprehensive multi-section form', async () => {
    const form = await generateFormWithAI('job application for a senior software engineer', 'professional');
    expectWellFormed(form, 'professional');
    expect(new Set(form.fields.map((f) => f.section)).size, 'several sections').toBeGreaterThanOrEqual(2);
    expect(hiddenFields(form), 'no hidden fields unless tracking is asked for').toHaveLength(0);
  });

  repeatIt('quiz: every question is keyed with one of its own options', async () => {
    const form = await generateFormWithAI('a 5 question quiz on the planets of the solar system', 'standard', { quiz: true });
    const questions = form.fields.filter((f) => f.type === 'radio' || f.type === 'checkbox');
    expect(questions.length, 'graded questions').toBeGreaterThanOrEqual(4);
    expect(form.fields.some((f) => f.type === 'select'), 'quiz questions are never dropdowns').toBe(false);
    for (const q of questions) {
      const labels = (q.options ?? []).map((o) => o.label);
      expect(labels.length, `options of "${q.label}"`).toBeGreaterThanOrEqual(3);
      expect(q.correctAnswers, `answer key of "${q.label}"`).not.toBeNull();
      for (const answer of q.correctAnswers ?? []) expect(labels).toContain(answer);
      if (q.type === 'radio') expect(q.correctAnswers).toHaveLength(1);
      else expect(q.correctAnswers!.length).toBeGreaterThanOrEqual(2);
    }
  });

  repeatIt('Tamil prompt yields Tamil labels', async () => {
    // "A registration form for a school annual day event"
    const form = await generateFormWithAI('பள்ளி ஆண்டு விழா நிகழ்ச்சிக்கான பதிவு படிவம்', 'standard');
    expectWellFormed(form, 'standard');
    expect(form.suggestedTitle).toMatch(TAMIL);
    for (const field of form.fields) expect(field.label, `label "${field.label}"`).toMatch(TAMIL);
  });

  const UTM_PROMPT =
    'lead capture form for a marketing webinar; track where people come from with utm_source and utm_campaign';

  repeatIt('professional: tracking request may add hidden fields, each tied to a URL parameter', async () => {
    const form = await generateFormWithAI(UTM_PROMPT, 'professional');
    expectWellFormed(form, 'professional');
    const params = hiddenFields(form).map((f) => f.settings?.paramName);
    for (const param of params) expect(param).toMatch(/^utm_/);
  });

  repeatIt('quick: tracking request never adds hidden fields', async () => {
    const form = await generateFormWithAI(UTM_PROMPT, 'quick');
    expectWellFormed(form, 'quick');
    expect(hiddenFields(form)).toHaveLength(0);
  });
});
