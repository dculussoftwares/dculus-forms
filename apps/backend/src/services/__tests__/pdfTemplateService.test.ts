import { describe, it, expect, vi } from 'vitest';
import { FieldType } from '@dculus/types';
import { substitutePlaceholdersPlainText } from '@dculus/utils';
import {
  buildAiFieldEntries,
  buildPdfFilename,
  buildSampleResponseData,
  buildSubstitutionValues,
  buildTemplateInputs,
  layerSchemasForRender,
  coerceAiSampleData,
  formatResponseValueForPdf,
  generatePdfForResponse,
  getPdfFonts,
  resolveAssetPath,
  resolveBoundSignatureImages,
  SAMPLE_SIGNATURE_KEY,
  resolveFontPath,
  resolveResponsePdfAttachment,
  resolveTamilFontPath,
  _resetCachedFontsForTesting,
  stripBasePdf,
  validatePdfTemplate,
  PDF_TEMPLATE_LIMITS,
  getFormBrandLogoKey,
  loadBrandLogoDataUrl,
  prepareBrandElements,
  resolveBrandImages,
  _resetBrandLogoCacheForTesting,
} from '../pdfTemplateService.js';
import sharp from 'sharp';

// Real download unless a test queues a buffer (signature embedding reads the private bucket).
vi.mock('../fileUploadService.js', async (importActual) => {
  const actual = await importActual<typeof import('../fileUploadService.js')>();
  return { ...actual, downloadFileBuffer: vi.fn(actual.downloadFileBuffer) };
});
import { downloadFileBuffer } from '../fileUploadService.js';

const BLANK_A4 = { width: 210, height: 297, padding: [10, 10, 10, 10] as [number, number, number, number] };

const gridSchema = {
  pages: [
    {
      fields: [
        { id: 'g1', type: FieldType.GRID_FIELD, columnWidths: [50, 50] },
        { id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'Name', gridId: 'g1', gridColumn: 0 },
        { id: 'f-email', type: FieldType.EMAIL_FIELD, label: 'Email', gridId: 'g1', gridColumn: 1 },
      ],
    },
  ],
};

const textSchema = (name: string, content: string, extra: Record<string, any> = {}) => ({
  name,
  type: 'text',
  content,
  position: { x: 20, y: 20 },
  width: 100,
  height: 10,
  fontSize: 12,
  ...extra,
});

describe('substitutePlaceholdersPlainText', () => {
  it('substitutes placeholders with response values without HTML escaping', () => {
    const result = substitutePlaceholdersPlainText(
      'Dear {{name}}, score: {{score}} & more',
      { name: "O'Brien & <Co>", score: 95 }
    );
    expect(result).toBe("Dear O'Brien & <Co>, score: 95 & more");
  });

  it('joins array values with commas', () => {
    const result = substitutePlaceholdersPlainText('Options: {{opts}}', {
      opts: ['A', 'B', 'C'],
    });
    expect(result).toBe('Options: A, B, C');
  });

  it('falls back to field label in brackets for missing values', () => {
    const result = substitutePlaceholdersPlainText(
      'Hello {{field-1}}',
      {},
      { 'field-1': 'Full Name' }
    );
    expect(result).toBe('Hello [Full Name]');
  });

  it('falls back to field ID in brackets when no label exists', () => {
    expect(substitutePlaceholdersPlainText('Hello {{xyz}}', {})).toBe('Hello [xyz]');
  });

  it('keeps static text without placeholders untouched', () => {
    expect(substitutePlaceholdersPlainText('No placeholders here', {})).toBe(
      'No placeholders here'
    );
  });
});

describe('formatResponseValueForPdf', () => {
  it('returns empty string for null/undefined/empty', () => {
    expect(formatResponseValueForPdf(null)).toBe('');
    expect(formatResponseValueForPdf(undefined)).toBe('');
    expect(formatResponseValueForPdf('')).toBe('');
  });

  it('joins checkbox arrays with commas', () => {
    expect(formatResponseValueForPdf(['a', 'b'], FieldType.CHECKBOX_FIELD)).toBe('a, b');
  });

  it('formats YYYY-MM-DD dates without UTC day shift', () => {
    expect(formatResponseValueForPdf('2026-07-10', FieldType.DATE_FIELD)).toBe('Jul 10, 2026');
  });

  it('shows filenames only for file upload keys', () => {
    expect(
      formatResponseValueForPdf(
        ['files/form-response/abc/171-uuid-certificate.png'],
        FieldType.FILE_UPLOAD_FIELD
      )
    ).toBe('171-uuid-certificate.png');
  });

  it('passes plain strings through', () => {
    expect(formatResponseValueForPdf('hello', FieldType.TEXT_INPUT_FIELD)).toBe('hello');
  });
});

describe('buildSubstitutionValues', () => {
  it('maps field IDs to formatted values using schema field types', () => {
    const schema = {
      pages: [
        {
          fields: [
            { id: 'f1', type: FieldType.TEXT_INPUT_FIELD },
            { id: 'f2', type: FieldType.DATE_FIELD },
            { id: 'f3', type: FieldType.CHECKBOX_FIELD },
          ],
        },
      ],
    };
    const values = buildSubstitutionValues(schema, {
      f1: 'Alice',
      f2: '2026-01-05',
      f3: ['x', 'y'],
    });
    expect(values).toEqual({ f1: 'Alice', f2: 'Jan 5, 2026', f3: 'x, y' });
  });
});

