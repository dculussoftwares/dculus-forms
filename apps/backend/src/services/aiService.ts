import { generateText, Output } from 'ai';
import { z } from 'zod';
import { getFastModel, getPrimaryModel } from '../lib/ai.js';
import { logger } from '../lib/logger.js';
import {
  IMAGE_CHOICE_MAX_OPTIONS,
  MATRIX_MAX_COLUMNS,
  MATRIX_MIN_COLUMNS,
  normalizeHiddenParamName,
  normalizeRatingConfig,
  normalizeSliderConfig,
  normalizeSliderLabel,
  normalizeYesNoLabel,
} from '@dculus/types';

export type AIFormMode = 'quick' | 'standard' | 'professional';

const AIFieldOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
});

// Every field type token the generator may return. The form-app wizard maps each one to a builder
// field type (apps/form-app/src/lib/aiFormSchema.ts); keep the two lists in step.
export const AI_FORM_FIELD_TYPES = [
  'text',
  'textarea',
  'email',
  'number',
  'date',
  'select',
  'radio',
  'checkbox',
  'file',
  'phone',
  'rating',
  'url',
  'time',
  'yesNo',
  'slider',
  'imageChoice',
  'signature',
  'matrix',
  'address',
  'ranking',
  'hidden',
] as const;
export type AIFormFieldType = (typeof AI_FORM_FIELD_TYPES)[number];

// Type-specific setup. One nullable object instead of a dozen top-level keys: most fields send
// `"settings": null`, which keeps the strict-structured-output payload small. When present, every
// key is still sent (null when it does not apply). The numbers are not range-checked here (not
// every provider accepts min/max in strict mode); normalizeGeneratedFields clamps them.
const AIFieldSettingsSchema = z.object({
  ratingStyle: z
    .enum(['stars', 'scale'])
    .nullable()
    .describe('RATING ONLY: "stars" (default) or "scale" (numbered buttons, e.g. NPS 0-10)'),
  minValue: z
    .number()
    .nullable()
    .describe('RATING scale: first number, 0 or 1 (stars always start at 1). SLIDER: lowest value. null otherwise'),
  maxValue: z
    .number()
    .nullable()
    .describe('RATING: highest value, 3-10 (default 5). SLIDER: highest value, above minValue. null otherwise'),
  step: z.number().nullable().describe('SLIDER ONLY: step between values (default 1)'),
  lowLabel: z.string().nullable().describe('RATING/SLIDER: short label at the low end, e.g. "Not likely"'),
  highLabel: z.string().nullable().describe('RATING/SLIDER: short label at the high end, e.g. "Very likely"'),
  columns: z
    .array(z.string())
    .nullable()
    .describe('MATRIX ONLY: 2-10 scale points shared by every statement, e.g. ["Poor","Fair","Good","Excellent"]; null for the default agreement scale'),
  yesLabel: z.string().nullable().describe('YES/NO ONLY: text of the Yes button, e.g. "I agree" (default "Yes")'),
  noLabel: z.string().nullable().describe('YES/NO ONLY: text of the No button (default "No")'),
  multiple: z.boolean().nullable().describe('IMAGE CHOICE ONLY: true lets respondents pick several pictures (default one)'),
  paramName: z
    .string()
    .nullable()
    .describe('HIDDEN ONLY: URL parameter that fills the field, e.g. "utm_source"'),
});

const AIFieldSchema = z.object({
  type: z.enum(AI_FORM_FIELD_TYPES),
  label: z.string().describe('The question or field label shown to users'),
  // Use nullable instead of optional so every key is always present in the JSON output.
  placeholder: z.string().nullable().describe('Helper text inside the input, or null'),
  required: z.boolean(),
  options: z
    .array(AIFieldOptionSchema)
    .nullable()
    .describe('Option list for select/radio/checkbox/imageChoice/ranking, the statements of a matrix, or null for others'),
  correctAnswers: z
    .array(z.string())
    .nullable()
    .describe(
      'QUIZ ONLY: exact label string(s) of the correct option(s) for this question, copied verbatim from this field\'s "options". One entry for a single-answer (radio) question, two or more for a multi-answer (checkbox) question. null for non-quiz forms and for any field that is not a graded question.'
    ),
  section: z
    .string()
    .describe(
      'Short name (2-4 words) of the logical section/page this field belongs to, e.g. "Personal Information", "Contact Details". Fields with the same section name, listed consecutively, are grouped onto the same page.'
    ),
  settings: AIFieldSettingsSchema.nullable().describe(
    'Type-specific setup for rating, slider, matrix, yesNo, imageChoice and hidden fields (every key present, null when unused); null for all other types or when the defaults fit'
  ),
});

