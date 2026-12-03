/**
 * An address field's parts and a ranking field's options must survive every hop of the builder's
 * Y.js plumbing: creation, the rebuild that reorder / duplicate / copy / duplicate-page go through
 * (serializeFieldToYMap -> extractFieldData), conversion, and the reload.
 */
jest.unmock('@dculus/types');
jest.unmock('zustand');
jest.mock('../../../lib/config', () => ({ getWebSocketUrl: () => '' }));
jest.mock('../../../lib/auth-client', () => ({ getBearerToken: () => '' }));

import * as Y from 'yjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require('zustand') as typeof import('zustand');
import { AddressField, FieldType, RankingField, deserializeFormField } from '@dculus/types';
import { createFormField, createYJSFieldMap, serializeFieldToYMap } from '../../helpers/fieldHelpers';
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

const ADDRESS: FieldData = {
  id: 'a1',
  type: FieldType.ADDRESS_FIELD,
  label: 'Home',
  shownParts: ['line1', 'city', 'country'],
  requiredParts: ['city'],
  defaultCountry: 'India',
};
const RANKING: FieldData = {
  id: 'r1',
  type: FieldType.RANKING_FIELD,
  label: 'Priorities',
  options: ['Speed', 'Price', 'Support'],
};

describe('field creation and reload', () => {
  it('address keeps its parts, required parts and default country through rebuild + deserialize', () => {
    const reloaded = deserializeFormField(rebuild(ADDRESS)) as AddressField;
    expect(reloaded).toBeInstanceOf(AddressField);
    expect(reloaded.shownParts).toEqual(['line1', 'city', 'country']);
    expect(reloaded.requiredParts).toEqual(['city']);
    expect(reloaded.defaultCountry).toBe('India');
  });

  it('address leaves the country key absent when unset', () => {
    const map = attach(
      serializeFieldToYMap(createFormField(FieldType.ADDRESS_FIELD, { label: 'A', shownParts: ['city'], requiredParts: [] }))
    );
    expect(map.has('defaultCountry')).toBe(false);
    expect(extractFieldData(map).defaultCountry).toBeUndefined();
  });

  it('address repairs a corrupt part list read back from the document', () => {
    const map = attach(serializeFieldToYMap(createFormField(FieldType.ADDRESS_FIELD, { label: 'A' })));
    map.set('shownParts', 'nope');
    map.set('requiredParts', 5);
    const data = extractFieldData(map);
    expect(data.shownParts?.length).toBeGreaterThan(0);
    expect(Array.isArray(data.requiredParts)).toBe(true);
  });

  it('ranking keeps its options through rebuild + deserialize and is created as a RankingField', () => {
    expect(createFormField(FieldType.RANKING_FIELD, { label: 'R', options: ['A', 'B'] })).toBeInstanceOf(RankingField);
    const reloaded = deserializeFormField(rebuild(RANKING)) as RankingField;
    expect(reloaded).toBeInstanceOf(RankingField);
    expect(reloaded.options).toEqual(['Speed', 'Price', 'Support']);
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
  it('duplicateField', () => {
    const { store, read } = seed([ADDRESS, RANKING]);
    store.getState().duplicateField('p1', 'a1');
    store.getState().duplicateField('p1', 'r1');
    const fields = read();
    const addresses = fields.filter((f) => f.type === FieldType.ADDRESS_FIELD);
    const rankings = fields.filter((f) => f.type === FieldType.RANKING_FIELD);
    expect(addresses).toHaveLength(2);
    addresses.forEach((f) => expect([f.shownParts, f.requiredParts, f.defaultCountry]).toEqual([['line1', 'city', 'country'], ['city'], 'India']));
    expect(rankings).toHaveLength(2);
    rankings.forEach((f) => expect(f.options).toEqual(['Speed', 'Price', 'Support']));
  });

  it('reorderFields', () => {
    const { store, read } = seed([ADDRESS, RANKING]);
    store.getState().reorderFields('p1', 0, 1);
    const fields = read();
    expect(fields.map((f) => f.id)).toEqual(['r1', 'a1']);
    expect(fields[0].options).toEqual(['Speed', 'Price', 'Support']);
    expect(fields[1].requiredParts).toEqual(['city']);
  });

  it('duplicatePage', () => {
    const { store } = seed([ADDRESS, RANKING]);
    store.getState().duplicatePage('p1');
    const pages = store.getState()._getYDoc().getMap('formSchema').get('pages') as Y.Array<Y.Map<any>>;
    expect(pages.length).toBe(2);
    const copied = (pages.get(1).get('fields') as Y.Array<Y.Map<any>>).toArray().map(extractFieldData);
    expect(copied[0].defaultCountry).toBe('India');
    expect(copied[1].options).toEqual(['Speed', 'Price', 'Support']);
  });

  it('updateField writes the part lists and options', () => {
    const { store, read } = seed([ADDRESS, RANKING]);
    store.getState().updateField('p1', 'a1', { shownParts: ['city'], requiredParts: [], defaultCountry: null });
    store.getState().updateField('p1', 'r1', { options: ['One', 'Two'] });
    const [address, ranking] = read();
    expect(address.shownParts).toEqual(['city']);
    expect(address.requiredParts).toEqual([]);
    expect(address.defaultCountry).toBeUndefined();
    expect(ranking.options).toEqual(['One', 'Two']);
  });

  it('convertFieldType carries options from a radio into a ranking, without an answer key', () => {
    const radio: FieldData = {
      id: 'q1',
      type: FieldType.RADIO_FIELD,
      label: 'Q',
      options: ['A', 'B', 'C'],
      grading: { mode: 'exact', pointValue: 1, acceptedAnswers: ['A'] },
    };
    const { store, read } = seed([radio]);
    store.getState().convertFieldType('p1', 'q1', FieldType.RANKING_FIELD);
    const [converted] = read();
    expect(converted.type).toBe(FieldType.RANKING_FIELD);
    expect(converted.options).toEqual(['A', 'B', 'C']);
    expect(converted.grading).toBeUndefined();
  });
});