describe('buildSampleResponseData', () => {
  it('produces a value for every fillable field, honoring field options', () => {
    const schema = {
      pages: [
        {
          fields: [
            { id: 'f-text', type: FieldType.TEXT_INPUT_FIELD },
            { id: 'f-email', type: FieldType.EMAIL_FIELD },
            { id: 'f-num', type: FieldType.NUMBER_FIELD },
            { id: 'f-date', type: FieldType.DATE_FIELD },
            { id: 'f-select', type: FieldType.SELECT_FIELD, options: ['Red', 'Blue'] },
            { id: 'f-check', type: FieldType.CHECKBOX_FIELD, options: ['A', 'B', 'C'] },
            { id: 'f-rich', type: FieldType.RICH_TEXT_FIELD },
          ],
        },
      ],
    };
    const data = buildSampleResponseData(schema);
    expect(data['f-text']).toBe('Sample answer');
    expect(data['f-email']).toBe('sample@example.com');
    expect(data['f-num']).toBe(42);
    expect(data['f-date']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(data['f-select']).toBe('Red');
    expect(data['f-check']).toEqual(['A', 'B']);
    expect(data).not.toHaveProperty('f-rich');
  });

  it('formats cleanly through the substitution pipeline', () => {
    const schema = {
      pages: [
        {
          fields: [
            { id: 'f-date', type: FieldType.DATE_FIELD },
            { id: 'f-check', type: FieldType.CHECKBOX_FIELD, options: ['A', 'B'] },
            { id: 'f-file', type: FieldType.FILE_UPLOAD_FIELD },
          ],
        },
      ],
    };
    const values = buildSubstitutionValues(schema, buildSampleResponseData(schema));
    expect(values['f-date']).toMatch(/\w{3} \d{1,2}, \d{4}/);
    expect(values['f-check']).toBe('A, B');
    expect(values['f-file']).toBe('sample-document.pdf');
  });

  it('skips a grid layout field', () => {
    const data = buildSampleResponseData(gridSchema);
    expect(data).toEqual({ 'f-name': 'Sample answer', 'f-email': 'sample@example.com' });
  });
});

describe('coerceAiSampleData', () => {
  const schema = {
    pages: [
      {
        fields: [
          { id: 'f-text', type: FieldType.TEXT_INPUT_FIELD },
          { id: 'f-num', type: FieldType.NUMBER_FIELD },
          { id: 'f-date', type: FieldType.DATE_FIELD },
          { id: 'f-radio', type: FieldType.RADIO_FIELD, options: ['Red', 'Blue'] },
          { id: 'f-check', type: FieldType.CHECKBOX_FIELD, options: ['A', 'B', 'C'] },
          { id: 'f-file', type: FieldType.FILE_UPLOAD_FIELD },
        ],
      },
    ],
  };

  it('accepts valid AI answers, coercing types', () => {
    const data = coerceAiSampleData(schema, {
      'f-text': 'Priya Raman',
      'f-num': '29',
      'f-date': '2026-03-15',
      'f-radio': 'Blue',
      'f-check': 'A, C',
    });
    expect(data['f-text']).toBe('Priya Raman');
    expect(data['f-num']).toBe(29);
    expect(data['f-date']).toBe('2026-03-15');
    expect(data['f-radio']).toBe('Blue');
    expect(data['f-check']).toEqual(['A', 'C']);
  });

  it('falls back to deterministic values for invalid or missing answers', () => {
    const data = coerceAiSampleData(schema, {
      'f-num': 'twenty nine',
      'f-date': 'next Tuesday',
      'f-radio': 'Green', // not an option
      'f-check': 'X, Y', // no valid options
      'f-file': 'invented-file.pdf', // never trusted from the model
    });
    expect(data['f-num']).toBe(42);
    expect(data['f-date']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(data['f-radio']).toBe('Red');
    expect(data['f-check']).toEqual(['A', 'B']);
    expect(data['f-file']).toEqual(['sample/sample-document.pdf']);
    expect(data['f-text']).toBe('Sample answer');
  });

  it('ignores an AI answer keyed by a grid layout field', () => {
    const data = coerceAiSampleData(gridSchema, { g1: 'Invented', 'f-name': 'Priya Raman' });
    expect(data).not.toHaveProperty('g1');
    expect(data['f-name']).toBe('Priya Raman');
    expect(data['f-email']).toBe('sample@example.com');
  });
});

describe('buildAiFieldEntries', () => {
  it('describes fillable fields with friendly type names and options', () => {
    const entries = buildAiFieldEntries({
      pages: [
        {
          fields: [
            { id: 'f1', type: FieldType.TEXT_INPUT_FIELD, label: 'Name' },
            { id: 'f2', type: FieldType.RADIO_FIELD, label: 'Color', options: ['Red'] },
            { id: 'f3', type: FieldType.RICH_TEXT_FIELD, label: 'Intro' },
          ],
        },
      ],
    });
    expect(entries).toEqual([
      { id: 'f1', type: 'text input', label: 'Name' },
      { id: 'f2', type: 'radio', label: 'Color', options: ['Red'] },
    ]);
  });

  it('omits a grid layout field', () => {
    expect(buildAiFieldEntries(gridSchema)).toEqual([
      { id: 'f-name', type: 'text input', label: 'Name' },
      { id: 'f-email', type: 'email', label: 'Email' },
    ]);
  });
});

describe('buildTemplateInputs', () => {
  const values = { 'f-name': 'Alice Smith', 'f-date': 'Jul 10, 2026' };
  const labels = { 'f-name': 'Full Name', 'f-date': 'Date' };

  it('resolves bound fields from dculusFieldId, ignoring the display content', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [[textSchema('full_name', 'Full Name', { dculusFieldId: 'f-name' })]],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({
      full_name: 'Alice Smith',
    });
  });

  it('outputs an empty string for bound fields that were deleted or unanswered', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [[textSchema('gone', 'Old Label', { dculusFieldId: 'deleted-field' })]],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({ gone: '' });
  });

  it('still substitutes legacy {{fieldId}} placeholders in unbound text', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('legacy', '{{f-name}}'),
          textSchema('mixed', 'Submitted by {{f-name}} on {{f-date}}'),
        ],
      ],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({
      legacy: 'Alice Smith',
      mixed: 'Submitted by Alice Smith on Jul 10, 2026',
    });
  });

  it('substitutes {token}s from dculusTextTemplate, ignoring the display content', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('intro', 'Dear Full Name, submitted on Date. Literal {braces} stay.', {
            dculusTextTemplate:
              'Dear {full_name}, submitted on {date}. Literal {braces} stay.',
            dculusFieldVars: { full_name: 'f-name', date: 'f-date' },
          }),
        ],
      ],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({
      intro: 'Dear Alice Smith, submitted on Jul 10, 2026. Literal {braces} stay.',
    });
  });

  it('renders empty for tokens whose field was deleted or unanswered', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('intro', 'Hello Gone Field!', {
            dculusTextTemplate: 'Hello {gone}!',
            dculusFieldVars: { gone: 'deleted-field' },
          }),
        ],
      ],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({
      intro: 'Hello !',
    });
  });

  it('never rewrites the inner braces of legacy {{id}} placeholders on token collision', () => {
    // token name deliberately equals a legacy field id: {f-name} must
    // substitute as a token while {{f-name}} stays intact for the legacy pass
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('mixed', 'Date + legacy name', {
            dculusTextTemplate: 'Token: {f-name} | Legacy: {{f-name}}',
            dculusFieldVars: { 'f-name': 'f-date' },
          }),
        ],
      ],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({
      mixed: 'Token: Jul 10, 2026 | Legacy: Alice Smith',
    });
  });

  it('falls back to plain content when dculusTextTemplate is absent', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('orphan-vars', 'Plain text with {stray}', {
            dculusFieldVars: { stray: 'f-name' },
          }),
        ],
      ],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({
      'orphan-vars': 'Plain text with {stray}',
    });
  });

  it('lets bound and legacy elements coexist in one template', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('bound', 'Full Name', { dculusFieldId: 'f-name' }),
          textSchema('legacy', '{{f-date}}'),
        ],
      ],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({
      bound: 'Alice Smith',
      legacy: 'Jul 10, 2026',
    });
  });

  it('excludes readOnly elements even when bound', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('static', 'Certificate', { readOnly: true }),
          textSchema('bound_ro', 'Full Name', { dculusFieldId: 'f-name', readOnly: true }),
        ],
      ],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({});
  });

  it('passes non-text schema content through untouched', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [
        [
          {
            name: 'qr',
            type: 'qrcode',
            content: 'https://example.com',
            position: { x: 0, y: 0 },
            width: 30,
            height: 30,
          },
        ],
      ],
    };
    expect(buildTemplateInputs(template, values, labels)).toEqual({
      qr: 'https://example.com',
    });
  });
});

