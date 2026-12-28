import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  generateExportFile,
  generateExcelFilename,
  generateCsvFilename,
  MAX_ORPHAN_EXPORT_COLUMNS,
  type QuizGradeExportRow,
} from '../unifiedExportService.js';
import {
  FormSchema,
  FieldType,
  ThemeType,
  SpacingType,
  PageModeType,
  DEFAULT_THANK_YOU_CONTENT,
  RadioField,
  FillableFormFieldValidation,
  type FieldGrading,
  type QuestionGradeResult,
} from '@dculus/types';
// Exposed by the exceljs mock above so tests can inspect exactly what was
// written to the workbook (see `__mockWorkbooks`).
import * as ExcelJSMock from 'exceljs';
const getLastWorkbook = () => (ExcelJSMock as any).__mockWorkbooks.at(-1);

// Mock dependencies
// `__mockWorkbooks` records every constructed workbook so tests can inspect
// the exact header/row arrays passed to `worksheet.addRow` — needed for the
// "byte-identical" acceptance test, which must assert on the generated
// workbook rather than a buffer-size summary.
vi.mock('exceljs', () => {
  const mockWorkbooks: any[] = [];

  // Create a mock class for Workbook
  class MockWorkbook {
    worksheets: any[] = [];

    constructor() {
      mockWorkbooks.push(this);
    }

    addWorksheet(name: string) {
      const mockWorksheet = {
        name,
        columns: [] as any[],
        addRow: vi.fn().mockReturnValue({
          font: {},
          eachCell: vi.fn((callback: (cell: any) => void) => {
            callback({ fill: {} });
          }),
        }),
      };
      this.worksheets.push(mockWorksheet);
      return mockWorksheet;
    }

    xlsx = {
      writeBuffer: vi.fn().mockResolvedValue(Buffer.from('excel data')),
    };
  }

  return {
    default: {
      Workbook: MockWorkbook,
    },
    __mockWorkbooks: mockWorkbooks,
  };
});
vi.mock('../plugins/exportRegistry.js', () => ({
  getPluginTypesWithData: vi.fn(() => ['quiz-grading']),
  getPluginExport: vi.fn((type) => {
    if (type === 'quiz-grading') {
      return {
        getColumns: () => ['Quiz Score', 'Quiz Percentage', 'Quiz Status', 'Quiz Pass Threshold'],
        getValues: (metadata: any) => {
          if (!metadata) return ['', '', '', ''];
          const scoreText = `${metadata.quizScore}/${metadata.totalMarks}`;
          const percentage = metadata.percentage.toFixed(1);
          const passThreshold = metadata.passThreshold ?? 60;
          const status = metadata.percentage >= passThreshold ? 'Pass' : 'Fail';
          const thresholdText = `${passThreshold}%`;
          return [scoreText, percentage, status, thresholdText];
        },
      };
    }
    return null;
  }),
}));

