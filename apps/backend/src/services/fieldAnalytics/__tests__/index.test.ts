import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FieldType } from '@dculus/types';

vi.mock('../../../repositories/index.js', () => ({
  formRepository: { findUnique: vi.fn() },
}));

vi.mock('../../hocuspocus.js', () => ({
  getFormSchemaFromHocuspocus: vi.fn(),
}));

vi.mock('../base.js', () => ({
  getFormResponses: vi.fn(),
  extractFieldValues: vi.fn(),
}));

vi.mock('../textFieldAnalytics.js', () => ({
  processTextFieldAnalytics: vi.fn(),
}));

vi.mock('../numberFieldAnalytics.js', () => ({
  processNumberFieldAnalytics: vi.fn(),
}));

vi.mock('../ratingFieldAnalytics.js', () => ({
  processRatingFieldAnalytics: vi.fn(),
}));

vi.mock('../selectionFieldAnalytics.js', () => ({
  processSelectionFieldAnalytics: vi.fn(),
}));

vi.mock('../checkboxFieldAnalytics.js', () => ({
  processCheckboxFieldAnalytics: vi.fn(),
}));

vi.mock('../dateFieldAnalytics.js', () => ({
  processDateFieldAnalytics: vi.fn(),
}));

vi.mock('../emailFieldAnalytics.js', () => ({
  processEmailFieldAnalytics: vi.fn(),
}));

vi.mock('../timeFieldAnalytics.js', () => ({
  processTimeFieldAnalytics: vi.fn(),
}));

vi.mock('../yesNoFieldAnalytics.js', () => ({
  processYesNoFieldAnalytics: vi.fn(),
}));

vi.mock('../matrixFieldAnalytics.js', () => ({
  processMatrixFieldAnalytics: vi.fn(),
}));

vi.mock('../signatureFieldAnalytics.js', () => ({
  processSignatureFieldAnalytics: vi.fn(),
}));

vi.mock('../addressFieldAnalytics.js', () => ({
  processAddressFieldAnalytics: vi.fn(),
}));

vi.mock('../rankingFieldAnalytics.js', () => ({
  processRankingFieldAnalytics: vi.fn(),
}));

vi.mock('../../responseFiles/responseFileCatalog.js', () => ({
  isResponseFileKeyForForm: vi.fn((key: unknown, formId: string) =>
    typeof key === 'string' && key.startsWith(`files/form-response/${formId}/`)
  ),
  loadFileRecords: vi.fn(async () => new Map()),
  fileNameFromKey: (key: string) => key.split('/').pop() ?? key,
}));

import { formRepository } from '../../../repositories/index.js';
import { getFormSchemaFromHocuspocus } from '../../hocuspocus.js';
import { getFormResponses, extractFieldValues } from '../base.js';
import { processTextFieldAnalytics } from '../textFieldAnalytics.js';
import { processNumberFieldAnalytics } from '../numberFieldAnalytics.js';
import { processRatingFieldAnalytics } from '../ratingFieldAnalytics.js';
import { processSelectionFieldAnalytics } from '../selectionFieldAnalytics.js';
import { processCheckboxFieldAnalytics } from '../checkboxFieldAnalytics.js';
import { processDateFieldAnalytics } from '../dateFieldAnalytics.js';
import { processEmailFieldAnalytics } from '../emailFieldAnalytics.js';
import { processTimeFieldAnalytics } from '../timeFieldAnalytics.js';
import { processYesNoFieldAnalytics } from '../yesNoFieldAnalytics.js';
import { processMatrixFieldAnalytics } from '../matrixFieldAnalytics.js';
import { processSignatureFieldAnalytics } from '../signatureFieldAnalytics.js';
import { processAddressFieldAnalytics } from '../addressFieldAnalytics.js';
import { processRankingFieldAnalytics } from '../rankingFieldAnalytics.js';
import { loadFileRecords } from '../../responseFiles/responseFileCatalog.js';
import { getFieldAnalytics, getAllFieldsAnalytics, countHiddenByLogic } from '../index.js';

const mockResponses = [{ responseId: 'r1', data: {}, submittedAt: new Date() }];
const mockFieldResponses = [{ value: 'hello', submittedAt: new Date(), responseId: 'r1' }];

const baseResult = {
  fieldId: 'f1',
  fieldLabel: 'Field',
  totalResponses: 1,
  responseRate: 100,
  lastUpdated: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getFormResponses).mockResolvedValue(mockResponses as any);
  vi.mocked(extractFieldValues).mockReturnValue(mockFieldResponses as any);
});