describe('stripBasePdf', () => {
  it('nulls basePdf for uploaded-PDF templates', () => {
    const template = { basePdf: 'data:application/pdf;base64,AAAA', schemas: [[]] };
    expect(stripBasePdf(template, true)).toEqual({ basePdf: null, schemas: [[]] });
  });

  it('keeps blank-page basePdf objects inline', () => {
    const template = { basePdf: BLANK_A4, schemas: [[]] };
    expect(stripBasePdf(template, false)).toEqual(template);
  });
});

describe('validatePdfTemplate', () => {
  it('accepts a valid blank template', () => {
    const template = { basePdf: BLANK_A4, schemas: [[textSchema('a', 'hello')]] };
    expect(() => validatePdfTemplate(template, false)).not.toThrow();
  });

  it('accepts an uploaded-PDF template with basePdf stripped', () => {
    const template = { basePdf: null, schemas: [[textSchema('a', 'hello')]] };
    expect(() => validatePdfTemplate(template, true)).not.toThrow();
  });

  it('rejects invalid template JSON', () => {
    expect(() => validatePdfTemplate({ schemas: 'not-an-array' }, false)).toThrow();
  });

  it('accepts elements carrying the dculusFieldId custom prop (zod passthrough)', () => {
    const template = {
      basePdf: BLANK_A4,
      schemas: [[textSchema('full_name', 'Full Name', { dculusFieldId: 'f1' })]],
    };
    expect(() => validatePdfTemplate(template, false)).not.toThrow();
  });

  it('rejects a blank-page template missing its own basePdf instead of silently repairing it', () => {
    // hasUploadedPdf=false means the caller must supply { width, height, padding } —
    // masking a missing basePdf here would let an invalid template pass validation
    // and only fail later, at generation time.
    const template = { basePdf: null, schemas: [[textSchema('a', 'hello')]] };
    expect(() => validatePdfTemplate(template, false)).toThrow();
  });

  it('rejects a string basePdf on a blank template (attacker-supplied PDF bytes)', () => {
    const template = { basePdf: 'data:application/pdf;base64,JVBERi0x', schemas: [[textSchema('a', 'x')]] };
    expect(() => validatePdfTemplate(template, false)).toThrow(/blank page/);
  });

  it.each([
    ['zero width', { width: 0, height: 297, padding: [0, 0, 0, 0] }],
    ['huge height', { width: 210, height: 1e9, padding: [0, 0, 0, 0] }],
    ['negative padding', { width: 210, height: 297, padding: [-1, 0, 0, 0] }],
    ['padding eating the page', { width: 210, height: 297, padding: [150, 0, 150, 0] }],
    ['NaN width', { width: NaN, height: 297, padding: [0, 0, 0, 0] }],
  ])('rejects a blank page with %s', (_label, basePdf) => {
    expect(() => validatePdfTemplate({ basePdf, schemas: [[textSchema('a', 'x')]] }, false)).toThrow();
  });

  it('rejects templates over the page, element and content limits', () => {
    const { maxPages, maxElementsPerPage, maxContentChars } = PDF_TEMPLATE_LIMITS;
    const page = [textSchema('a', 'x')];
    expect(() =>
      validatePdfTemplate({ basePdf: BLANK_A4, schemas: Array.from({ length: maxPages + 1 }, () => page) }, false)
    ).toThrow(/pages/);
    expect(() =>
      validatePdfTemplate(
        { basePdf: BLANK_A4, schemas: [Array.from({ length: maxElementsPerPage + 1 }, (_, i) => textSchema(`a${i}`, 'x'))] },
        false
      )
    ).toThrow(/elements/);
    expect(() =>
      validatePdfTemplate({ basePdf: BLANK_A4, schemas: [[textSchema('a', 'x'.repeat(maxContentChars + 1))]] }, true)
    ).toThrow(/too large/);
  });
});