describe('Unified Export Service', () => {
  const mockFormSchema: FormSchema = {
    pages: [
      {
        id: 'page-1',
        title: 'Page 1',
        order: 0,
        fields: [
          {
            id: 'field-1',
            type: FieldType.TEXT_INPUT_FIELD,
            label: 'Name',
            defaultValue: '',
            prefix: '',
            hint: '',
            validation: { required: true, type: FieldType.TEXT_INPUT_FIELD },
          } as any,
          {
            id: 'field-2',
            type: FieldType.EMAIL_FIELD,
            label: 'Email',
            defaultValue: '',
            prefix: '',
            hint: '',
            validation: { required: true, type: FieldType.EMAIL_FIELD },
          } as any,
        ],
      },
    ],
    layout: {
      theme: ThemeType.LIGHT,
      textColor: '#000000',
      spacing: SpacingType.NORMAL,
      code: 'L1' as const,
      content: '',
      thankYouContent: DEFAULT_THANK_YOU_CONTENT,
      customBackGroundColor: '#ffffff',
      backgroundImageKey: '',
      pageMode: PageModeType.MULTIPAGE,
    },
    isShuffleEnabled: false,
  };

  const mockResponses = [
    {
      id: 'resp-1',
      data: {
        'field-1': 'John Doe',
        'field-2': 'john@example.com',
      },
      submittedAt: 1704067200000,
      metadata: {
        'quiz-grading': {
          quizScore: 8,
          totalMarks: 10,
          percentage: 80,
          result: 'PASS',
        },
      },
    },
    {
      id: 'resp-2',
      data: {
        'field-1': 'Jane Smith',
        'field-2': 'jane@example.com',
      },
      submittedAt: '1706745600000',
      metadata: {},
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    (ExcelJSMock as any).__mockWorkbooks.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('generateExportFile - Excel', () => {
    it('should generate Excel file with correct format', async () => {
      const result = await generateExportFile({
        formTitle: 'Contact Form',
        responses: mockResponses as any,
        formSchema: mockFormSchema,
        format: 'excel',
      });

      expect(result.contentType).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(result.filename).toContain('Contact_Form_responses_');
      expect(result.filename).toMatch(/\.xlsx$/);
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should generate buffer from ExcelJS workbook', async () => {
      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: mockResponses as any,
        formSchema: mockFormSchema,
        format: 'excel',
      });

      expect(result.buffer).toBeInstanceOf(Buffer);
      expect(result.buffer.length).toBeGreaterThan(0);
    });

    it('should handle array values in fields', async () => {
      const responsesWithArray = [
        {
          id: 'resp-1',
          data: {
            'field-1': ['option1', 'option2'],
          },
          submittedAt: 1704067200000,
          metadata: {},
        },
      ];

      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: responsesWithArray as any,
        formSchema: mockFormSchema,
        format: 'excel',
      });

      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should handle empty form schema by extracting field info from responses', async () => {
      const emptySchema: FormSchema = {
        pages: [],
        layout: mockFormSchema.layout,
        isShuffleEnabled: false,
      };

      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: mockResponses as any,
        formSchema: emptySchema,
        format: 'excel',
      });

      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should handle empty responses', async () => {
      const result = await generateExportFile({
        formTitle: 'Empty Form',
        responses: [],
        formSchema: mockFormSchema,
        format: 'excel',
      });

      expect(result.buffer).toBeInstanceOf(Buffer);
    });
  });

  describe('generateExportFile - CSV', () => {
    it('neutralizes spreadsheet formulas in answers, emails and tags but keeps numbers intact', async () => {
      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: [
          {
            id: 'resp-1',
            data: { 'field-1': '=HYPERLINK("http://evil.test","x")', 'field-2': '@SUM(A1)' },
            submittedAt: 1704067200000,
            metadata: {},
            respondentEmail: '+cmd@evil.test',
            tags: [{ name: '-2+3' }],
          },
          { id: 'resp-2', data: { 'field-1': '-42', 'field-2': '\tTAB' }, submittedAt: 1704067200000, metadata: {} },
        ] as any,
        formSchema: mockFormSchema,
        format: 'csv',
        includeRespondentEmail: true,
      } as any);

      const csv = result.buffer.toString('utf-8');
      expect(csv).toContain('"\'=HYPERLINK(""http://evil.test"",""x"")"');
      expect(csv).toContain("'@SUM(A1)");
      expect(csv).toContain("'+cmd@evil.test");
      expect(csv).toContain("'-2+3");
      expect(csv).toContain("'\tTAB");
      expect(csv).toContain(',-42,');
      expect(csv.split('\n')[1].startsWith('resp-1,')).toBe(true);
    });

    it('caps unknown response keys at one bounded set of columns', async () => {
      const data: Record<string, string> = { 'field-1': 'ok' };
      for (let i = 0; i < 400; i++) data[`junk-${String(i).padStart(3, '0')}`] = 'v';
      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: [{ id: 'r', data, submittedAt: 1704067200000, metadata: {} }] as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });
      const header = result.buffer.toString('utf-8').split('\n')[0];
      const unknownColumns = header.split(',').filter((h) => h === 'Unknown field (deleted)');
      expect(unknownColumns).toHaveLength(MAX_ORPHAN_EXPORT_COLUMNS);
    });

    it('should generate CSV file with correct format', async () => {
      const result = await generateExportFile({
        formTitle: 'Contact Form',
        responses: mockResponses as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });

      expect(result.contentType).toBe('text/csv');
      expect(result.filename).toContain('Contact_Form_responses_');
      expect(result.filename).toMatch(/\.csv$/);
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should include CSV headers', async () => {
      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: mockResponses as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });

      const csvContent = result.buffer.toString('utf-8');
      expect(csvContent).toContain('Response ID,Submitted At');
      expect(csvContent).toContain('Name,Email');
    });

    it('should escape CSV special characters', async () => {
      const responsesWithSpecialChars = [
        {
          id: 'resp-1',
          data: {
            'field-1': 'Name with, comma',
            'field-2': 'Email "with" quotes',
          },
          submittedAt: 1704067200000,
          metadata: {},
        },
      ];

      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: responsesWithSpecialChars as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });

      const csvContent = result.buffer.toString('utf-8');
      expect(csvContent).toContain('"Name with, comma"');
      expect(csvContent).toContain('"Email ""with"" quotes"');
    });

    it('should handle array values with semicolon separator', async () => {
      const responsesWithArray = [
        {
          id: 'resp-1',
          data: {
            'field-1': ['option1', 'option2', 'option3'],
          },
          submittedAt: 1704067200000,
          metadata: {},
        },
      ];

      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: responsesWithArray as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });

      const csvContent = result.buffer.toString('utf-8');
      expect(csvContent).toContain('option1; option2; option3');
    });

    it('should export legacy quiz-grading metadata through the native quiz columns', async () => {
      // Story 12/#301: legacy plugin metadata (no ResponseGrade row) must
      // populate the SAME six native columns, not the old plugin's own set.
      const result = await generateExportFile({
        formTitle: 'Quiz Form',
        responses: mockResponses as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });

      const csvContent = result.buffer.toString('utf-8');
      expect(csvContent).toContain('Score,Max Score,Percentage,Result,Grading Status,Graded At');
      expect(csvContent).not.toContain('Quiz Score');
      expect(csvContent).not.toContain('Quiz Pass Threshold');
      expect(csvContent).toContain('8/10,10,80.0%,Pass,AUTO_GRADED,,John Doe');
    });

    it.each(['csv', 'excel'] as const)('ignores metadata left by the removed AI tagger (%s)', async (format) => {
      const result = await generateExportFile({
        formTitle: 'Contact Form',
        responses: [
          { ...mockResponses[1], metadata: { 'ai-tagger:plugin-1': { success: true, tagsAppliedNames: ['Urgent'] } } },
        ] as any,
        formSchema: mockFormSchema,
        format,
      });

      if (format === 'csv') {
        const csv = result.buffer.toString('utf-8');
        expect(csv).toContain('Jane Smith');
        expect(csv).not.toContain('AI Tag');
        expect(csv).not.toContain('Urgent');
      } else {
        const rows = JSON.stringify(getLastWorkbook().worksheets[0].addRow.mock.calls);
        expect(rows).toContain('Jane Smith');
        expect(rows).not.toContain('AI Tag');
        expect(rows).not.toContain('Urgent');
      }
    });

    it('should handle newlines in field values', async () => {
      const responsesWithNewlines = [
        {
          id: 'resp-1',
          data: {
            'field-1': 'Line 1\nLine 2',
          },
          submittedAt: 1704067200000,
          metadata: {},
        },
      ];

      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: responsesWithNewlines as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });

      const csvContent = result.buffer.toString('utf-8');
      expect(csvContent).toContain('"Line 1\nLine 2"');
    });

    it('should derive friendly column names when schema is empty', async () => {
      const responsesWithUnknownFields = [
        {
          id: 'resp-1',
          data: {
            'field-section-789': 'alpha',
            'extremelylongfieldidentifier1234567890': 'beta',
          },
          submittedAt: 1704067200000,
          metadata: {},
        },
      ];

      const emptySchema: FormSchema = {
        pages: [],
        layout: mockFormSchema.layout,
        isShuffleEnabled: false,
      };

      const result = await generateExportFile({
        formTitle: 'Unknown Fields',
        responses: responsesWithUnknownFields as any,
        formSchema: emptySchema,
        format: 'csv',
      });

      const header = result.buffer.toString('utf-8').split('\n')[0];
      expect(header).toContain('Field 789');
      expect(header).toContain('Field extremel');
    });
  });

  describe('deleted field columns', () => {
    const textField = (id: string, label: string, deleted = false) =>
      ({
        id,
        type: FieldType.TEXT_INPUT_FIELD,
        label,
        defaultValue: '',
        prefix: '',
        hint: '',
        validation: { required: false, type: FieldType.TEXT_INPUT_FIELD },
        ...(deleted ? { deleted: true } : {}),
      }) as any;

    // Deleted fields sit between active ones in the schema, as they do after a
    // field is removed from the middle of a form.
    const schemaWithDeleted: FormSchema = {
      ...mockFormSchema,
      pages: [
        {
          id: 'page-1',
          title: 'Page 1',
          order: 0,
          fields: [
            textField('name', 'Name'),
            textField('old-answered', 'Old Answered', true),
            textField('old-empty', 'Old Empty', true),
            textField('city', 'City'),
          ],
        },
      ],
    };

    const responses = [
      {
        id: 'resp-1',
        data: { name: 'Ann', 'old-answered': 'legacy', 'old-empty': '', orphan: 'x', city: 'Pune' },
        submittedAt: 1704067200000,
        metadata: {},
      },
      {
        id: 'resp-2',
        data: { name: 'Bob', 'old-empty': null, 'orphan-empty': [], city: 'Goa' },
        submittedAt: 1704067200000,
        metadata: {},
      },
    ];

    const fieldHeaders = (headers: string[]) =>
      headers.slice(headers.indexOf('Name'));

    it('places answered deleted columns after all active field columns in CSV', async () => {
      const result = await generateExportFile({
        formTitle: 'Deleted',
        responses: responses as any,
        formSchema: schemaWithDeleted,
        format: 'csv',
      });

      const [header, firstRow] = result.buffer.toString('utf-8').split('\n');
      expect(fieldHeaders(header.split(','))).toEqual([
        'Name',
        'City',
        'Old Answered (deleted)',
        'Unknown field (deleted)',
      ]);
      expect(firstRow.split(',').slice(-4)).toEqual(['Ann', 'Pune', 'legacy', 'x']);
    });

    it('applies the same order and omits unanswered deleted columns in Excel', async () => {
      await generateExportFile({
        formTitle: 'Deleted',
        responses: responses as any,
        formSchema: schemaWithDeleted,
        format: 'excel',
      });

      const addRow = getLastWorkbook().worksheets[0].addRow;
      const headers: string[] = addRow.mock.calls[0][0];
      expect(fieldHeaders(headers)).toEqual([
        'Name',
        'City',
        'Old Answered (deleted)',
        'Unknown field (deleted)',
      ]);
      expect(addRow.mock.calls[2][0].slice(-4)).toEqual(['Bob', 'Goa', '', '']);
    });

    it('orders orphan columns by id, whatever order responses arrive in', async () => {
      const orphanResponses = [
        { id: 'r1', data: { name: 'Ann', 'zz-orphan': 'z' }, submittedAt: 1704067200000, metadata: {} },
        { id: 'r2', data: { name: 'Bob', 'aa-orphan': 'a' }, submittedAt: 1704067200000, metadata: {} },
      ];

      const result = await generateExportFile({
        formTitle: 'Deleted',
        responses: orphanResponses as any,
        formSchema: schemaWithDeleted,
        format: 'csv',
      });

      const [header, firstRow] = result.buffer.toString('utf-8').split('\n');
      expect(header.split(',').slice(-2)).toEqual(['Unknown field (deleted)', 'Unknown field (deleted)']);
      expect(firstRow.split(',').slice(-2)).toEqual(['', 'z']);
    });

    it('drops every deleted column when the exported responses never answered them', async () => {
      const result = await generateExportFile({
        formTitle: 'Deleted',
        responses: [responses[1]] as any,
        formSchema: schemaWithDeleted,
        format: 'csv',
      });

      const header = result.buffer.toString('utf-8').split('\n')[0];
      expect(fieldHeaders(header.split(','))).toEqual(['Name', 'City']);
    });

    it('names a question that quotes another answer by the quoted label, never its id', async () => {
      const recallSchema: FormSchema = {
        ...mockFormSchema,
        pages: [
          {
            id: 'page-1',
            title: 'Page 1',
            order: 0,
            fields: [textField('name', 'Name'), textField('thanks', 'Thanks {{name}}! Which session?')],
          },
        ],
      };
      await generateExportFile({
        formTitle: 'Recall',
        responses: [{ id: 'r1', data: { name: 'Ann', thanks: 'AM' }, submittedAt: 1704067200000, metadata: {} }] as any,
        formSchema: recallSchema,
        format: 'excel',
      });

      const headers: string[] = getLastWorkbook().worksheets[0].addRow.mock.calls[0][0];
      expect(fieldHeaders(headers)).toEqual(['Name', 'Thanks [Name]! Which session?']);
    });
  });

  describe('matrix and signature columns', () => {
    const schemaWith = (fields: any[]): FormSchema => ({ ...mockFormSchema, pages: [{ ...mockFormSchema.pages[0], fields }] });
    const matrixField = {
      id: 'm1', type: FieldType.MATRIX_FIELD, label: 'Rate', validation: { required: false, type: FieldType.MATRIX_FIELD },
      rows: [{ id: 'r1', label: 'Service' }, { id: 'r2', label: 'Price' }],
      columns: [{ id: 'c1', label: 'Poor' }, { id: 'c2', label: 'Great' }],
    };

    it('writes one CSV column per matrix row holding the chosen column label', async () => {
      const result = await generateExportFile({
        formTitle: 'T',
        responses: [
          { id: 'a', data: { m1: { r1: 'c2', r2: 'c1' } }, submittedAt: 1704067200000, metadata: {} },
          { id: 'b', data: { m1: { r1: 'c1' } }, submittedAt: 1704067200000, metadata: {} },
        ] as any,
        formSchema: schemaWith([matrixField]),
        format: 'csv',
      });
      const lines = result.buffer.toString('utf-8').trim().split('\n');
      expect(lines[0]).toContain('Rate - Service,Rate - Price');
      expect(lines[1]).toContain('Great,Poor');
      expect(lines[2]).toMatch(/Poor,/);
    });

    it('never prints [object Object] for a matrix answer without per-row columns', async () => {
      const result = await generateExportFile({
        formTitle: 'T',
        responses: [{ id: 'a', data: { m1: { r1: 'c2' } }, submittedAt: 1704067200000, metadata: {} }] as any,
        formSchema: schemaWith([{ ...matrixField, rows: [] }]),
        format: 'csv',
      });
      expect(result.buffer.toString('utf-8')).not.toContain('[object Object]');
    });

    it('names the signature file instead of the raw storage key', async () => {
      const result = await generateExportFile({
        formTitle: 'T',
        responses: [
          { id: 'a', data: { s1: ['files/form-response/f/1712345678901-11111111-1111-1111-1111-111111111111-signature.png'] }, submittedAt: 1704067200000, metadata: {} },
        ] as any,
        formSchema: schemaWith([{ id: 's1', type: FieldType.SIGNATURE_FIELD, label: 'Sign', validation: { required: false, type: FieldType.SIGNATURE_FIELD } }]),
        format: 'csv',
      });
      const csv = result.buffer.toString('utf-8');
      expect(csv).toContain('signature.png');
      expect(csv).not.toContain('files/form-response/');
    });
  });

  describe('generateExcelFilename', () => {
    it('should generate filename with form title', () => {
      const filename = generateExcelFilename('Contact Form');
      expect(filename).toContain('Contact_Form_responses_');
      expect(filename).toMatch(/\.xlsx$/);
    });

    it('should sanitize special characters', () => {
      const filename = generateExcelFilename('Form @#$ Name!');
      expect(filename).toBe('Form_____Name__responses_' + new Date().toISOString().split('T')[0] + '.xlsx');
    });

    it('should include current date', () => {
      const filename = generateExcelFilename('Test Form');
      const today = new Date().toISOString().split('T')[0];
      expect(filename).toContain(today);
    });
  });

  describe('generateCsvFilename', () => {
    it('should generate filename with form title', () => {
      const filename = generateCsvFilename('Contact Form');
      expect(filename).toContain('Contact_Form_responses_');
      expect(filename).toMatch(/\.csv$/);
    });

    it('should sanitize special characters', () => {
      const filename = generateCsvFilename('Form @#$ Name!');
      expect(filename).toBe('Form_____Name__responses_' + new Date().toISOString().split('T')[0] + '.csv');
    });

    it('should include current date', () => {
      const filename = generateCsvFilename('Test Form');
      const today = new Date().toISOString().split('T')[0];
      expect(filename).toContain(today);
    });
  });

  describe('edge cases', () => {
    it('should handle responses with null values', async () => {
      const responsesWithNull = [
        {
          id: 'resp-1',
          data: {
            'field-1': null,
            'field-2': undefined,
          },
          submittedAt: 1704067200000,
          metadata: {},
        },
      ];

      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: responsesWithNull as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });

      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should handle responses with missing plugin metadata', async () => {
      const responsesWithoutMetadata = [
        {
          id: 'resp-1',
          data: {
            'field-1': 'John',
          },
          submittedAt: 1704067200000,
          metadata: {},
        },
      ];

      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: responsesWithoutMetadata as any,
        formSchema: mockFormSchema,
        format: 'excel',
      });

      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should handle invalid timestamp formats', async () => {
      const responsesWithInvalidDate = [
        {
          id: 'resp-1',
          data: {
            'field-date': 'invalid-timestamp',
          },
          submittedAt: 1704067200000,
          metadata: {},
        },
      ];

      const schemaWithDate: FormSchema = {
        ...mockFormSchema,
        pages: [
          {
            id: 'page-1',
            title: 'Page 1',
            order: 0,
            fields: [
              {
                id: 'field-date',
                type: FieldType.DATE_FIELD,
                label: 'Date',
              } as any,
            ],
          },
        ],
      };

      const result = await generateExportFile({
        formTitle: 'Test Form',
        responses: responsesWithInvalidDate as any,
        formSchema: schemaWithDate,
        format: 'excel',
      });

      expect(result.buffer).toBeInstanceOf(Buffer);
    });
  });

  describe('Native Quiz gradebook columns (epic #289, Story 12/#301)', () => {
    const plainResponses = [
      {
        id: 'resp-1',
        data: { 'field-1': 'John Doe', 'field-2': 'john@example.com' },
        submittedAt: 1704067200000,
        metadata: {},
      },
      {
        id: 'resp-2',
        data: { 'field-1': 'Jane Smith', 'field-2': 'jane@example.com' },
        submittedAt: '1706745600000',
        metadata: {},
      },
    ];

    it('CRITICAL: a non-quiz form export is byte-identical to before (CSV)', async () => {
      const result = await generateExportFile({
        formTitle: 'Plain Form',
        responses: plainResponses as any,
        formSchema: mockFormSchema,
        format: 'csv',
      });

      const lines = result.buffer.toString('utf-8').split('\n');
      expect(lines[0]).toBe('Response ID,Submitted At,Tags,Name,Email');
      expect(lines).toHaveLength(3);
    });

    it('CRITICAL: a non-quiz form export is byte-identical to before (Excel workbook)', async () => {
      await generateExportFile({
        formTitle: 'Plain Form',
        responses: plainResponses as any,
        formSchema: mockFormSchema,
        format: 'excel',
      });

      const worksheet = getLastWorkbook().worksheets[0];
      const [headerRow] = worksheet.addRow.mock.calls[0];
      expect(headerRow).toEqual(['Response ID', 'Submitted At', 'Tags', 'Name', 'Email']);
      expect(worksheet.addRow.mock.calls).toHaveLength(3); // header + 2 responses
    });

    it('emits the six native columns for a quiz-enabled form using ResponseGrade data', async () => {
      const quizGrades: Record<string, QuizGradeExportRow> = {
        'resp-1': {
          score: 7.5,
          maxScore: 10,
          percentage: 75,
          passed: true,
          status: 'AUTO_GRADED',
          gradedAt: new Date('2024-01-01T12:34:56Z'),
          detail: [],
        },
      };

      await generateExportFile({
        formTitle: 'Quiz Form',
        responses: [plainResponses[0]] as any,
        formSchema: mockFormSchema,
        format: 'excel',
        quizEnabled: true,
        quizGrades,
      });

      const worksheet = getLastWorkbook().worksheets[0];
      const [headerRow] = worksheet.addRow.mock.calls[0];
      const [dataRow] = worksheet.addRow.mock.calls[1];

      expect(headerRow.slice(0, 9)).toEqual([
        'Response ID', 'Submitted At', 'Tags',
        'Score', 'Max Score', 'Percentage', 'Result', 'Grading Status', 'Graded At',
      ]);
      expect(dataRow.slice(3, 8)).toEqual(['7.5/10', '10', '75.0%', 'Pass', 'AUTO_GRADED']);
      // en-US, UTC — matches the explicit `timeZone: 'UTC'` in formatQuizGradedAt,
      // so this is deterministic regardless of the host machine's local zone.
      expect(dataRow[8]).toBe('01/01/2024, 12:34:56');
    });

    it('emits blank quiz cells for a quiz-enabled form when a response has no grade yet', async () => {
      await generateExportFile({
        formTitle: 'Quiz Form',
        responses: plainResponses as any,
        formSchema: mockFormSchema,
        format: 'excel',
        quizEnabled: true,
      });

      const worksheet = getLastWorkbook().worksheets[0];
      const [dataRow1] = worksheet.addRow.mock.calls[1];
      expect(dataRow1.slice(3, 9)).toEqual(['', '', '', '', '', '']);
    });

    it('never emits two parallel sets of quiz columns when both a ResponseGrade row and legacy metadata exist', async () => {
      const responseWithBoth = [
        {
          ...plainResponses[0],
          metadata: {
            'quiz-grading': {
              quizScore: 2,
              totalMarks: 10,
              percentage: 20,
              gradedAt: '2023-01-01T00:00:00Z',
              gradedBy: 'plugin',
            },
          },
        },
      ];
      const quizGrades: Record<string, QuizGradeExportRow> = {
        'resp-1': {
          score: 9,
          maxScore: 10,
          percentage: 90,
          passed: true,
          status: 'RELEASED',
          gradedAt: new Date('2024-06-01T00:00:00Z'),
          detail: [],
        },
      };

      const result = await generateExportFile({
        formTitle: 'Quiz Form',
        responses: responseWithBoth as any,
        formSchema: mockFormSchema,
        format: 'csv',
        quizEnabled: true,
        quizGrades,
      });

      const csvContent = result.buffer.toString('utf-8');
      // The native ResponseGrade row wins outright — the legacy plugin
      // metadata's 2/10 must never show up, and the old plugin's own
      // 'Quiz Score' header must never appear alongside the native one.
      const headerOccurrences = csvContent.split(
        'Score,Max Score,Percentage,Result,Grading Status,Graded At'
      ).length - 1;
      expect(headerOccurrences).toBe(1);
      expect(csvContent).toContain('9/10,10,90.0%,Pass,RELEASED');
      expect(csvContent).not.toContain('2/10');
      expect(csvContent).not.toContain('Quiz Score');
      expect(csvContent).not.toContain('Quiz Pass Threshold');
    });

    describe('per-question columns', () => {
      // Real @dculus/types field-class instances (mirroring
      // deserializeFormField's pattern of assigning `grading` post-construction)
      // rather than plain object literals cast with `as any`.
      const radioFieldWithGrading = (
        id: string,
        label: string,
        grading: FieldGrading
      ): FormSchema['pages'][number]['fields'][number] => {
        const field = new RadioField(id, label, '', '', '', new FillableFormFieldValidation(false), []);
        (field as typeof field & { grading?: FieldGrading }).grading = grading;
        return field;
      };

      const quizSchema: FormSchema = {
        ...mockFormSchema,
        pages: [
          {
            id: 'page-1',
            title: 'Page 1',
            order: 0,
            fields: [
              radioFieldWithGrading('q1', 'Capital of France?', {
                mode: 'exact',
                pointValue: 5,
                acceptedAnswers: ['Paris'],
              }),
              radioFieldWithGrading('q2', 'Question 1', {
                mode: 'exact',
                pointValue: 5,
                acceptedAnswers: ['A'],
              }),
              radioFieldWithGrading('q3', 'Question 1', {
                // duplicate label — must not collide with q2's column
                mode: 'exact',
                pointValue: 5,
                acceptedAnswers: ['B'],
              }),
            ],
          },
        ],
      };

      // Keyed to q1/q2/q3 (not field-1/field-2) so extractFieldInfo doesn't
      // treat plainResponses' fields as orphan "Unknown field (deleted)"
      // columns, which would throw off the column-count assertions below.
      const quizResponse = {
        id: 'resp-1',
        data: { q1: 'Paris', q2: 'A', q3: 'B' },
        submittedAt: 1704067200000,
        metadata: {},
      };

      const buildDetail = (
        fieldId: string,
        fieldLabel: string,
        pointsAwarded: number,
        pointValue: number
      ): QuestionGradeResult => ({
        fieldId,
        fieldLabel,
        fieldType: FieldType.RADIO_FIELD,
        mode: 'exact',
        submittedValue: 'x',
        acceptedAnswers: ['x'],
        correct: pointsAwarded === pointValue,
        pointsAwarded,
        pointValue,
        autoPointsAwarded: pointsAwarded,
      });

      it('emits one column per graded question headed by the question label, deduping collisions', async () => {
        const quizGrades: Record<string, QuizGradeExportRow> = {
          'resp-1': {
            score: 10,
            maxScore: 15,
            percentage: 66.7,
            passed: true,
            status: 'AUTO_GRADED',
            gradedAt: new Date('2024-01-01T00:00:00Z'),
            detail: [
              buildDetail('q1', 'Capital of France?', 5, 5),
              buildDetail('q2', 'Question 1', 5, 5),
              buildDetail('q3', 'Question 1', 0, 5),
            ],
          },
        };

        await generateExportFile({
          formTitle: 'Quiz Form',
          responses: [quizResponse] as any,
          formSchema: quizSchema,
          format: 'excel',
          quizEnabled: true,
          quizGrades,
          includeQuizQuestionColumns: true,
        });

        const worksheet = getLastWorkbook().worksheets[0];
        const [headerRow] = worksheet.addRow.mock.calls[0];
        const [dataRow] = worksheet.addRow.mock.calls[1];

        // 3 base + 6 quiz + 3 per-question columns before the plain form-field columns
        expect(headerRow).toHaveLength(15);
        expect(headerRow.slice(9, 12)).toEqual([
          'Capital of France?',
          'Question 1',
          'Question 1 (2)',
        ]);
        expect(dataRow.slice(9, 12)).toEqual(['5/5', '5/5', '0/5']);
      });

      it('omits per-question columns when the toggle is off', async () => {
        const quizGrades: Record<string, QuizGradeExportRow> = {
          'resp-1': {
            score: 5,
            maxScore: 5,
            percentage: 100,
            passed: true,
            status: 'AUTO_GRADED',
            gradedAt: null,
            detail: [buildDetail('q1', 'Capital of France?', 5, 5)],
          },
        };

        await generateExportFile({
          formTitle: 'Quiz Form',
          responses: [quizResponse] as any,
          formSchema: quizSchema,
          format: 'excel',
          quizEnabled: true,
          quizGrades,
        });

        const worksheet = getLastWorkbook().worksheets[0];
        const [headerRow] = worksheet.addRow.mock.calls[0];

        // 3 base + 6 quiz + 3 plain form-field columns — no per-question block
        expect(headerRow).toHaveLength(12);
        expect(headerRow.slice(0, 9)).toEqual([
          'Response ID', 'Submitted At', 'Tags',
          'Score', 'Max Score', 'Percentage', 'Result', 'Grading Status', 'Graded At',
        ]);
      });

      it('blanks the cell for a schema question the response grade has no detail entry for', async () => {
        const quizGrades: Record<string, QuizGradeExportRow> = {
          'resp-1': {
            score: 5,
            maxScore: 15,
            percentage: 33.3,
            passed: false,
            status: 'AUTO_GRADED',
            gradedAt: null,
            // Only q1 graded — q2/q3 might have been added to the schema
            // after this response was submitted.
            detail: [buildDetail('q1', 'Capital of France?', 5, 5)],
          },
        };

        await generateExportFile({
          formTitle: 'Quiz Form',
          responses: [quizResponse] as any,
          formSchema: quizSchema,
          format: 'excel',
          quizEnabled: true,
          quizGrades,
          includeQuizQuestionColumns: true,
        });

        const worksheet = getLastWorkbook().worksheets[0];
        const [dataRow] = worksheet.addRow.mock.calls[1];

        expect(dataRow.slice(9, 12)).toEqual(['5/5', '', '']);
      });

      it('appends a trailing column, sorted by fieldId, for a graded question the schema does not contain', async () => {
        const quizGrades: Record<string, QuizGradeExportRow> = {
          'resp-1': {
            score: 15,
            maxScore: 25,
            percentage: 60,
            passed: true,
            status: 'AUTO_GRADED',
            gradedAt: null,
            detail: [
              buildDetail('q1', 'Capital of France?', 5, 5),
              buildDetail('q2', 'Question 1', 5, 5),
              buildDetail('q3', 'Question 1', 0, 5),
              // Deleted/legacy field, absent from quizSchema entirely.
              buildDetail('z-deleted-field', 'Old Removed Question', 5, 10),
            ],
          },
        };

        await generateExportFile({
          formTitle: 'Quiz Form',
          responses: [quizResponse] as any,
          formSchema: quizSchema,
          format: 'excel',
          quizEnabled: true,
          quizGrades,
          includeQuizQuestionColumns: true,
        });

        const worksheet = getLastWorkbook().worksheets[0];
        const [headerRow] = worksheet.addRow.mock.calls[0];
        const [dataRow] = worksheet.addRow.mock.calls[1];

        // Schema fields (q1, q2, q3) keep their order; the schema-unknown
        // field is appended last regardless of its position in `detail`.
        expect(headerRow.slice(9, 13)).toEqual([
          'Capital of France?',
          'Question 1',
          'Question 1 (2)',
          'Old Removed Question',
        ]);
        expect(dataRow.slice(9, 13)).toEqual(['5/5', '5/5', '0/5', '5/10']);
      });
    });
  });
});
