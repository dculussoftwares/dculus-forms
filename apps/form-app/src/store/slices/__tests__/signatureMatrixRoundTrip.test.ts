/**
 * Matrix rows / columns (with their stable ids) and the signature's typed-name flag must survive
 * every hop of the builder's Y.js plumbing: creation, the rebuild that reorder / duplicate / copy /
 * duplicate-page go through (serializeFieldToYMap -> extractFieldData), conversion, and reload.
 * Losing a row id would orphan every answer already given to that row.
 */
jest.unmock('@dculus/types');
jest.unmock('zustand');
jest.mock('../../../lib/config', () => ({ getWebSocketUrl: () => '' }));
jest.mock('../../../lib/auth-client', () => ({ getBearerToken: () => '' }));

import * as Y from 'yjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require('zustand') as typeof import('zustand');
import { FieldType, MatrixField, SignatureField, deserializeFormField } from '@dculus/types';
import {
  createFormField,
  createYJSFieldMap,
  serializeFieldToYMap,
} from '../../helpers/fieldHelpers';
import { extractFieldData, FieldData } from '../../collaboration/CollaborationManager';
import { createFieldsSlice } from '../fieldsSlice';
import { createPagesSlice } from '../pagesSlice';

const attach = <T extends Y.AbstractType<any>>(type: T): T => {
  new Y.Doc().getMap('root').set('value', type);
  return type;
};

const rebuild = (data: FieldData) =>
  extractFieldData(
    attach(createYJSFieldMap(extractFieldData(attach(serializeFieldToYMap(createFormField(data.type, data))))))
  );

const MATRIX: FieldData = {
  id: 'm1',
  type: FieldType.MATRIX_FIELD,
  label: 'Rate us',
  rows: [
    { id: 'rService', label: 'Service' },
    { id: 'rPrice', label: 'Price' },
  ],
  columns: [
    { id: 'cLow', label: 'Poor' },
    { id: 'cMid', label: 'Fair' },
    { id: 'cHigh', label: 'Great' },
  ],
  requireAllRows: false,
};
const SIGNATURE: FieldData = { id: 's1', type: FieldType.SIGNATURE_FIELD, label: 'Sign', allowTyped: false };

describe('creation and reload', () => {
  it('matrix keeps ids, labels and requireAllRows through rebuild + deserialize', () => {
    const reloaded = deserializeFormField(rebuild(MATRIX)) as MatrixField;
    expect(reloaded).toBeInstanceOf(MatrixField);
    expect(reloaded.rows).toEqual(MATRIX.rows);
    expect(reloaded.columns).toEqual(MATRIX.columns);
    expect(reloaded.requireAllRows).toBe(false);
  });

  it('matrix rows and columns are one plain array each, never a Y.Array', () => {
    const map = attach(serializeFieldToYMap(createFormField(FieldType.MATRIX_FIELD, MATRIX)));
    expect(Array.isArray(map.get('rows'))).toBe(true);
    expect(Array.isArray(map.get('columns'))).toBe(true);
  });

  it('a new matrix without config starts with the default scale', () => {
    const data = rebuild({ id: 'm2', type: FieldType.MATRIX_FIELD, label: 'Q' });
    expect(data.rows?.length).toBeGreaterThanOrEqual(1);
    expect(data.columns?.length).toBeGreaterThanOrEqual(2);
  });

  it('signature keeps allowTyped and defaults to true', () => {
    const reloaded = deserializeFormField(rebuild(SIGNATURE)) as SignatureField;
    expect(reloaded).toBeInstanceOf(SignatureField);
    expect(reloaded.allowTyped).toBe(false);
    expect((createFormField(FieldType.SIGNATURE_FIELD, { label: 'S' }) as SignatureField).allowTyped).toBe(true);
  });
});

const buildStore = (ydoc: Y.Doc) =>
  create<any>()((set, get) => ({
    _getYDoc: () => ydoc,
    _isYJSReady: () => true,
    ...createFieldsSlice(set, get),
    ...createPagesSlice(set, get),
  }));

const seed = (fields: FieldData[]) => {
  const ydoc = new Y.Doc();
  const pages = new Y.Array<Y.Map<any>>();
  ydoc.getMap('formSchema').set('pages', pages);
  const page = new Y.Map();
  page.set('id', 'p1');
  page.set('title', 'Page 1');
  page.set('order', 0);
  const arr = new Y.Array<Y.Map<any>>();
  fields.forEach((f) => arr.push([createYJSFieldMap(f)]));
  page.set('fields', arr);
  pages.push([page]);
  const read = () => arr.toArray().map((m) => extractFieldData(m));
  return { store: buildStore(ydoc), read };
};

describe('structural actions keep custom props', () => {
  it('duplicateField keeps matrix ids and the signature flag', () => {
    const { store, read } = seed([MATRIX, SIGNATURE]);
    store.getState().duplicateField('p1', 'm1');
    store.getState().duplicateField('p1', 's1');
    const fields = read();
    const matrices = fields.filter((f) => f.type === FieldType.MATRIX_FIELD);
    const signatures = fields.filter((f) => f.type === FieldType.SIGNATURE_FIELD);
    expect(matrices).toHaveLength(2);
    matrices.forEach((f) => {
      expect(f.rows).toEqual(MATRIX.rows);
      expect(f.columns).toEqual(MATRIX.columns);
      expect(f.requireAllRows).toBe(false);
    });
    expect(signatures).toHaveLength(2);
    signatures.forEach((f) => expect(f.allowTyped).toBe(false));
  });

  it('reorderFields', () => {
    const { store, read } = seed([MATRIX, SIGNATURE]);
    store.getState().reorderFields('p1', 0, 1);
    const fields = read();
    expect(fields.map((f) => f.id)).toEqual(['s1', 'm1']);
    expect(fields[0].allowTyped).toBe(false);
    expect(fields[1].rows).toEqual(MATRIX.rows);
  });

  it('duplicatePage', () => {
    const { store } = seed([MATRIX, SIGNATURE]);
    store.getState().duplicatePage('p1');
    const pages = store.getState()._getYDoc().getMap('formSchema').get('pages') as Y.Array<Y.Map<any>>;
    expect(pages.length).toBe(2);
    const copied = (pages.get(1).get('fields') as Y.Array<Y.Map<any>>).toArray().map(extractFieldData);
    expect(copied[0].columns).toEqual(MATRIX.columns);
    expect(copied[1].allowTyped).toBe(false);
  });

  it('updateField stores edited rows as a normalized plain array and keeps ids', () => {
    const { store, read } = seed([MATRIX]);
    store.getState().updateField('p1', 'm1', {
      rows: [
        { id: 'rService', label: 'Service quality' },
        { id: 'rNew', label: 'Speed' },
      ],
    });
    const [updated] = read();
    expect(updated.rows).toEqual([
      { id: 'rService', label: 'Service quality' },
      { id: 'rNew', label: 'Speed' },
    ]);
    expect(updated.columns).toEqual(MATRIX.columns);
  });

  it('a matrix is not gradable, so converting a radio answer key into it carries nothing', () => {
    const radio: FieldData = {
      id: 'r1', type: FieldType.RADIO_FIELD, label: 'Q', options: ['A', 'B'],
      grading: { mode: 'exact', pointValue: 1, acceptedAnswers: ['A'] },
    };
    const { store, read } = seed([radio]);
    store.getState().convertFieldType('p1', 'r1', FieldType.MATRIX_FIELD);
    const [converted] = read();
    expect(converted.type).toBe(FieldType.MATRIX_FIELD);
    expect(converted.grading).toBeUndefined();
  });
});