describe('buildPdfFilename', () => {
  it('sanitizes the template name and appends the response id', () => {
    expect(buildPdfFilename('Course Certificate #1!', 'resp123')).toBe(
      'course-certificate-1-resp123.pdf'
    );
  });

  it('falls back to "document" for fully unsafe names', () => {
    expect(buildPdfFilename('###', 'r1')).toBe('document-r1.pdf');
  });
});

describe('generatePdfForResponse', () => {
  it('generates a PDF for a blank template with substituted placeholders', async () => {
    const storedTemplate = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('title', 'Certificate of Completion', { readOnly: true }),
          textSchema('recipient', 'Awarded to {{f-name}} on {{f-date}}'),
        ],
      ],
    };
    const deserializedSchema = {
      pages: [
        {
          fields: [
            { id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'Full Name' },
            { id: 'f-date', type: FieldType.DATE_FIELD, label: 'Date' },
          ],
        },
      ],
    };

    const pdf = await generatePdfForResponse({
      storedTemplate,
      fileKey: null,
      deserializedSchema,
      responseData: { 'f-name': 'Alice Smith', 'f-date': '2026-07-10' },
    });

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.length).toBeGreaterThan(500);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  }, 30000);

  it('generates a PDF with bound (dculusFieldId) elements end-to-end', async () => {
    const storedTemplate = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('full_name', 'Full Name', { dculusFieldId: 'f-name' }),
          textSchema('gone', 'Deleted Field', { dculusFieldId: 'f-deleted' }),
        ],
      ],
    };
    const deserializedSchema = {
      pages: [{ fields: [{ id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'Full Name' }] }],
    };

    const pdf = await generatePdfForResponse({
      storedTemplate,
      fileKey: null,
      deserializedSchema,
      responseData: { 'f-name': 'Alice Smith' },
    });

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  }, 30000);

  it('renders Tamil labels and answers via the bundled Noto Sans Tamil font', async () => {
    const storedTemplate = {
      basePdf: BLANK_A4,
      schemas: [
        [
          textSchema('பெயர்', 'முழுப் பெயர்', {
            dculusFieldId: 'f-name',
            fontName: 'NotoSansTamil',
          }),
          textSchema('mixed_latin', 'Full Name', {
            dculusFieldId: 'f-city',
            fontName: 'NotoSansTamil',
          }),
        ],
      ],
    };
    const deserializedSchema = {
      pages: [
        {
          fields: [
            { id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'முழுப் பெயர்' },
            { id: 'f-city', type: FieldType.TEXT_INPUT_FIELD, label: 'Full Name' },
          ],
        },
      ],
    };

    const pdf = await generatePdfForResponse({
      storedTemplate,
      fileKey: null,
      deserializedSchema,
      responseData: { 'f-name': 'நதீஷ்குமார்', 'f-city': 'Chennai 600001' },
    });

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(500);
  }, 30000);

  it('resolves assets and fonts generically across environments', async () => {
    _resetCachedFontsForTesting();

    const assetsDir = resolveAssetPath();
    expect(assetsDir).toBeTruthy();

    const fontsDir = resolveAssetPath('fonts');
    expect(fontsDir).toBeTruthy();
    expect(fontsDir.endsWith('fonts')).toBe(true);

    const fontPath = resolveFontPath('NotoSansTamil-Regular.ttf');
    expect(fontPath).toBeTruthy();
    expect(fontPath.endsWith('NotoSansTamil-Regular.ttf')).toBe(true);

    // Also check backward-compatible alias
    expect(resolveTamilFontPath()).toBe(fontPath);

    // Non-existent font throws clear error
    expect(() => resolveFontPath('NonExistentFont.ttf')).toThrowError(
      /Font file "NonExistentFont\.ttf" not found/
    );

    const fonts = await getPdfFonts();
    expect(fonts).toHaveProperty('NotoSansTamil');
    expect(fonts).toHaveProperty('NotoSansTamil-Regular');
    expect(fonts).toHaveProperty('Roboto');
    expect(fonts['NotoSansTamil'].data).toBeDefined();

    // Re-call to verify caching path
    const cached = await getPdfFonts();
    expect(cached).toBe(fonts);
  });

  it('substitutes a label-bracket fallback for unanswered fields', async () => {
    const storedTemplate = {
      basePdf: BLANK_A4,
      schemas: [[textSchema('recipient', 'Awarded to {{f-name}}')]],
    };
    const deserializedSchema = {
      pages: [{ fields: [{ id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'Full Name' }] }],
    };

    const pdf = await generatePdfForResponse({
      storedTemplate,
      fileKey: null,
      deserializedSchema,
      responseData: {},
    });

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  }, 30000);
});