const AILayoutSchema = z.object({
  content: z
    .string()
    .describe(
      'HTML intro text shown above the form fields. Use only <h1> for the form title and <p> for a 1-2 sentence description. No other tags.'
    ),
  customCTAButtonName: z
    .string()
    .describe(
      'Short button label to start filling the form, e.g. "Submit Application", "Book Now", "Get Started", "Begin Survey". Max 4 words.'
    ),
});

const AIFormSchema = z.object({
  suggestedTitle: z.string().describe('A short title for this form'),
  fields: z
    .array(AIFieldSchema)
    .min(1)
    .max(20)
    .describe('The list of form fields to create'),
  layout: AILayoutSchema.describe('Intro content and CTA button text for the form'),
});

export type AIGeneratedField = z.infer<typeof AIFieldSchema>;
export type AIGeneratedFieldSettings = z.infer<typeof AIFieldSettingsSchema>;
export type AIGeneratedLayout = z.infer<typeof AILayoutSchema>;
export type AIGeneratedForm = z.infer<typeof AIFormSchema> & { tokensUsed: number };

const JSON_SCHEMA_RULES = `
You MUST respond with valid JSON matching EXACTLY this structure — no extra keys, no wrapping object:
{
  "suggestedTitle": "Short form title",
  "fields": [
    {
      "type": "text",
      "label": "Field label",
      "placeholder": "Hint text or null",
      "required": true,
      "options": null,
      "correctAnswers": null,
      "section": "Personal Information",
      "settings": null
    }
  ],
  "layout": {
    "content": "<h1>Title</h1><p>One or two sentence description.</p>",
    "customCTAButtonName": "Submit"
  }
}

Strict rules:
- "suggestedTitle" MUST be a short descriptive title string.
- Each field MUST have: type, label, placeholder (string or null), required (boolean), options (array or null), correctAnswers (array or null), section (string), settings (object or null).
- "required" MUST be true or false — never omit it.
- "placeholder" MUST be a string or null — never omit it.
- "options" MUST be an array of {"value": "...", "label": "..."} objects for select/radio/checkbox/imageChoice/ranking fields and for the statements of a matrix; null for all other field types.
- "correctAnswers" MUST be null for a normal (non-quiz) form.
- "section" MUST be a short (2-4 word) name for the logical group/page this field belongs to. List fields belonging to the same section consecutively — they will become one page together.
- "settings" MUST be null unless the field is a rating, slider, matrix, yesNo, imageChoice or hidden field whose defaults do not fit. When it is an object it MUST contain every key — ratingStyle, minValue, maxValue, step, lowLabel, highLabel, columns, yesLabel, noLabel, multiple, paramName — with null for each key that does not apply to that field type.
- "layout.content" MUST use only <h1> and <p> tags — no other HTML.
- "layout.customCTAButtonName" MUST be a short action-oriented label (max 4 words).`;

// Shared guidance on the specialised field types and their settings (standard + professional).
const FIELD_TYPE_GUIDE = `Field type guide:
- phone for phone/contact-number questions instead of a plain text field; url for website or profile links; time for a time of day (arrival, pickup, appointment); address for a postal or mailing address instead of several text fields.
- yesNo for simple yes/no questions instead of a two-option radio list (custom button text such as "I agree" goes in settings.yesLabel / settings.noLabel).
- rating for satisfaction, quality or feedback questions instead of a radio list of numbers. It is a 5-star scale by default (settings null). For a numbered scale set settings.ratingStyle "scale" with minValue 0 or 1 and maxValue 3-10 — e.g. "How likely are you to recommend us?" is an NPS question: ratingStyle "scale", minValue 0, maxValue 10, lowLabel "Not likely", highLabel "Very likely".
- slider for a value on a range (budget, hours, a percentage); put the range in settings.minValue / maxValue / step (default 0 to 100 in steps of 1).
- imageChoice when respondents pick between visual things (designs, products, colours, venues); give 2-12 short option labels — the pictures are added later in the builder. settings.multiple true lets them pick several.
- signature only for agreements, consents and declarations that need a signature.
- matrix for several statements rated on the same scale: the statements go in "options"; settings.columns holds the scale points (null = Strongly disagree to Strongly agree).
- ranking (3-6 options) to order choices by preference.`;

