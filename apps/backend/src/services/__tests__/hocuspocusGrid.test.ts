/**
 * Grid Layout Phase 1b: grid layout survives Hocuspocus (JSON -> Y.Doc -> reconstructed schema)
 * and comes back canonical. Read side never writes back.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as Y from 'yjs';
import { buildPageTree, deserializeFormSchema, isLayoutField, type GridField } from '@dculus/types';
import { getFormSchemaFromHocuspocus, initializeHocuspocusDocument } from '../hocuspocus.js';
import { collaborativeDocumentRepository } from '../../repositories/index.js';

vi.mock('../../repositories/index.js');
vi.mock('../../lib/better-auth.js', () => ({ auth: { api: {} } }));
vi.mock('../../graphql/resolvers/formSharing.js', () => ({
  checkFormAccess: vi.fn(),
  PermissionLevel: { VIEWER: 'VIEWER', EDITOR: 'EDITOR' },
}));
vi.mock('../../lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

const validation = (type: string, required = false) => ({ required, type });
const text = (id: string, extra: object = {}) => ({
  id,
  type: 'text_input_field',
  label: id,
  validation: validation('text_input_field'),
  ...extra,
});

const schemaOf = (fields: unknown[]) => ({
  pages: [{ id: 'page-1', title: 'P', order: 0, showPageName: true, fields }],
  layout: { theme: 'light' },
  isShuffleEnabled: false,
});

let savedState: Buffer;

const seed = async (schema: object) => {
  vi.mocked(collaborativeDocumentRepository.saveDocumentState).mockImplementation(
    async (_name: string, state: Buffer) => {
      savedState = state;
      return undefined as never;
    }
  );
  await initializeHocuspocusDocument('form-grid', schema);
  vi.mocked(collaborativeDocumentRepository.fetchDocumentWithState).mockResolvedValue({
    state: savedState,
  } as never);
};

const docJson = () => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(savedState));
  return doc.getMap('formSchema').toJSON().pages[0].fields as ({ id: string } & Record<string, any>)[];
};
const ids = (fields: { id: string }[]) => fields.map((f) => f.id);

beforeEach(() => vi.clearAllMocks());

describe('initializeHocuspocusDocument with a grid', () => {
  const fields = [
    text('cText', { gridId: 'g1', gridColumn: 1 }),
    { id: 'g1', type: 'grid_field', columnWidths: [30, 70], gridId: 'ignored', gridColumn: 3 },
    { id: 'cRich', type: 'rich_text_field', content: '<p>x</p>', gridId: 'g1', gridColumn: 0 },
    {
      id: 'cFile',
      type: 'file_upload_field',
      label: 'File',
      validation: validation('file_upload_field'),
      gridId: 'g1',
      gridColumn: 0,
    },
    text('top'),
    { id: 'gDeleted', type: 'grid_field', columnWidths: [50, 50], deleted: true },
  ];

  it('stores a grid as a plain widths array with no validation map, and ignores gridId on it', async () => {
    await seed(schemaOf(fields));
    const grid = docJson().find((f) => f.id === 'g1')!;
    expect(grid.columnWidths).toEqual([30, 70]);
    expect(grid.validation).toBeUndefined();
    expect(grid.gridId).toBeUndefined();
    expect(grid.gridColumn).toBeUndefined();
  });

  it('writes the pointers on every kind of child', async () => {
    await seed(schemaOf(fields));
    const stored = docJson();
    for (const id of ['cText', 'cRich', 'cFile']) {
      const f = stored.find((x) => x.id === id)!;
      expect(f.gridId).toBe('g1');
      expect(typeof f.gridColumn).toBe('number');
    }
  });

  it('keeps the deleted flag on a grid', async () => {
    await seed(schemaOf(fields));
    expect(docJson().find((f) => f.id === 'gDeleted')!.deleted).toBe(true);
  });

  it('writes no layout keys on a field without a grid (R2)', async () => {
    await seed(schemaOf(fields));
    const top = docJson().find((f) => f.id === 'top')!;
    expect(Object.keys(top)).not.toContain('gridId');
    expect(Object.keys(top)).not.toContain('gridColumn');
  });

  it('repairs invalid widths when seeding', async () => {
    await seed(schemaOf([{ id: 'g', type: 'grid_field', columnWidths: [90, 90] }]));
    expect(docJson()[0].columnWidths).toEqual([50, 50]);
  });
});

describe('getFormSchemaFromHocuspocus with a grid', () => {
  it('returns the grid and pointers, in canonical order (I5)', async () => {
    await seed(
      schemaOf([
        text('cText', { gridId: 'g1', gridColumn: 1 }),
        { id: 'g1', type: 'grid_field', columnWidths: [30, 70] },
        { id: 'cRich', type: 'rich_text_field', content: '<p>x</p>', gridId: 'g1', gridColumn: 0 },
        text('cB', { gridId: 'g1', gridColumn: 0 }),
        text('top'),
      ])
    );
    const schema = await getFormSchemaFromHocuspocus('form-grid');
    const fields = schema.pages[0].fields;
    expect(ids(fields)).toEqual(['g1', 'cRich', 'cB', 'cText', 'top']);
    expect(fields[0]).toMatchObject({ type: 'grid_field', columnWidths: [30, 70] });
    expect(fields[1]).toMatchObject({ gridId: 'g1', gridColumn: 0 });
    expect(fields[3]).toMatchObject({ gridId: 'g1', gridColumn: 1 });
    expect(Object.keys(fields[4])).not.toContain('gridId');
  });

  it('is read-only: the stored document keeps its original order', async () => {
    await seed(
      schemaOf([text('c', { gridId: 'g1', gridColumn: 0 }), { id: 'g1', type: 'grid_field', columnWidths: [50, 50] }])
    );
    await getFormSchemaFromHocuspocus('form-grid');
    expect(ids(docJson())).toEqual(['c', 'g1']);
  });

  it('keeps a soft-deleted grid flagged and leaves its children where they are (I2)', async () => {
    await seed(
      schemaOf([
        { id: 'gd', type: 'grid_field', columnWidths: [50, 50], deleted: true },
        text('c', { gridId: 'gd', gridColumn: 0 }),
      ])
    );
    const fields = (await getFormSchemaFromHocuspocus('form-grid')).pages[0].fields;
    expect(ids(fields)).toEqual(['gd', 'c']);
    expect(fields[0].deleted).toBe(true);
  });

  it('accepts widths stored as a Y.Array by an older writer', async () => {
    const doc = new Y.Doc();
    const formSchema = doc.getMap('formSchema');
    const pages = new Y.Array<Y.Map<any>>();
    formSchema.set('pages', pages);
    const page = new Y.Map();
    page.set('id', 'page-1');
    page.set('title', 'P');
    page.set('order', 0);
    const fieldsArray = new Y.Array<Y.Map<any>>();
    const grid = new Y.Map();
    grid.set('id', 'g');
    grid.set('type', 'grid_field');
    const widths = new Y.Array<number>();
    grid.set('columnWidths', widths);
    widths.push([25, 75]);
    fieldsArray.push([grid]);
    page.set('fields', fieldsArray);
    pages.push([page]);
    vi.mocked(collaborativeDocumentRepository.fetchDocumentWithState).mockResolvedValue({
      state: Buffer.from(Y.encodeStateAsUpdate(doc)),
    } as never);

    const schema = await getFormSchemaFromHocuspocus('form-grid');
    expect(schema.pages[0].fields[0].columnWidths).toEqual([25, 75]);
  });
});

describe('round trip: JSON -> Y.Doc -> reconstruct -> deserialize', () => {
  const children: Record<string, object> = {
    text_input_field: { validation: validation('text_input_field') },
    text_area_field: { validation: validation('text_area_field') },
    email_field: { validation: validation('email_field') },
    number_field: { validation: validation('number_field'), min: 1, max: 9 },
    date_field: { validation: validation('date_field') },
    select_field: { options: ['a', 'b'], validation: validation('select_field') },
    radio_field: { options: ['a', 'b'], validation: validation('radio_field') },
    checkbox_field: { options: ['a', 'b'], validation: validation('checkbox_field') },
    file_upload_field: { validation: validation('file_upload_field') },
    phone_number_field: { validation: validation('phone_number_field') },
    hidden_field: { paramName: 'utm_source', defaultValue: 'direct', validation: validation('hidden_field') },
    url_field: { validation: validation('url_field') },
    time_field: { minTime: '09:00', maxTime: '17:00', timeFormat: '24h', validation: validation('time_field') },
    yes_no_field: { yesLabel: 'Agree', noLabel: 'Disagree', validation: validation('yes_no_field') },
    slider_field: { minValue: 10, maxValue: 50, step: 5, validation: validation('slider_field') },
    image_choice_field: {
      options: ['a', 'b'],
      optionImages: ['https://cdn.example.com/a.png', ''],
      multiple: true,
      validation: validation('image_choice_field'),
    },
    signature_field: { allowTyped: false, validation: validation('signature_field') },
    matrix_field: { rows: ['A', 'B'], columns: ['X', 'Y'], validation: validation('matrix_field') },
    address_field: { shownParts: ['city', 'country'], requiredParts: ['city'], defaultCountry: 'India', validation: validation('address_field') },
    ranking_field: { options: ['A', 'B', 'C'], validation: validation('ranking_field') },
    rich_text_field: { content: '<p>x</p>' },
  };

  it('keeps a grid with every field type as a child', async () => {
    const fields: unknown[] = [{ id: 'g', type: 'grid_field', columnWidths: [40, 60] }];
    Object.entries(children).forEach(([type, extra], i) => {
      fields.push({ id: `c-${type}`, type, label: type, ...extra, gridId: 'g', gridColumn: i % 2 });
    });
    await seed(schemaOf(fields));

    const reconstructed = await getFormSchemaFromHocuspocus('form-grid');
    const schema = deserializeFormSchema(reconstructed);
    const page = schema.pages[0].fields;

    expect(page).toHaveLength(fields.length);
    const grid = page[0] as GridField;
    expect(isLayoutField(grid)).toBe(true);
    expect(grid.columnWidths).toEqual([40, 60]);

    const tree = buildPageTree(page);
    expect(tree).toHaveLength(1);
    const node = tree[0];
    if (node.kind !== 'grid') throw new Error('expected a grid node');
    expect(node.columns.map((c) => c.widthPercent)).toEqual([40, 60]);
    expect(node.columns.flatMap((c) => c.fields.map((f) => f.type)).sort()).toEqual(Object.keys(children).sort());
  });

  it('keeps the time window, display format and yes/no labels, and a url default', async () => {
    await seed(
      schemaOf([
        { id: 't', type: 'time_field', label: 'T', minTime: '22:00', maxTime: '02:00', timeFormat: '24h', defaultValue: '23:00', validation: validation('time_field') },
        { id: 'y', type: 'yes_no_field', label: 'Y', yesLabel: 'Agree', noLabel: 'Disagree', defaultValue: 'no', validation: validation('yes_no_field') },
        { id: 'u', type: 'url_field', label: 'U', defaultValue: 'https://example.com', validation: validation('url_field') },
      ])
    );

    const fields = deserializeFormSchema(await getFormSchemaFromHocuspocus('form-grid')).pages[0].fields as unknown as Record<string, any>[];
    expect([fields[0].type, fields[0].minTime, fields[0].maxTime, fields[0].timeFormat, fields[0].defaultValue]).toEqual([
      'time_field', '22:00', '02:00', '24h', '23:00',
    ]);
    expect([fields[1].type, fields[1].yesLabel, fields[1].noLabel, fields[1].defaultValue]).toEqual([
      'yes_no_field', 'Agree', 'Disagree', 'no',
    ]);
    expect([fields[2].type, fields[2].defaultValue]).toEqual(['url_field', 'https://example.com']);
  });

  it('keeps the address parts, required parts and default country, and the ranking options', async () => {
    await seed(
      schemaOf([
        { id: 'a', type: 'address_field', label: 'A', shownParts: ['line1', 'city', 'country'], requiredParts: ['city'], defaultCountry: 'India', validation: validation('address_field') },
        { id: 'r', type: 'ranking_field', label: 'R', options: ['One', 'Two', 'Three'], validation: validation('ranking_field') },
      ])
    );

    const fields = deserializeFormSchema(await getFormSchemaFromHocuspocus('form-grid')).pages[0].fields as unknown as Record<string, any>[];
    expect([fields[0].type, fields[0].shownParts, fields[0].requiredParts, fields[0].defaultCountry]).toEqual([
      'address_field', ['line1', 'city', 'country'], ['city'], 'India',
    ]);
    expect([fields[1].type, fields[1].options]).toEqual(['ranking_field', ['One', 'Two', 'Three']]);
  });

  it('writes no address keys when the address props are unset', async () => {
    await seed(schemaOf([{ id: 'a', type: 'address_field', label: 'A', validation: validation('address_field') }]));
    const [a] = docJson();
    for (const key of ['shownParts', 'requiredParts', 'defaultCountry']) expect(key in a).toBe(false);
  });

  it('writes no extra keys for the new types when their props are unset', async () => {
    await seed(
      schemaOf([
        { id: 't', type: 'time_field', label: 'T', validation: validation('time_field') },
        { id: 'y', type: 'yes_no_field', label: 'Y', validation: validation('yes_no_field') },
      ])
    );
    const [t, y] = docJson();
    for (const key of ['minTime', 'maxTime', 'yesLabel', 'noLabel']) {
      expect(key in t).toBe(false);
      expect(key in y).toBe(false);
    }
  });

  it('keeps the slider range, labels and the image choice images and mode', async () => {
    await seed(
      schemaOf([
        {
          id: 's',
          type: 'slider_field',
          label: 'S',
          minValue: -10,
          maxValue: 10,
          step: 0.5,
          showValue: false,
          lowLabel: 'Low',
          highLabel: 'High',
          defaultValue: '2.5',
          validation: validation('slider_field'),
        },
        {
          id: 'i',
          type: 'image_choice_field',
          label: 'I',
          options: ['Cat', 'Dog'],
          optionImages: ['https://cdn.example.com/cat.png', ''],
          multiple: true,
          validation: validation('image_choice_field'),
        },
      ])
    );

    const fields = deserializeFormSchema(await getFormSchemaFromHocuspocus('form-grid')).pages[0].fields as unknown as Record<string, any>[];
    expect([fields[0].type, fields[0].minValue, fields[0].maxValue, fields[0].step, fields[0].showValue, fields[0].defaultValue]).toEqual([
      'slider_field', -10, 10, 0.5, false, '2.5',
    ]);
    expect([fields[0].lowLabel, fields[0].highLabel]).toEqual(['Low', 'High']);
    expect([fields[1].type, fields[1].options, fields[1].optionImages, fields[1].multiple]).toEqual([
      'image_choice_field', ['Cat', 'Dog'], ['https://cdn.example.com/cat.png', ''], true,
    ]);
  });

  it('keeps image choice pictures aligned when blank options are filtered out', async () => {
    await seed(
      schemaOf([
        {
          id: 'i',
          type: 'image_choice_field',
          label: 'I',
          options: ['Cat', '', 'Dog', '  '],
          optionImages: ['https://cdn.example.com/cat.png', 'https://cdn.example.com/x.png', '', 'https://cdn.example.com/y.png'],
          validation: validation('image_choice_field'),
        },
      ])
    );
    const [i] = docJson();
    expect(i.options).toEqual(['Cat', 'Dog']);
    expect(i.optionImages).toEqual(['https://cdn.example.com/cat.png', '']);
  });

  it('writes no extra keys for slider and image choice when their props are unset', async () => {
    await seed(
      schemaOf([
        { id: 's', type: 'slider_field', label: 'S', validation: validation('slider_field') },
        { id: 'i', type: 'image_choice_field', label: 'I', options: ['a', 'b'], validation: validation('image_choice_field') },
      ])
    );
    const [s, i] = docJson();
    for (const key of ['minValue', 'maxValue', 'step', 'showValue', 'lowLabel', 'highLabel', 'optionImages', 'multiple']) {
      expect(key in s).toBe(false);
      expect(key in i).toBe(false);
    }
  });

  it("keeps a hidden field's URL parameter and default value", async () => {
    await seed(
      schemaOf([
        { id: 'h', type: 'hidden_field', label: 'Source', paramName: 'utm_source', defaultValue: 'direct', validation: validation('hidden_field') },
      ])
    );

    const field = deserializeFormSchema(await getFormSchemaFromHocuspocus('form-grid')).pages[0].fields[0] as unknown as {
      type: string;
      paramName?: string;
      defaultValue: string;
    };
    expect(field.type).toBe('hidden_field');
    expect(field.paramName).toBe('utm_source');
    expect(field.defaultValue).toBe('direct');
  });

  it('keeps answer recall tokens in labels, hints, placeholders and page titles byte for byte', async () => {
    const schema = schemaOf([
      text('name'),
      text('q', { label: 'Thanks {{name}}! Which session?', hint: 'Booked for {{name}}', placeholder: 'e.g. {{name}}' }),
    ]);
    schema.pages[0].title = 'Welcome back {{name}}';
    await seed(schema);

    const reconstructed = deserializeFormSchema(await getFormSchemaFromHocuspocus('form-grid'));
    const field = reconstructed.pages[0].fields[1] as unknown as { label: string; hint: string; placeholder: string };
    expect(field.label).toBe('Thanks {{name}}! Which session?');
    expect(field.hint).toBe('Booked for {{name}}');
    expect(field.placeholder).toBe('e.g. {{name}}');
    expect(reconstructed.pages[0].title).toBe('Welcome back {{name}}');
  });
});

describe('signature and matrix fields through Hocuspocus', () => {
  const matrixField = {
    id: 'm',
    type: 'matrix_field',
    label: 'Rate',
    rows: [{ id: 'rService', label: 'Service' }, { id: 'rPrice', label: 'Price' }],
    columns: [{ id: 'cLow', label: 'Poor' }, { id: 'cHigh', label: 'Great' }],
    requireAllRows: false,
    validation: validation('matrix_field', true),
  };
  const signatureField = {
    id: 's',
    type: 'signature_field',
    label: 'Sign',
    allowTyped: false,
    validation: validation('signature_field', true),
  };

  it('keeps matrix rows, columns (with ids) and requireAllRows, and the signature flag, for the public viewer and validator', async () => {
    await seed(schemaOf([matrixField, signatureField]));

    const fields = deserializeFormSchema(await getFormSchemaFromHocuspocus('form-grid')).pages[0].fields as unknown as Record<string, any>[];
    expect(fields[0].type).toBe('matrix_field');
    expect(fields[0].rows).toEqual(matrixField.rows);
    expect(fields[0].columns).toEqual(matrixField.columns);
    expect(fields[0].requireAllRows).toBe(false);
    expect(fields[1].type).toBe('signature_field');
    expect(fields[1].allowTyped).toBe(false);
  });

  it('stores rows and columns as one plain array each (never a Y.Array) and gives plain labels their ids', async () => {
    await seed(schemaOf([{ ...matrixField, rows: ['A', 'B'], columns: ['X', 'Y', 'Z'] }]));
    const [stored] = docJson();
    expect(Array.isArray(stored.rows)).toBe(true);
    expect(stored.rows.map((r: any) => r.label)).toEqual(['A', 'B']);
    expect(new Set(stored.rows.map((r: any) => r.id)).size).toBe(2);
    expect(stored.columns.map((c: any) => c.label)).toEqual(['X', 'Y', 'Z']);
  });

  it('writes no extra keys when the props are unset', async () => {
    await seed(schemaOf([{ id: 's', type: 'signature_field', label: 'S', validation: validation('signature_field') }]));
    const [s] = docJson();
    expect('allowTyped' in s).toBe(false);
  });
});