describe('resolveResponsePdfAttachment', () => {
  const deserializedSchema = {
    pages: [{ fields: [{ id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'Full Name' }] }],
  };

  const makePrisma = (pdfTemplate: any) => ({
    pdfTemplate: { findUnique: async () => pdfTemplate },
  });

  it('looks up the template, generates the PDF, and returns an email-ready attachment', async () => {
    const storedTemplate = {
      basePdf: BLANK_A4,
      schemas: [[textSchema('recipient', 'Awarded to {{f-name}}')]],
    };
    const prisma = makePrisma({
      id: 'template-123',
      formId: 'form-123',
      name: 'Confirmation Letter #1!',
      template: storedTemplate,
      fileKey: null,
    });

    const result = await resolveResponsePdfAttachment(prisma, {
      pdfTemplateId: 'template-123',
      formId: 'form-123',
      responseId: 'resp-1',
      deserializedSchema,
      responseData: { 'f-name': 'Alice Smith' },
    });

    expect(result.error).toBeUndefined();
    expect(result.attachment?.filename).toBe('confirmation-letter-1-resp-1.pdf');
    expect(result.attachment?.contentType).toBe('application/pdf');
    expect(Buffer.isBuffer(result.attachment?.content)).toBe(true);
    expect(result.attachment?.content.subarray(0, 5).toString()).toBe('%PDF-');
  }, 30000);

  it('returns an error when the template no longer exists', async () => {
    const prisma = makePrisma(null);

    const result = await resolveResponsePdfAttachment(prisma, {
      pdfTemplateId: 'template-123',
      formId: 'form-123',
      responseId: 'resp-1',
      deserializedSchema,
      responseData: {},
    });

    expect(result.attachment).toBeUndefined();
    expect(result.error).toContain('template-123');
  });

  it('returns an error when the template belongs to a different form', async () => {
    const prisma = makePrisma({
      id: 'template-123',
      formId: 'some-other-form-456',
      name: 'Confirmation Letter',
      template: { basePdf: BLANK_A4, schemas: [] },
      fileKey: null,
    });

    const result = await resolveResponsePdfAttachment(prisma, {
      pdfTemplateId: 'template-123',
      formId: 'form-123',
      responseId: 'resp-1',
      deserializedSchema,
      responseData: {},
    });

    expect(result.attachment).toBeUndefined();
    expect(result.error).toContain('template-123');
  });

  it('returns an error instead of throwing when PDF generation fails', async () => {
    const prisma = makePrisma({
      id: 'template-123',
      formId: 'form-123',
      name: 'Broken Template',
      template: null, // malformed — has no basePdf/schemas, causes generation to throw
      fileKey: null,
    });

    const result = await resolveResponsePdfAttachment(prisma, {
      pdfTemplateId: 'template-123',
      formId: 'form-123',
      responseId: 'resp-1',
      deserializedSchema,
      responseData: {},
    });

    expect(result.attachment).toBeUndefined();
    expect(result.error).toBeTruthy();
  });
});

describe('url, time and yes/no fields in PDF output', () => {
  const schema = {
    pages: [
      {
        fields: [
          { id: 'u', type: FieldType.URL_FIELD, label: 'Site' },
          { id: 't', type: FieldType.TIME_FIELD, label: 'Time', minTime: '13:00', maxTime: '17:00' },
          { id: 't2', type: FieldType.TIME_FIELD, label: 'Any time' },
          { id: 'y', type: FieldType.YES_NO_FIELD, label: 'Consent', yesLabel: 'Agree', noLabel: 'Disagree' },
          { id: 'y2', type: FieldType.YES_NO_FIELD, label: 'Plain' },
        ],
      },
    ],
  };

  it('formats a yes/no answer with the field own labels, or Yes / No by default', () => {
    expect(formatResponseValueForPdf('yes', FieldType.YES_NO_FIELD, { yesLabel: 'Agree' })).toBe('Agree');
    expect(formatResponseValueForPdf('no', FieldType.YES_NO_FIELD, { noLabel: 'Disagree' })).toBe('Disagree');
    expect(formatResponseValueForPdf('no', FieldType.YES_NO_FIELD)).toBe('No');
    expect(formatResponseValueForPdf('maybe', FieldType.YES_NO_FIELD)).toBe('maybe');
    expect(formatResponseValueForPdf('09:30', FieldType.TIME_FIELD)).toBe('09:30');
    expect(formatResponseValueForPdf('https://example.com', FieldType.URL_FIELD)).toBe('https://example.com');
  });

  it('substitutes a yes/no answer with the schema field labels', () => {
    const values = buildSubstitutionValues(schema, { y: 'yes', y2: 'no' });
    expect(values).toEqual({ y: 'Agree', y2: 'No' });
  });

  it('samples valid answers, with the time inside the field window', () => {
    const data = buildSampleResponseData(schema);
    expect(data.u).toBe('https://example.com');
    expect(data.t).toBe('13:00');
    expect(data.t2).toBe('09:30');
    expect(data.y).toBe('yes');
  });

  it('accepts AI answers only when they are valid for the field', () => {
    const good = coerceAiSampleData(schema, { u: 'dculus.com', t: '15:45', y: 'No' });
    expect(good.u).toBe('https://dculus.com');
    expect(good.t).toBe('15:45');
    expect(good.y).toBe('no');

    const bad = coerceAiSampleData(schema, { u: 'javascript:alert(1)', t: '20:00', t2: '25:99', y: 'maybe' });
    expect(bad.u).toBe('https://example.com');
    // Outside the 13:00-17:00 window, so the deterministic sample is kept
    expect(bad.t).toBe('13:00');
    expect(bad.t2).toBe('09:30');
    expect(bad.y).toBe('yes');
  });
});

