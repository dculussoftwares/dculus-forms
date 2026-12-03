/**
 * Time bounds / format and Yes/No labels must survive every hop of the builder's Y.js
 * plumbing: creation, the rebuild that reorder / duplicate / copy / duplicate-page go
 * through (serializeFieldToYMap -> extractFieldData), conversion, and the reload.
 */
jest.unmock('@dculus/types');
jest.unmock('zustand');
jest.mock('../../../lib/config', () => ({ getWebSocketUrl: () => '' }));
jest.mock('../../../lib/auth-client', () => ({ getBearerToken: () => '' }));

import * as Y from 'yjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require('zustand') as typeof import('zustand');
import {
  FieldType,
  TimeField,
  UrlField,
  YesNoField,
  deserializeFormField,
} from '@dculus/types';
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
  extractFieldData(attach(createYJSFieldMap(extractFieldData(attach(serializeFieldToYMap(
    createFormField(data.type, data)
  ))))));

describe('field creation and reload', () => {
  it('time field keeps window and format through rebuild + deserialize', () => {
    const rebuilt = rebuild({
      id: 't', type: FieldType.TIME_FIELD, label: 'Open',
      minTime: '09:00', maxTime: '17:30', timeFormat: '24h',
    });
    const reloaded = deserializeFormField(rebuilt) as TimeField;
    expect(reloaded).toBeInstanceOf(TimeField);
    expect(reloaded.minTime).toBe('09:00');
    expect(reloaded.maxTime).toBe('17:30');
    expect(reloaded.timeFormat).toBe('24h');
  });

  it('time field leaves unset bounds absent', () => {
    const map = attach(serializeFieldToYMap(createFormField(FieldType.TIME_FIELD, { label: 'T' })));
    expect(map.has('minTime')).toBe(false);
    expect(map.has('maxTime')).toBe(false);
  });

  it('yes/no field keeps custom labels', () => {
    const reloaded = deserializeFormField(rebuild({
      id: 'y', type: FieldType.YES_NO_FIELD, label: 'Agree', yesLabel: 'Agreed', noLabel: 'Declined',
    })) as YesNoField;
    expect(reloaded).toBeInstanceOf(YesNoField);
    expect(reloaded.yesLabel).toBe('Agreed');
    expect(reloaded.noLabel).toBe('Declined');
  });

  it('url field is created as a UrlField', () => {
    expect(createFormField(FieldType.URL_FIELD, { label: 'Site' })).toBeInstanceOf(UrlField);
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

const TIME: FieldData = {
  id: 't1', type: FieldType.TIME_FIELD, label: 'Open', minTime: '22:00', maxTime: '06:00', timeFormat: '24h',
};
const YESNO: FieldData = {
  id: 'y1', type: FieldType.YES_NO_FIELD, label: 'Agree', yesLabel: 'Agreed', noLabel: 'Declined',
};

describe('structural actions keep custom props', () => {
  it('duplicateField', () => {
    const { store, read } = seed([TIME, YESNO]);
    store.getState().duplicateField('p1', 't1');
    store.getState().duplicateField('p1', 'y1');
    const fields = read();
    const times = fields.filter((f) => f.type === FieldType.TIME_FIELD);
    const yesNos = fields.filter((f) => f.type === FieldType.YES_NO_FIELD);
    expect(times).toHaveLength(2);
    times.forEach((f) => expect([f.minTime, f.maxTime, f.timeFormat]).toEqual(['22:00', '06:00', '24h']));
    yesNos.forEach((f) => expect([f.yesLabel, f.noLabel]).toEqual(['Agreed', 'Declined']));
  });

  it('reorderFields', () => {
    const { store, read } = seed([TIME, YESNO]);
    store.getState().reorderFields('p1', 0, 1);
    const fields = read();
    expect(fields.map((f) => f.id)).toEqual(['y1', 't1']);
    expect(fields[0].yesLabel).toBe('Agreed');
    expect(fields[1].minTime).toBe('22:00');
  });

  it('duplicatePage', () => {
    const { store } = seed([TIME, YESNO]);
    store.getState().duplicatePage('p1');
    // Reads through the store's own doc
    const pages = (store.getState()._getYDoc().getMap('formSchema').get('pages')) as Y.Array<Y.Map<any>>;
    expect(pages.length).toBe(2);
    const copied = (pages.get(1).get('fields') as Y.Array<Y.Map<any>>).toArray().map(extractFieldData);
    expect(copied[0].maxTime).toBe('06:00');
    expect(copied[1].noLabel).toBe('Declined');
  });

  it('convertFieldType never carries a radio answer key into Yes/No', () => {
    const radio: FieldData = {
      id: 'r1', type: FieldType.RADIO_FIELD, label: 'Q', options: ['A', 'B'],
      grading: { mode: 'exact', pointValue: 1, acceptedAnswers: ['A'] },
    };
    const { store, read } = seed([radio]);
    store.getState().convertFieldType('p1', 'r1', FieldType.YES_NO_FIELD);
    const [converted] = read();
    expect(converted.type).toBe(FieldType.YES_NO_FIELD);
    expect(converted.grading).toBeUndefined();
  });

  it('convertFieldType keeps a single correct option when a checkbox becomes an image choice', () => {
    const checkbox: FieldData = {
      id: 'c1', type: FieldType.CHECKBOX_FIELD, label: 'Q', options: ['A', 'B', 'C'],
      grading: { mode: 'set', pointValue: 1, acceptedAnswers: ['A', 'B'], set: { scoring: 'all' } },
    };
    const { store, read } = seed([checkbox]);
    store.getState().convertFieldType('p1', 'c1', FieldType.IMAGE_CHOICE_FIELD);
    const [converted] = read();
    expect(converted.type).toBe(FieldType.IMAGE_CHOICE_FIELD);
    expect(converted.grading?.acceptedAnswers).toEqual(['A']);
  });
});
