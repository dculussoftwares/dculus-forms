import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FieldType } from '@dculus/types';

vi.mock('../../../repositories/index.js', () => ({ formRepository: { findUnique: vi.fn() } }));
vi.mock('../../../services/hocuspocus.js', () => ({ getFormSchemaFromHocuspocus: vi.fn() }));
vi.mock('../../../services/fieldAnalytics/base.js', async () => {
  const actual = await vi.importActual<typeof import('../../../services/fieldAnalytics/base.js')>(
    '../../../services/fieldAnalytics/base.js'
  );
  return { ...actual, getFormResponses: vi.fn() };
});
vi.mock('../../../services/responseFiles/responseFileCatalog.js', () => ({
  isResponseFileKeyForForm: vi.fn(() => true),
  loadFileRecords: vi.fn(async () => new Map()),
  fileNameFromKey: (key: string) => key.split('/').pop() ?? key,
}));
vi.mock('../formSharing.js', () => ({ checkFormAccess: vi.fn(), PermissionLevel: { VIEWER: 'VIEWER' } }));
vi.mock('../../../services/formService.js', () => ({ getFormById: vi.fn() }));
vi.mock('../../../lib/logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));

import { formRepository } from '../../../repositories/index.js';
import { getFormSchemaFromHocuspocus } from '../../../services/hocuspocus.js';
import { getFormResponses } from '../../../services/fieldAnalytics/base.js';
import { getFieldAnalytics, getAllFieldsAnalytics } from '../../../services/fieldAnalytics/index.js';
import { ANALYTICS_SUPPORTED_FIELD_TYPES } from '../../../services/fieldAnalytics/fieldConfig.js';
import { transformAnalyticsToGraphQL } from '../fieldAnalytics.js';

const sample: Record<string, unknown> = {
  [FieldType.TEXT_INPUT_FIELD]: 'hello world',
  [FieldType.TEXT_AREA_FIELD]: 'longer text here',
  [FieldType.NUMBER_FIELD]: 4,
  [FieldType.RATING_FIELD]: 3,
  [FieldType.SELECT_FIELD]: 'A',
  [FieldType.RADIO_FIELD]: 'A',
  [FieldType.CHECKBOX_FIELD]: ['A', 'B'],
  [FieldType.DATE_FIELD]: '2024-02-03',
  [FieldType.EMAIL_FIELD]: 'a@b.com',
  [FieldType.PHONE_NUMBER_FIELD]: '+919876543210',
  [FieldType.URL_FIELD]: 'https://example.com',
  [FieldType.TIME_FIELD]: '09:30',
  [FieldType.YES_NO_FIELD]: 'yes',
  [FieldType.SLIDER_FIELD]: 7,
  [FieldType.IMAGE_CHOICE_FIELD]: ['A'],
  [FieldType.SIGNATURE_FIELD]: ['files/sig.png'],
  [FieldType.MATRIX_FIELD]: { r1: 'c1' },
  [FieldType.ADDRESS_FIELD]: { country: 'USA', city: 'NYC' },
  [FieldType.RANKING_FIELD]: ['A', 'B'],
  [FieldType.HIDDEN_FIELD]: 'utm=1',
  [FieldType.FILE_UPLOAD_FIELD]: ['f/a.pdf'],
};

const responsesFor = (type: string, empty: boolean) =>
  empty
    ? []
    : [{ responseId: 'r1', data: { f1: sample[type] }, submittedAt: new Date('2024-02-03T00:00:00Z') }];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('every analytics-enabled field type', () => {
  const types = Array.from(ANALYTICS_SUPPORTED_FIELD_TYPES);

  it('has a sample for each type (keeps this table complete)', () => {
    expect(types.sort()).toEqual(Object.keys(sample).sort());
  });

  it.each(Array.from(ANALYTICS_SUPPORTED_FIELD_TYPES))('%s flows through dispatcher and GraphQL transform (1 and 0 responses)', async (type) => {
    for (const empty of [false, true]) {
      vi.mocked(getFormResponses).mockResolvedValue(responsesFor(type, empty) as any);
      const result = await getFieldAnalytics('form', 'f1', type as FieldType, 'Label');
      expect(result.fieldType).toBe(type);
      const gql = transformAnalyticsToGraphQL(result);
      const present = Object.entries(gql).filter(([k, v]) => k.endsWith('Analytics') && v !== null);
      expect(present).toHaveLength(1);
      // Nothing may serialise to NaN / invalid dates
      expect(JSON.stringify(gql)).not.toMatch(/NaN|Invalid/);
      expect(Number.isFinite(gql.responseRate)).toBe(true);
    }
  });
});

describe('getAllFieldsAnalytics resilience', () => {
  it('skips unknown, legacy, deleted and layout fields, loads responses once', async () => {
    vi.mocked(formRepository.findUnique).mockResolvedValue({ formSchema: {} } as any);
    vi.mocked(getFormSchemaFromHocuspocus).mockResolvedValue({
      pages: [
        {
          fields: [
            { id: 'a', type: FieldType.TEXT_INPUT_FIELD, label: 'Name' },
            { id: 'b', type: 'text', label: 'Legacy' },
            { id: 'c', type: 'brand_new_field', label: 'Future' },
            { id: 'd', type: FieldType.TEXT_INPUT_FIELD, label: 'Gone', deleted: true },
            { id: 'e', type: FieldType.GRID_FIELD, label: 'Grid' },
            { id: 'f', type: FieldType.NUMBER_FIELD, label: 'Age' },
          ],
        },
      ],
    } as any);
    vi.mocked(getFormResponses).mockResolvedValue([
      { responseId: 'r1', data: { a: 'x', f: 3 }, submittedAt: new Date() },
    ] as any);

    const result = await getAllFieldsAnalytics('form');
    expect(result.fields.map((f) => f.fieldId)).toEqual(['a', 'f']);
    expect(getFormResponses).toHaveBeenCalledTimes(1);
  });
});