describe('getFieldAnalytics', () => {
  it('routes TEXT_INPUT_FIELD to processTextFieldAnalytics', async () => {
    vi.mocked(processTextFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.TEXT_INPUT_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.TEXT_INPUT_FIELD, 'Field');

    expect(processTextFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Field', 1);
    expect(result.fieldType).toBe(FieldType.TEXT_INPUT_FIELD);
  });

  it('routes TEXT_AREA_FIELD to processTextFieldAnalytics and overrides fieldType', async () => {
    vi.mocked(processTextFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.TEXT_INPUT_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.TEXT_AREA_FIELD, 'Field');

    expect(processTextFieldAnalytics).toHaveBeenCalled();
    expect(result.fieldType).toBe(FieldType.TEXT_AREA_FIELD);
  });

  it('routes HIDDEN_FIELD to processTextFieldAnalytics and overrides fieldType', async () => {
    vi.mocked(processTextFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.TEXT_INPUT_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.HIDDEN_FIELD, 'Source');

    expect(processTextFieldAnalytics).toHaveBeenCalled();
    expect(result.fieldType).toBe(FieldType.HIDDEN_FIELD);
  });

  it('routes URL_FIELD to processTextFieldAnalytics and overrides fieldType', async () => {
    vi.mocked(processTextFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.TEXT_INPUT_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.URL_FIELD, 'Website');

    expect(processTextFieldAnalytics).toHaveBeenCalled();
    expect(result.fieldType).toBe(FieldType.URL_FIELD);
  });

  it('routes SLIDER_FIELD to processNumberFieldAnalytics and overrides fieldType', async () => {
    vi.mocked(processNumberFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.NUMBER_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.SLIDER_FIELD, 'Level');

    expect(processNumberFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Level', 1);
    expect(result.fieldType).toBe(FieldType.SLIDER_FIELD);
  });

  it('routes IMAGE_CHOICE_FIELD to processCheckboxFieldAnalytics and overrides fieldType', async () => {
    vi.mocked(processCheckboxFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.CHECKBOX_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.IMAGE_CHOICE_FIELD, 'Pick');

    expect(processCheckboxFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Pick', 1);
    expect(result.fieldType).toBe(FieldType.IMAGE_CHOICE_FIELD);
  });

  it('routes TIME_FIELD to processTimeFieldAnalytics', async () => {
    vi.mocked(processTimeFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.TIME_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.TIME_FIELD, 'Pick up');

    expect(processTimeFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Pick up', 1);
    expect(result.fieldType).toBe(FieldType.TIME_FIELD);
  });

  it('routes SIGNATURE_FIELD to processSignatureFieldAnalytics', async () => {
    vi.mocked(processSignatureFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.SIGNATURE_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.SIGNATURE_FIELD, 'Sign');

    expect(processSignatureFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Sign', 1);
    expect(result.fieldType).toBe(FieldType.SIGNATURE_FIELD);
  });

  it('routes MATRIX_FIELD to processMatrixFieldAnalytics with its rows and columns', async () => {
    vi.mocked(processMatrixFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.MATRIX_FIELD } as any);
    const matrixConfig = { rows: [{ id: 'r1', label: 'A' }], columns: [{ id: 'c1', label: 'X' }, { id: 'c2', label: 'Y' }] };

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.MATRIX_FIELD, 'Rate', undefined, undefined, undefined, matrixConfig);

    expect(processMatrixFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Rate', 1, matrixConfig);
    expect(result.fieldType).toBe(FieldType.MATRIX_FIELD);
  });

  it('routes YES_NO_FIELD to processYesNoFieldAnalytics with the field labels', async () => {
    vi.mocked(processYesNoFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.YES_NO_FIELD } as any);
    const yesNoConfig = { yesLabel: 'Agree', noLabel: 'Disagree' };

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.YES_NO_FIELD, 'Consent', undefined, undefined, yesNoConfig);

    expect(processYesNoFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Consent', 1, yesNoConfig);
    expect(result.fieldType).toBe(FieldType.YES_NO_FIELD);
  });

  it('routes ADDRESS_FIELD to processAddressFieldAnalytics', async () => {
    vi.mocked(processAddressFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.ADDRESS_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.ADDRESS_FIELD, 'Home');

    expect(processAddressFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Home', 1);
    expect(result.fieldType).toBe(FieldType.ADDRESS_FIELD);
  });

  it('routes RANKING_FIELD to processRankingFieldAnalytics', async () => {
    vi.mocked(processRankingFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.RANKING_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.RANKING_FIELD, 'Priorities');

    expect(processRankingFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Priorities', 1);
    expect(result.fieldType).toBe(FieldType.RANKING_FIELD);
  });

  it('routes NUMBER_FIELD to processNumberFieldAnalytics', async () => {
    vi.mocked(processNumberFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.NUMBER_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.NUMBER_FIELD, 'Field');

    expect(processNumberFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Field', 1);
    expect(result.fieldType).toBe(FieldType.NUMBER_FIELD);
  });

  it('routes RATING_FIELD to processRatingFieldAnalytics with the field config', async () => {
    vi.mocked(processRatingFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.RATING_FIELD } as any);
    const ratingConfig = { ratingStyle: 'scale', minValue: 0, maxValue: 10 };

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.RATING_FIELD, 'Field', undefined, ratingConfig);

    expect(processRatingFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Field', 1, ratingConfig);
    expect(result.fieldType).toBe(FieldType.RATING_FIELD);
  });

  it('routes SELECT_FIELD to processSelectionFieldAnalytics', async () => {
    vi.mocked(processSelectionFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.SELECT_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.SELECT_FIELD, 'Field');

    expect(processSelectionFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Field', 1);
    expect(result.fieldType).toBe(FieldType.SELECT_FIELD);
  });

  it('routes RADIO_FIELD to processSelectionFieldAnalytics and overrides fieldType', async () => {
    vi.mocked(processSelectionFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.SELECT_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.RADIO_FIELD, 'Field');

    expect(processSelectionFieldAnalytics).toHaveBeenCalled();
    expect(result.fieldType).toBe(FieldType.RADIO_FIELD);
  });

  it('routes CHECKBOX_FIELD to processCheckboxFieldAnalytics', async () => {
    vi.mocked(processCheckboxFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.CHECKBOX_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.CHECKBOX_FIELD, 'Field');

    expect(processCheckboxFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Field', 1);
    expect(result.fieldType).toBe(FieldType.CHECKBOX_FIELD);
  });

  it('routes DATE_FIELD to processDateFieldAnalytics', async () => {
    vi.mocked(processDateFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.DATE_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.DATE_FIELD, 'Field');

    expect(processDateFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Field', 1);
    expect(result.fieldType).toBe(FieldType.DATE_FIELD);
  });

  it('routes EMAIL_FIELD to processEmailFieldAnalytics', async () => {
    vi.mocked(processEmailFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.EMAIL_FIELD } as any);

    const result = await getFieldAnalytics('form-1', 'f1', FieldType.EMAIL_FIELD, 'Field');

    expect(processEmailFieldAnalytics).toHaveBeenCalledWith(mockFieldResponses, 'f1', 'Field', 1);
    expect(result.fieldType).toBe(FieldType.EMAIL_FIELD);
  });

  it('throws for unsupported field type', async () => {
    await expect(
      getFieldAnalytics('form-1', 'f1', 'UNSUPPORTED_TYPE' as FieldType, 'Field')
    ).rejects.toThrow('Unsupported field type: UNSUPPORTED_TYPE');
  });

  describe('FILE_UPLOAD_FIELD', () => {
    it('calculates extension distribution from R2 keys', async () => {
      vi.mocked(extractFieldValues).mockReturnValue([
        { value: ['files/form-response/form-1/doc.pdf', 'files/form-response/form-1/photo.png'], submittedAt: new Date(), responseId: 'r1' },
        { value: ['files/form-response/form-1/report.pdf'], submittedAt: new Date(), responseId: 'r2' },
        { value: [], submittedAt: new Date(), responseId: 'r3' },
      ] as any);

      const result = await getFieldAnalytics('form-1', 'f1', FieldType.FILE_UPLOAD_FIELD, 'Upload');

      expect(result.fieldType).toBe(FieldType.FILE_UPLOAD_FIELD);
      const r = result as any;
      expect(r.totalFilesUploaded).toBe(3);
      expect(r.responsesWithFiles).toBe(2);
      expect(r.responsesWithoutFiles).toBe(1);
      const pdfEntry = r.extensionDistribution.find((e: any) => e.extension === 'pdf');
      expect(pdfEntry?.count).toBe(2);
    });

    it('assigns "unknown" extension for keys without a dot', async () => {
      vi.mocked(extractFieldValues).mockReturnValue([
        { value: ['files/form-response/form-1/nodot'], submittedAt: new Date(), responseId: 'r1' },
      ] as any);

      const result = await getFieldAnalytics('form-1', 'f1', FieldType.FILE_UPLOAD_FIELD, 'Upload');

      const r = result as any;
      const unknownEntry = r.extensionDistribution.find((e: any) => e.extension === 'unknown');
      expect(unknownEntry?.count).toBe(1);
    });

    it('only looks up storage metadata for keys under the form prefix', async () => {
      const ownKey = 'files/form-response/form-1/1700000000000-11111111-1111-1111-1111-111111111111-cv.pdf';
      vi.mocked(extractFieldValues).mockReturnValue([
        { value: [ownKey, 'files/form-response/other-form/x.pdf'], submittedAt: new Date(), responseId: 'r1' },
      ] as any);

      const result = await getFieldAnalytics('form-1', 'f1', FieldType.FILE_UPLOAD_FIELD, 'Upload');

      expect(loadFileRecords).toHaveBeenCalledWith('form-1', [ownKey]);
      // Foreign keys are also left out of the counts and the recent uploads list
      expect((result as any).totalFilesUploaded).toBe(1);
      expect((result as any).recentFiles.map((f: any) => f.key)).toEqual([ownKey]);
    });

    it('returns zero counts when there are no file responses', async () => {
      vi.mocked(extractFieldValues).mockReturnValue([]);
      vi.mocked(getFormResponses).mockResolvedValue([]);

      const result = await getFieldAnalytics('form-1', 'f1', FieldType.FILE_UPLOAD_FIELD, 'Upload');

      const r = result as any;
      expect(r.totalFilesUploaded).toBe(0);
      expect(r.averageFilesPerResponse).toBe(0);
      expect(r.extensionDistribution).toHaveLength(0);
    });
  });
});

describe('getAllFieldsAnalytics', () => {
  const formSchema = {
    pages: [
      {
        fields: [
          { id: 'f1', type: FieldType.TEXT_INPUT_FIELD, label: 'Name' },
          { id: 'f2', type: FieldType.EMAIL_FIELD, label: 'Email' },
          { id: 'f3', type: FieldType.RICH_TEXT_FIELD, label: 'Content' }, // excluded
        ],
      },
    ],
  };

  beforeEach(() => {
    vi.mocked(processTextFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.TEXT_INPUT_FIELD } as any);
    vi.mocked(processEmailFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.EMAIL_FIELD } as any);
  });

  it('throws when the form does not exist', async () => {
    vi.mocked(formRepository.findUnique).mockResolvedValue(null);

    await expect(getAllFieldsAnalytics('missing-form')).rejects.toThrow('Form not found: missing-form');
  });

  it('uses YJS schema when available', async () => {
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema: {} } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(formSchema as any);

    const result = await getAllFieldsAnalytics('form-1');

    expect(getFormSchemaFromHocuspocus).toHaveBeenCalledWith('form-1');
    // Only TEXT_INPUT and EMAIL are fillable; RICH_TEXT is excluded
    expect(result.fields).toHaveLength(2);
  });

  it('falls back to DB schema when YJS returns null', async () => {
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(null);

    const result = await getAllFieldsAnalytics('form-1');

    expect(result.fields).toHaveLength(2);
  });

  it('returns empty fields when DB schema is empty and YJS is null', async () => {
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema: {} } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(null);

    const result = await getAllFieldsAnalytics('form-1');

    expect(result.fields).toHaveLength(0);
    expect(result.totalResponses).toBe(0);
  });

  it('excludes non-fillable field types', async () => {
    const schemaWithNonFillable = {
      pages: [{
        fields: [
          { id: 'f1', type: FieldType.TEXT_INPUT_FIELD, label: 'Text' },
          { id: 'f2', type: FieldType.RICH_TEXT_FIELD, label: 'Rich' },
          { id: 'f3', type: FieldType.FORM_FIELD, label: 'Form' },
          { id: 'f4', type: FieldType.FILLABLE_FORM_FIELD, label: 'Fillable' },
          { id: 'f5', type: FieldType.NON_FILLABLE_FORM_FIELD, label: 'NonFillable' },
        ],
      }],
    };
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema: schemaWithNonFillable } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(null);

    const result = await getAllFieldsAnalytics('form-1');

    expect(result.fields).toHaveLength(1);
    expect((result.fields[0] as any).fieldType).toBe(FieldType.TEXT_INPUT_FIELD);
  });

  it('passes a rating field its own style and range', async () => {
    vi.mocked(processRatingFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.RATING_FIELD } as any);
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema: {} } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue({
      pages: [
        {
          fields: [
            { id: 'f9', type: FieldType.RATING_FIELD, label: 'NPS', ratingStyle: 'scale', minValue: 0, maxValue: 10 },
          ],
        },
      ],
    } as any);

    const result = await getAllFieldsAnalytics('form-1');

    expect(result.fields).toHaveLength(1);
    expect(processRatingFieldAnalytics).toHaveBeenCalledWith(
      mockFieldResponses,
      'f9',
      'NPS',
      1,
      { ratingStyle: 'scale', minValue: 0, maxValue: 10 }
    );
  });

  it('passes a yes/no field its own labels', async () => {
    vi.mocked(processYesNoFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.YES_NO_FIELD } as any);
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema: {} } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue({
      pages: [
        {
          fields: [
            { id: 'y1', type: FieldType.YES_NO_FIELD, label: 'Consent', yesLabel: 'Agree', noLabel: 'Disagree' },
            { id: 't1', type: FieldType.TIME_FIELD, label: 'Time' },
            { id: 'u1', type: FieldType.URL_FIELD, label: 'Site' },
          ],
        },
      ],
    } as any);
    vi.mocked(processTimeFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.TIME_FIELD } as any);
    vi.mocked(processTextFieldAnalytics).mockReturnValue({ ...baseResult, fieldType: FieldType.TEXT_INPUT_FIELD } as any);

    const result = await getAllFieldsAnalytics('form-1');

    expect(result.fields).toHaveLength(3);
    expect(processYesNoFieldAnalytics).toHaveBeenCalledWith(
      mockFieldResponses,
      'y1',
      'Consent',
      1,
      { yesLabel: 'Agree', noLabel: 'Disagree' }
    );
  });

  it('skips a grid layout field instead of failing the whole page', async () => {
    const schemaWithGrid = {
      pages: [{
        fields: [
          { id: 'g1', type: FieldType.GRID_FIELD, columnWidths: [50, 50] },
          { id: 'f1', type: FieldType.TEXT_INPUT_FIELD, label: 'Text', gridId: 'g1', gridColumn: 0 },
          { id: 'f2', type: FieldType.EMAIL_FIELD, label: 'Email', gridId: 'g1', gridColumn: 1 },
        ],
      }],
    };
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema: schemaWithGrid } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(null);

    const result = await getAllFieldsAnalytics('form-1');

    expect(result.fields.map((f: any) => f.fieldType)).toEqual([
      FieldType.TEXT_INPUT_FIELD,
      FieldType.EMAIL_FIELD,
    ]);
  });

  it('uses field id as label when field.label is missing', async () => {
    const schemaNoLabel = {
      pages: [{ fields: [{ id: 'f-no-label', type: FieldType.TEXT_INPUT_FIELD }] }],
    };
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema: schemaNoLabel } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(null);

    await getAllFieldsAnalytics('form-1');

    expect(processTextFieldAnalytics).toHaveBeenCalledWith(
      expect.anything(),
      'f-no-label',
      'Field f-no-label',
      expect.any(Number)
    );
  });

  it('returns the total response count', async () => {
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue(null);
    vi.mocked(getFormResponses).mockResolvedValue([mockResponses[0], mockResponses[0]] as any);

    const result = await getAllFieldsAnalytics('form-1');

    expect(result.totalResponses).toBe(2);
    expect(result.formId).toBe('form-1');
  });
});


describe('countHiddenByLogic', () => {
  const schema = {
    pages: [
      {
        id: 'p1',
        title: 'P',
        order: 0,
        fields: [
          { id: 'color', type: 'radio_field', label: 'Color', options: ['Red', 'Blue'] },
          { id: 'why', type: 'text_input_field', label: 'Why' },
        ],
      },
    ],
    layout: {},
    isShuffleEnabled: false,
    conditions: [
      {
        id: 'r1',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'color', operator: 'equals', value: 'Red' }],
        actions: [{ type: 'showField', fieldIds: ['why'] }],
      },
    ],
  };
  const row = (id: string, data: Record<string, unknown>) => ({ responseId: id, data, submittedAt: new Date() });

  it('counts the submissions whose logic hid a question', () => {
    const counts = countHiddenByLogic(schema, [row('a', { color: 'Red', why: 'x' }), row('b', { color: 'Blue' }), row('c', {})]);
    expect(counts.get('why')).toBe(2);
    expect(counts.get('color')).toBeUndefined();
  });

  it('counts nothing for a form without rules', () => {
    expect(countHiddenByLogic({ ...schema, conditions: [] }, [row('a', {})]).size).toBe(0);
  });
});