describe('slider and image choice fields in PDF output', () => {
  const schema = {
    pages: [
      {
        fields: [
          { id: 's', type: FieldType.SLIDER_FIELD, label: 'Level', minValue: 10, maxValue: 50, step: 5 },
          { id: 's2', type: FieldType.SLIDER_FIELD, label: 'Preset', minValue: 0, maxValue: 10, step: 1, defaultValue: '3' },
          { id: 'i', type: FieldType.IMAGE_CHOICE_FIELD, label: 'Pick', options: ['Cat', 'Dog, big', 'Bird'] },
          { id: 'm', type: FieldType.IMAGE_CHOICE_FIELD, label: 'Many', options: ['Cat', 'Dog'], multiple: true },
        ],
      },
    ],
  };

  it('formats a number and a list of labels', () => {
    expect(formatResponseValueForPdf(30, FieldType.SLIDER_FIELD)).toBe('30');
    expect(formatResponseValueForPdf(0, FieldType.SLIDER_FIELD)).toBe('0');
    expect(formatResponseValueForPdf(['Cat', 'Dog'], FieldType.IMAGE_CHOICE_FIELD)).toBe('Cat, Dog');
  });

  it('samples a real slider position and a real option', () => {
    const data = buildSampleResponseData(schema);
    expect(data.s).toBe(30);
    expect(data.s2).toBe(3);
    expect(data.i).toEqual(['Cat']);
  });

  it('tells the AI the slider range', () => {
    const entries = buildAiFieldEntries(schema);
    expect(entries.find((e) => e.id === 's')?.range).toBe('10 to 50, step 5');
    expect(entries.find((e) => e.id === 'i')?.options).toEqual(['Cat', 'Dog, big', 'Bird']);
  });

  it('accepts AI answers only when they are valid for the field', () => {
    const good = coerceAiSampleData(schema, { s: '35', i: 'Dog, big', m: 'Cat, Dog, Mouse' });
    expect(good.s).toBe(35);
    expect(good.i).toEqual(['Dog, big']);
    expect(good.m).toEqual(['Cat', 'Dog']);

    const bad = coerceAiSampleData(schema, { s: '37', s2: 'abc', i: 'Cat, Bird', m: 'Mouse' });
    // Off the step grid / not a number: the deterministic sample stays
    expect(bad.s).toBe(30);
    expect(bad.s2).toBe(3);
    // A single-pick field keeps one answer
    expect(bad.i).toEqual(['Cat']);
    expect(bad.m).toEqual(['Cat']);
  });
});

describe('signature and matrix fields in PDFs', () => {
  const matrix = {
    id: 'm1',
    type: FieldType.MATRIX_FIELD,
    label: 'Rate',
    rows: [{ id: 'r1', label: 'Service' }, { id: 'r2', label: 'Price' }],
    columns: [{ id: 'c1', label: 'Poor' }, { id: 'c2', label: 'Great' }],
  };
  const signature = { id: 's1', type: FieldType.SIGNATURE_FIELD, label: 'Sign' };
  const schema = { pages: [{ fields: [matrix, signature] }] };

  it('formats a matrix answer as "Row: Column" and a signature as Signed (text bindings cannot hold an image)', () => {
    expect(formatResponseValueForPdf({ r1: 'c2', r2: 'c1' }, FieldType.MATRIX_FIELD, matrix)).toBe('Service: Great; Price: Poor');
    expect(formatResponseValueForPdf({}, FieldType.MATRIX_FIELD, matrix)).toBe('');
    expect(formatResponseValueForPdf(['files/form-response/f/1-uuid-signature.png'], FieldType.SIGNATURE_FIELD)).toBe('Signed');
    expect(formatResponseValueForPdf([], FieldType.SIGNATURE_FIELD)).toBe('');
  });

  it('builds sample answers that match the field config', () => {
    const data = buildSampleResponseData(schema);
    expect(data.s1).toEqual([SAMPLE_SIGNATURE_KEY]);
    expect(Object.keys(data.m1).sort()).toEqual(['r1', 'r2']);
    expect(['c1', 'c2']).toContain(data.m1.r1);
  });

  it('does not offer either type to the AI sample-data prompt, and ignores AI values for them', () => {
    expect(buildAiFieldEntries(schema)).toEqual([]);
    const coerced = coerceAiSampleData(schema, { m1: 'garbage', s1: 'Alice' });
    // The AI text is ignored: both keep their valid sample answers
    expect(coerced.m1).toEqual(buildSampleResponseData(schema).m1);
    expect(coerced.s1).toEqual([SAMPLE_SIGNATURE_KEY]);
  });

  it('fills an image element bound to a signature from the resolved images, blank when unsigned', () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [[{ name: 'sig', type: 'image', dculusFieldId: 's1', content: '', position: { x: 0, y: 0 }, width: 50, height: 20 }]],
    };
    expect(buildTemplateInputs(template, {}, {}, { s1: 'data:image/png;base64,AAAA' }).sig).toBe('data:image/png;base64,AAAA');
    expect(buildTemplateInputs(template, {}, {}, {}).sig).toBe('');
  });

  it('resolves the sample signature to an embedded image and skips unsigned or malformed keys without downloading', async () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [[{ name: 'sig', type: 'image', dculusFieldId: 's1', content: '', position: { x: 0, y: 0 }, width: 50, height: 20 }]],
    };
    const sample = await resolveBoundSignatureImages(template, schema, { s1: [SAMPLE_SIGNATURE_KEY] });
    expect(sample.s1).toMatch(/^data:image\/png;base64,/);
    expect(await resolveBoundSignatureImages(template, schema, {})).toEqual({});
    expect(await resolveBoundSignatureImages(template, schema, { s1: ['../../etc/passwd.png'] })).toEqual({});
    expect(await resolveBoundSignatureImages(template, schema, { s1: ['files/form-response/f/../x.png'] })).toEqual({});
    expect(await resolveBoundSignatureImages({ basePdf: BLANK_A4, schemas: [[]] } as any, schema, { s1: [SAMPLE_SIGNATURE_KEY] })).toEqual({});
  });

  it('embeds a stored signature only when it is a real PNG within the size limit', async () => {
    const template: any = {
      basePdf: BLANK_A4,
      schemas: [[{ name: 'sig', type: 'image', dculusFieldId: 's1', content: '', position: { x: 0, y: 0 }, width: 50, height: 20 }]],
    };
    const key = 'files/form-response/f1/1-abc-signature.png';
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
    const mocked = vi.mocked(downloadFileBuffer);

    mocked.mockResolvedValueOnce(png);
    expect((await resolveBoundSignatureImages(template, schema, { s1: [key] })).s1).toMatch(/^data:image\/png;base64,/);

    mocked.mockResolvedValueOnce(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    expect(await resolveBoundSignatureImages(template, schema, { s1: [key] })).toEqual({});

    mocked.mockResolvedValueOnce(Buffer.concat([png, Buffer.alloc(1024 * 1024 + 1)]));
    expect(await resolveBoundSignatureImages(template, schema, { s1: [key] })).toEqual({});
  });
});