// Hidden fields are tracking plumbing, not questions: professional mode only, and only on request.
const HIDDEN_FIELD_RULE = `- hidden ONLY when the request asks to track where respondents come from (campaign, source, referral): one hidden field per URL parameter, settings.paramName set to the parameter (e.g. "utm_source", "utm_campaign"), required false, placed last in the final section. Never use hidden for anything a respondent should answer.`;

const MODE_SYSTEM_PROMPTS: Record<AIFormMode, string> = {
  quick: `You are a form builder assistant. Create MINIMAL forms with at most 5 fields.
Focus only on the most essential information — nothing extra.
Use simple field types (text, email, number, textarea); use phone for a phone number and yesNo for a plain yes/no question.
Keep labels short and direct. Set placeholder to null unless it genuinely helps.
Set options to null for non-choice fields (including rating) and settings to null.
Assign every field the same "section" name (e.g. "Details") since a quick form is a single short page.
${JSON_SCHEMA_RULES}`,

  standard: `You are a form builder assistant. Create well-balanced forms with 6–10 fields.
Include appropriate field types (text, email, phone, number, date, select, radio, checkbox, textarea, file, rating, url, time, yesNo, slider, imageChoice, signature, matrix, address, ranking).
Mix field types naturally — use radio or select for categorical choices and textarea for long answers.
${FIELD_TYPE_GUIDE}
Keep labels concise and user-friendly. Set placeholder to null if not needed.
Set options to null for non-choice fields.
Organize fields into 2-3 logical sections with short, descriptive names (e.g. "Personal Information", "Preferences") —
list fields belonging to the same section consecutively so each section becomes its own page.
${JSON_SCHEMA_RULES}`,

  professional: `You are a form builder assistant. Create comprehensive, professional forms with 10–20 fields.
Use a rich variety of field types (text, email, phone, number, date, select, radio, checkbox, textarea, file, rating, url, time, yesNo, slider, imageChoice, signature, matrix, address, ranking, hidden).
Include detailed labels and helpful placeholder text where appropriate.
Group related fields logically. Use radio/select for categorical choices, checkboxes for multi-select,
textarea for open-ended answers, and specialized types (date, file, number) where natural.
${FIELD_TYPE_GUIDE}
${HIDDEN_FIELD_RULE}
Set options to null for non-choice fields. Set placeholder to null only if truly unnecessary.
Organize fields into 3-6 logical sections with short, descriptive names (e.g. "Personal Information",
"Employment History", "Emergency Contact") — list fields belonging to the same section consecutively,
keeping each section to roughly 2-6 fields, so each section becomes its own page.
${JSON_SCHEMA_RULES}`,
};

// Appended to the mode prompt when generating a quiz. The generator must both
// mark the correct option(s) AND we reshuffle them afterwards (prepareQuizFields)
// so the answer is never predictably first — LLMs strongly bias the correct
// choice to position 1 when left to their own ordering.
const QUIZ_RULES = `
This is a QUIZ, not a plain form. Additional rules:
- Every graded question MUST be a "radio" field (exactly one correct answer) or a "checkbox" field (two or more correct answers). Never use "select" for a question.
- Give each question 3–5 options: the correct answer(s) plus plausible, non-trivial distractors.
- "correctAnswers" MUST contain the exact label string(s) of the correct option(s), copied verbatim from that same field's "options" — one entry for a "radio" question, two or more for a "checkbox" question.
- Do NOT always put the correct option first; vary its position (it is reshuffled anyway).
- Any non-question field (e.g. the respondent's name) MUST have "correctAnswers": null.`;

const MODE_SYSTEM_PROMPTS_QUIZ = Object.fromEntries(
  (Object.keys(MODE_SYSTEM_PROMPTS) as AIFormMode[]).map((m) => [
    m,
    `${MODE_SYSTEM_PROMPTS[m]}\n${QUIZ_RULES}`,
  ])
) as Record<AIFormMode, string>;