describe('address and ranking fields in PDF output', () => {
  const schema = {
    pages: [
      {
        fields: [
          { id: 'a', type: FieldType.ADDRESS_FIELD, label: 'Home', shownParts: ['line1', 'city', 'country'] },
          { id: 'r', type: FieldType.RANKING_FIELD, label: 'Priorities', options: ['Speed', 'Price', 'Support'] },
        ],
      },
    ],
  };

  it('formats an address on one line and a ranking as "A > B > C"', () => {
    expect(
      formatResponseValueForPdf({ country: 'India', line1: '1 Main St', city: 'Chennai' }, FieldType.ADDRESS_FIELD)
    ).toBe('1 Main St, Chennai, India');
    expect(formatResponseValueForPdf('', FieldType.ADDRESS_FIELD)).toBe('');
    expect(formatResponseValueForPdf(['Price', 'Speed', 'Support'], FieldType.RANKING_FIELD)).toBe(
      'Price > Speed > Support'
    );
  });

  it('uses the AI address line: split across the shown parts, or whole in the first one', () => {
    expect(coerceAiSampleData(schema, { a: '12 Gandhi Rd, Madurai, India' }).a).toEqual({
      line1: '12 Gandhi Rd',
      city: 'Madurai',
      country: 'India',
    });
    expect(coerceAiSampleData(schema, { a: '12 Gandhi Rd, Madurai' }).a).toEqual({
      line1: '12 Gandhi Rd, Madurai',
    });
  });

  it('substitutes the formatted answers', () => {
    const values = buildSubstitutionValues(schema, {
      a: { line1: '1 Main St', city: 'Chennai' },
      r: ['Support', 'Speed', 'Price'],
    });
    expect(values).toEqual({ a: '1 Main St, Chennai', r: 'Support > Speed > Price' });
  });

  it('samples valid answers: only the shown address parts, and the options as a full ranking', () => {
    const data = buildSampleResponseData(schema);
    expect(Object.keys(data.a as object).sort()).toEqual(['city', 'country', 'line1']);
    expect(data.r).toEqual(['Speed', 'Price', 'Support']);
  });

  it('accepts an AI ranking only when it is complete', () => {
    const good = coerceAiSampleData(schema, { a: 'somewhere', r: 'Support > Price > Speed' });
    expect(good.a).toEqual({ line1: 'somewhere' });
    expect(good.r).toEqual(['Support', 'Price', 'Speed']);

    const bad = coerceAiSampleData(schema, { r: 'Support > Price' });
    expect(bad.r).toEqual(['Speed', 'Price', 'Support']);
  });
});