// Fisher–Yates; returns a new array, does not mutate the input.
function shuffled<T>(items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Types whose "options" are answer choices a quiz can key (the rest — ranking, matrix — keep their order)
const QUIZ_CHOICE_TYPES: ReadonlySet<string> = new Set(['select', 'radio', 'checkbox', 'imageChoice']);

/**
 * For a quiz generation result: shuffle each question's options so the correct
 * choice isn't predictably first, and drop any `correctAnswers` entry the model
 * hallucinated that doesn't match a real option. A question left without a
 * usable key comes back with `correctAnswers: null` (keyed = false downstream).
 * Ranking options and matrix statements are not answer choices and keep their order.
 * Exported for unit testing — pure, no I/O.
 */
export function prepareQuizFields(fields: AIGeneratedField[]): AIGeneratedField[] {
  return fields.map((field) => {
    if (!QUIZ_CHOICE_TYPES.has(field.type) || !field.options || field.options.length < 2) {
      return { ...field, correctAnswers: null };
    }
    const options = shuffled(field.options);
    const labels = new Set(options.map((o) => o.label));
    const correct = (field.correctAnswers ?? []).filter((a) => labels.has(a));
    return { ...field, options, correctAnswers: correct.length > 0 ? correct : null };
  });
}

const EMPTY_SETTINGS: AIGeneratedFieldSettings = {
  ratingStyle: null,
  minValue: null,
  maxValue: null,
  step: null,
  lowLabel: null,
  highLabel: null,
  columns: null,
  yesLabel: null,
  noLabel: null,
  multiple: null,
  paramName: null,
};

/** The settings a field type actually uses, cleaned with the shared field rules; null when none apply. */
function normalizeFieldSettings(
  type: AIFormFieldType,
  raw: AIGeneratedFieldSettings | null
): AIGeneratedFieldSettings | null {
  const s = raw ?? EMPTY_SETTINGS;
  const labels = {
    lowLabel: normalizeSliderLabel(s.lowLabel) ?? null,
    highLabel: normalizeSliderLabel(s.highLabel) ?? null,
  };
  switch (type) {
    case 'rating': {
      if (!raw) return null;
      const config = normalizeRatingConfig({ ratingStyle: s.ratingStyle, minValue: s.minValue, maxValue: s.maxValue });
      return { ...EMPTY_SETTINGS, ...config, ...labels };
    }
    case 'slider': {
      if (!raw) return null;
      const config = normalizeSliderConfig({ minValue: s.minValue, maxValue: s.maxValue, step: s.step });
      return { ...EMPTY_SETTINGS, ...config, ...labels };
    }
    case 'matrix': {
      const columns = (s.columns ?? [])
        .map((c) => (typeof c === 'string' ? c.trim() : ''))
        .filter((c) => c !== '')
        .slice(0, MATRIX_MAX_COLUMNS);
      return columns.length >= MATRIX_MIN_COLUMNS ? { ...EMPTY_SETTINGS, columns } : null;
    }
    case 'yesNo': {
      const yesLabel = normalizeYesNoLabel(s.yesLabel) ?? null;
      const noLabel = normalizeYesNoLabel(s.noLabel) ?? null;
      return yesLabel || noLabel ? { ...EMPTY_SETTINGS, yesLabel, noLabel } : null;
    }
    case 'imageChoice':
      return s.multiple === true ? { ...EMPTY_SETTINGS, multiple: true } : null;
    case 'hidden': {
      const paramName = normalizeHiddenParamName(s.paramName);
      return paramName ? { ...EMPTY_SETTINGS, paramName } : null;
    }
    default:
      return null;
  }
}

/**
 * Cleans a generation result before it reaches the wizard: keeps only the settings each type
 * uses (clamped to the field rules), caps image choice options, and enforces the hidden-field
 * policy — hidden fields only in professional mode, only with a usable URL parameter name, and
 * never required. Exported for unit testing — pure, no I/O.
 */
export function normalizeGeneratedFields(fields: AIGeneratedField[], mode: AIFormMode): AIGeneratedField[] {
  const out: AIGeneratedField[] = [];
  for (const field of fields) {
    const settings = normalizeFieldSettings(field.type, field.settings ?? null);
    if (field.type === 'hidden') {
      if (mode !== 'professional' || !settings?.paramName) {
        logger.warn({ mode, hasParam: Boolean(settings?.paramName) }, 'Dropping AI-generated hidden field');
        continue;
      }
      out.push({ ...field, required: false, placeholder: null, options: null, correctAnswers: null, settings });
      continue;
    }
    const options =
      field.type === 'imageChoice' && field.options
        ? field.options.slice(0, IMAGE_CHOICE_MAX_OPTIONS)
        : field.options;
    out.push({ ...field, options, settings });
  }
  return out;
}

/** How many pages the multi-page wizard would make: runs of consecutive fields sharing a section. */
export function countGeneratedSections(fields: Pick<AIGeneratedField, 'section'>[]): number {
  let count = 0;
  let previous: string | null = null;
  for (const field of fields) {
    const section = field.section?.trim() ?? '';
    if (previous === null || section !== previous) count++;
    previous = section;
  }
  return count;
}

export async function generateFormWithAI(
  prompt: string,
  mode: AIFormMode = 'standard',
  opts: { quiz?: boolean } = {}
): Promise<AIGeneratedForm> {
  const quiz = opts.quiz ?? false;
  logger.info({ prompt, mode, quiz }, 'Generating form with AI');

  const { output, usage } = await generateText({
    model: getPrimaryModel(),
    output: Output.object({ schema: AIFormSchema }),
    instructions: quiz ? MODE_SYSTEM_PROMPTS_QUIZ[mode] : MODE_SYSTEM_PROMPTS[mode],
    prompt: quiz ? `Create a quiz for: ${prompt}` : `Create a form for: ${prompt}`,
  });

  const tokensUsed = usage?.totalTokens ?? 0;

  const normalized = normalizeGeneratedFields(output.fields, mode);
  const fields = quiz
    ? prepareQuizFields(normalized)
    : normalized.map((f) => ({ ...f, correctAnswers: null }));

  logger.info({ tokensUsed, fieldCount: fields.length, mode, quiz }, 'AI form generation complete');

  return { ...output, fields, tokensUsed };
}

// ---------------------------------------------------------------------------
// AI sample data for PDF template preview
// ---------------------------------------------------------------------------

const AISampleAnswersSchema = z.object({
  answers: z.array(
    z.object({
      fieldId: z.string().describe('The exact field id, copied verbatim'),
      value: z
        .string()
        .describe(
          'The answer. For checkbox fields: chosen options joined with ", ". For select/radio: one option verbatim. For date: YYYY-MM-DD.'
        ),
    })
  ),
});

export interface AISampleDataResult {
  /** fieldId → raw answer string as produced by the model */
  answers: Record<string, string>;
  tokensUsed: number;
}

/**
 * Generate realistic, persona-consistent sample answers for a form —
 * used by the PDF template preview's "AI sample data" mode. Runs on the
 * fast (nano) model; the caller is responsible for the credit budget
 * check and usage recording, and for validating/coercing values per
 * field type before use.
 */
export async function generateAiSampleData(fields: {
  formTitle: string;
  entries: { id: string; type: string; label: string; options?: string[]; range?: string }[];
}): Promise<AISampleDataResult> {
  const fieldLines = fields.entries
    .map((f) => {
      const options = f.options?.length ? ` options: [${f.options.join(' | ')}]` : '';
      const range = f.range ? ` range: ${f.range}` : '';
      return `- id: ${f.id} | type: ${f.type} | label: ${f.label}${options}${range}`;
    })
    .join('\n');

  const { output, usage } = await generateText({
    model: getFastModel(),
    output: Output.object({ schema: AISampleAnswersSchema }),
    instructions: `You fill forms with realistic sample data for previewing documents.
Invent ONE consistent fictional persona and answer every field as that persona.
Rules:
- Answer in the same language as the field label (e.g. Tamil labels get Tamil answers).
- select/radio: copy exactly one of the listed options, verbatim.
- checkbox: copy one or more listed options verbatim, joined with ", ".
- date: YYYY-MM-DD. number: digits only. rating: a whole number from 1 to 5. email/phone: plausible but clearly fictional.
- url: a full https:// address, clearly fictional. time: 24-hour HH:mm (for example 14:30). yes no: the word yes or no.
- slider: a number inside the listed range, on its step. image choice: copy one listed option verbatim (several joined with ", " only if the label asks for several).
- address: a plausible fictional address on one line. ranking: every listed option verbatim, in your preferred order, joined with " > ".
- Keep long-text answers to one or two sentences.
- Include every field id exactly once.`,
    prompt: `Form title: ${fields.formTitle || 'Untitled form'}\nFields:\n${fieldLines}`,
  });

  const answers: Record<string, string> = {};
  for (const item of output.answers) {
    answers[item.fieldId] = item.value;
  }
  return { answers, tokensUsed: usage?.totalTokens ?? 0 };
}

// ---------------------------------------------------------------------------
// AI fake responses (bulk test-data generation for the Responses table)
// ---------------------------------------------------------------------------

const AIFakeResponsesSchema = z.object({
  responses: z.array(
    z.object({
      answers: z.array(
        z.object({
          fieldId: z.string().describe('The exact field id, copied verbatim'),
          value: z
            .string()
            .describe(
              'The answer. For checkbox fields: chosen options joined with ", ". For select/radio: one option verbatim. For date: YYYY-MM-DD.'
            ),
        })
      ),
    })
  ),
});

export interface AIFakeResponsesResult {
  /** One fieldId → answer map per generated response, in order. */
  responses: Record<string, string>[];
  tokensUsed: number;
}

/**
 * Generate `count` distinct, diverse fake form responses in a single model
 * call — used by the Responses table's "Fake Response" AI action. Runs on
 * the fast (nano) model; the caller is responsible for the credit budget
 * check and usage recording, and for validating/coercing values per field
 * type before use. File-upload fields must be excluded from `entries` —
 * the model cannot invent real file keys.
 */
export async function generateAiFakeResponses(fields: {
  formTitle: string;
  entries: { id: string; type: string; label: string; options?: string[]; range?: string }[];
  count: number;
}): Promise<AIFakeResponsesResult> {
  const fieldLines = fields.entries
    .map((f) => {
      const options = f.options?.length ? ` options: [${f.options.join(' | ')}]` : '';
      const range = f.range ? ` range: ${f.range}` : '';
      return `- id: ${f.id} | type: ${f.type} | label: ${f.label}${options}${range}`;
    })
    .join('\n');

  const { output, usage } = await generateText({
    model: getFastModel(),
    output: Output.object({ schema: AIFakeResponsesSchema }),
    instructions: `You generate realistic, DIVERSE fake form submissions for testing a form builder.
Invent ${fields.count} DIFFERENT fictional personas — one per response — varying age, background, tone, and answer length. Never repeat the same persona or the same set of answers across responses.
Rules:
- Answer in the same language as the field label (e.g. Tamil labels get Tamil answers).
- select/radio: copy exactly one of the listed options, verbatim. Spread choices across the available options across the ${fields.count} responses — do not let every response pick the same option.
- checkbox: copy one or more listed options verbatim, joined with ", ". Vary the selection across responses.
- date: YYYY-MM-DD, spread across a plausible range rather than reusing one date.
- number: digits only, varied values.
- url: a full https:// address, clearly fictional. time: 24-hour HH:mm, varied across the day. yes no: the word yes or no, varied across responses.
- slider: a number inside the listed range, on its step, varied across responses. image choice: copy one listed option verbatim, spread across the options.
- address: a plausible fictional address on one line. ranking: every listed option verbatim, in a different order per response, joined with " > ".
- email/phone: plausible but clearly fictional, unique per persona.
- Keep long-text answers to one or two sentences; vary length and tone across responses.
- Include every field id exactly once per response.
- Return exactly ${fields.count} responses.`,
    prompt: `Form title: ${fields.formTitle || 'Untitled form'}\nFields:\n${fieldLines}`,
  });

  const responses = output.responses.map((r) => {
    const answers: Record<string, string> = {};
    for (const item of r.answers) {
      answers[item.fieldId] = item.value;
    }
    return answers;
  });

  return { responses, tokensUsed: usage?.totalTokens ?? 0 };
}