describe('brand logo elements', () => {
  const LOGO_KEY = 'files/organization-logo/org_1/logo-abc.webp';
  const brandLogo = (extra: Record<string, any> = {}) => ({
    name: 'brand_logo',
    type: 'image',
    dculusBrand: 'logo',
    // The designer keeps a display URL here; generation must never use it
    content: 'https://cdn.example.com/files/organization-logo/org_1/old.png',
    position: { x: 10, y: 10 },
    width: 40,
    height: 20,
    ...extra,
  });
  const formWithLogo = (logoKey?: string) => ({
    pages: [{ fields: [{ id: 'f-name', type: FieldType.TEXT_INPUT_FIELD, label: 'Name' }] }],
    layout: { tokens: { version: 1, primaryColor: '#123456', ...(logoKey ? { logoKey } : {}) } },
  });
  const webpLogo = () =>
    sharp({ create: { width: 64, height: 32, channels: 4, background: { r: 200, g: 30, b: 60, alpha: 0.5 } } })
      .webp()
      .toBuffer();

  it('reads only a valid public org-logo key from the form tokens', () => {
    expect(getFormBrandLogoKey(formWithLogo(LOGO_KEY))).toBe(LOGO_KEY);
    expect(getFormBrandLogoKey(formWithLogo())).toBeUndefined();
    expect(getFormBrandLogoKey({ layout: { tokens: { version: 1, logoKey: 'files/form-response/f/x.png' } } })).toBeUndefined();
    expect(getFormBrandLogoKey({ pages: [] })).toBeUndefined();
  });

  it('fills brand logo elements from the resolved logo, blank without one, even when marked read-only', () => {
    const template: any = { basePdf: BLANK_A4, schemas: [[brandLogo(), brandLogo({ name: 'locked', readOnly: true })]] };
    const withLogo = buildTemplateInputs(template, {}, {}, {}, { logo: 'data:image/png;base64,AAAA' });
    expect(withLogo).toEqual({ brand_logo: 'data:image/png;base64,AAAA', locked: 'data:image/png;base64,AAAA' });
    expect(buildTemplateInputs(template, {}, {}, {}, {})).toEqual({ brand_logo: '', locked: '' });
  });

  it('leaves plain image elements alone', () => {
    const template: any = { basePdf: BLANK_A4, schemas: [[brandLogo({ name: 'pic', dculusBrand: undefined, content: 'data:image/png;base64,BBBB' })]] };
    expect(buildTemplateInputs(template, {}, {}, {}, { logo: 'data:image/png;base64,AAAA' }).pic).toBe('data:image/png;base64,BBBB');
  });

  it('strips display content and read-only/required flags from brand elements before generation', () => {
    const template: any = { basePdf: BLANK_A4, schemas: [[brandLogo({ readOnly: true, required: true }), textSchema('t', 'Hi')]] };
    const prepared: any = prepareBrandElements(template);
    expect(prepared.schemas[0][0]).toMatchObject({ content: '', readOnly: false, required: false, dculusBrand: 'logo' });
    expect(prepared.schemas[0][1]).toBe(template.schemas[0][1]);
    const plain: any = { basePdf: BLANK_A4, schemas: [[textSchema('t', 'Hi')]] };
    expect(prepareBrandElements(plain)).toBe(plain);
  });

  it('downloads nothing when the template has no brand element or the form has no logo', async () => {
    _resetBrandLogoCacheForTesting();
    const mocked = vi.mocked(downloadFileBuffer);
    mocked.mockClear();
    expect(await resolveBrandImages({ basePdf: BLANK_A4, schemas: [[textSchema('t', 'x')]] } as any, formWithLogo(LOGO_KEY))).toEqual({});
    expect(await resolveBrandImages({ basePdf: BLANK_A4, schemas: [[brandLogo()]] } as any, formWithLogo())).toEqual({});
    expect(mocked).not.toHaveBeenCalled();
  });

  it('converts the logo to a PNG data URL and caches it per key', async () => {
    _resetBrandLogoCacheForTesting();
    const mocked = vi.mocked(downloadFileBuffer);
    mocked.mockClear();
    mocked.mockResolvedValueOnce(await webpLogo());
    const template: any = { basePdf: BLANK_A4, schemas: [[brandLogo()]] };

    const first = await resolveBrandImages(template, formWithLogo(LOGO_KEY));
    expect(first.logo).toMatch(/^data:image\/png;base64,/);
    const png = Buffer.from(first.logo.split(',')[1], 'base64');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect((await sharp(png).metadata()).width).toBe(64);

    expect(await loadBrandLogoDataUrl(LOGO_KEY)).toBe(first.logo);
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked).toHaveBeenCalledWith(LOGO_KEY);
  });

  it('skips an unreadable or non-image logo instead of failing', async () => {
    _resetBrandLogoCacheForTesting();
    const mocked = vi.mocked(downloadFileBuffer);
    const template: any = { basePdf: BLANK_A4, schemas: [[brandLogo()]] };
    mocked.mockRejectedValueOnce(new Error('NoSuchKey'));
    expect(await resolveBrandImages(template, formWithLogo(LOGO_KEY))).toEqual({});
    _resetBrandLogoCacheForTesting();
    mocked.mockResolvedValueOnce(Buffer.from('not an image'));
    expect(await resolveBrandImages(template, formWithLogo(LOGO_KEY))).toEqual({});
  });

  it('generates a PDF with the logo, and still generates when the form has none', async () => {
    _resetBrandLogoCacheForTesting();
    const mocked = vi.mocked(downloadFileBuffer);
    mocked.mockResolvedValueOnce(await webpLogo());
    const storedTemplate = {
      basePdf: BLANK_A4,
      schemas: [[brandLogo({ readOnly: true, required: true }), textSchema('name', 'Name', { dculusFieldId: 'f-name' })]],
    };
    const responseData = { 'f-name': 'Alice' };

    const withLogo = await generatePdfForResponse({ storedTemplate, fileKey: null, deserializedSchema: formWithLogo(LOGO_KEY), responseData });
    const withoutLogo = await generatePdfForResponse({ storedTemplate, fileKey: null, deserializedSchema: formWithLogo(), responseData });

    expect(withLogo.subarray(0, 5).toString()).toBe('%PDF-');
    expect(withoutLogo.subarray(0, 5).toString()).toBe('%PDF-');
    expect(withLogo.toString('latin1')).toContain('/Subtype /Image');
    expect(withoutLogo.toString('latin1')).not.toContain('/Subtype /Image');
  }, 30000);
});

describe('layerSchemasForRender', () => {
  it('draws images and shapes first so text placed under them stays visible', () => {
    const template: any = {
      basePdf: { width: 210, height: 297, padding: [0, 0, 0, 0] },
      schemas: [
        [
          { name: 'email', type: 'text' },
          { name: 'photo', type: 'image' },
          { name: 'box', type: 'rectangle' },
          { name: 'title', type: 'text' },
        ],
        [],
      ],
    };
    const layered = layerSchemasForRender(template);
    expect(layered.schemas[0].map((s: any) => s.name)).toEqual(['photo', 'box', 'email', 'title']);
    expect(layered.schemas[1]).toEqual([]);
    expect(template.schemas[0][0].name).toBe('email'); // input untouched
  });
});
