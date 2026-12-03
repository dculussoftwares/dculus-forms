/**
 * Slider settings and Image choice options/pictures must survive every hop of the builder's
 * Y.js plumbing: creation, the rebuild that reorder / duplicate / copy / duplicate-page go
 * through (serializeFieldToYMap -> extractFieldData), updates, conversion and the reload.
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
  ImageChoiceField,
  SliderField,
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

const A = 'https://cdn.example.com/a.png';
const B = 'https://cdn.example.com/b.png';

const attach = <T extends Y.AbstractType<any>>(type: T): T => {
  new Y.Doc().getMap('root').set('value', type);
  return type;
};

const rebuild = (data: FieldData) =>
  extractFieldData(attach(createYJSFieldMap(extractFieldData(attach(serializeFieldToYMap(
    createFormField(data.type, data)
  ))))));

describe('creation, rebuild and reload', () => {
  it('slider keeps range, step, labels and show-value through rebuild + deserialize', () => {
    const rebuilt = rebuild({
      id: 's', type: FieldType.SLIDER_FIELD, label: 'Pain',
      minValue: 0, maxValue: 10, step: 0.5, lowLabel: 'None', highLabel: 'Worst', showValue: false,
      defaultValue: '2.5',
    });
    const reloaded = deserializeFormField(rebuilt) as SliderField;
    expect(reloaded).toBeInstanceOf(SliderField);
    expect([reloaded.minValue, reloaded.maxValue, reloaded.step]).toEqual([0, 10, 0.5]);
    expect([reloaded.lowLabel, reloaded.highLabel, reloaded.showValue]).toEqual(['None', 'Worst', false]);
    expect(reloaded.defaultValue).toBe('2.5');
  });

  it('slider keeps a minimum of 0 (a valid falsy value)', () => {
    const rebuilt = rebuild({ id: 's', type: FieldType.SLIDER_FIELD, label: 'S', minValue: 0, maxValue: 5, step: 1 });
    expect(rebuilt.minValue).toBe(0);
  });

  it('slider leaves unset labels absent', () => {
    const map = attach(serializeFieldToYMap(createFormField(FieldType.SLIDER_FIELD, { label: 'S' })));
    expect(map.has('lowLabel')).toBe(false);
    expect(map.has('highLabel')).toBe(false);
  });

  it('image choice keeps options, pictures and the multiple flag', () => {
    const rebuilt = rebuild({
      id: 'i', type: FieldType.IMAGE_CHOICE_FIELD, label: 'Pet',
      options: ['Cat', 'Dog'], optionImages: [A, ''], multiple: true,
    });
    const reloaded = deserializeFormField(rebuilt) as ImageChoiceField;
    expect(reloaded).toBeInstanceOf(ImageChoiceField);
    expect(reloaded.options).toEqual(['Cat', 'Dog']);
    expect(reloaded.optionImages).toEqual([A, '']);
    expect(reloaded.multiple).toBe(true);
  });

  it('image choice defaults to two options and single pick', () => {
    const field = createFormField(FieldType.IMAGE_CHOICE_FIELD, { label: 'Pet' }) as ImageChoiceField;
    expect(field.options).toEqual(['Option 1', 'Option 2']);
    expect(field.optionImages).toEqual(['', '']);
    expect(field.multiple).toBe(false);
  });

  it('image choice drops the picture of a blank option so the rest stay aligned', () => {
    const map = attach(createYJSFieldMap({
      id: 'i', type: FieldType.IMAGE_CHOICE_FIELD, label: 'Pet',
      options: ['Cat', '', 'Dog'], optionImages: [A, 'https://cdn.example.com/blank.png', B],
    }));
    const data = extractFieldData(map);
    expect(data.options).toEqual(['Cat', 'Dog']);
    expect(data.optionImages).toEqual([A, B]);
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

const SLIDER: FieldData = {
  id: 's1', type: FieldType.SLIDER_FIELD, label: 'Pain',
  minValue: 10, maxValue: 50, step: 5, lowLabel: 'Low', highLabel: 'High', showValue: false,
};
const IMAGES: FieldData = {
  id: 'i1', type: FieldType.IMAGE_CHOICE_FIELD, label: 'Pet',
  options: ['Cat', 'Dog'], optionImages: [A, B], multiple: true,
};

describe('structural actions keep custom props', () => {
  it('duplicateField', () => {
    const { store, read } = seed([SLIDER, IMAGES]);
    store.getState().duplicateField('p1', 's1');
    store.getState().duplicateField('p1', 'i1');
    const fields = read();
    const sliders = fields.filter((f) => f.type === FieldType.SLIDER_FIELD);
    const images = fields.filter((f) => f.type === FieldType.IMAGE_CHOICE_FIELD);
    expect(sliders).toHaveLength(2);
    sliders.forEach((f) => expect([f.minValue, f.maxValue, f.step, f.showValue, f.lowLabel]).toEqual([10, 50, 5, false, 'Low']));
    expect(images).toHaveLength(2);
    images.forEach((f) => expect([f.options, f.optionImages, f.multiple]).toEqual([['Cat', 'Dog'], [A, B], true]));
  });

  it('reorderFields', () => {
    const { store, read } = seed([SLIDER, IMAGES]);
    store.getState().reorderFields('p1', 0, 1);
    const fields = read();
    expect(fields.map((f) => f.id)).toEqual(['i1', 's1']);
    expect(fields[0].optionImages).toEqual([A, B]);
    expect(fields[1].step).toBe(5);
  });

  it('duplicatePage', () => {
    const { store } = seed([SLIDER, IMAGES]);
    store.getState().duplicatePage('p1');
    const pages = store.getState()._getYDoc().getMap('formSchema').get('pages') as Y.Array<Y.Map<any>>;
    expect(pages.length).toBe(2);
    const copied = (pages.get(1).get('fields') as Y.Array<Y.Map<any>>).toArray().map(extractFieldData);
    expect(copied[0].maxValue).toBe(50);
    expect(copied[1].optionImages).toEqual([A, B]);
  });
});

describe('updateField', () => {
  it('replaces the pictures as one array and clears them with null', () => {
    const { store, read } = seed([IMAGES]);
    store.getState().updateField('p1', 'i1', { optionImages: ['', B] });
    expect(read()[0].optionImages).toEqual(['', B]);
    store.getState().updateField('p1', 'i1', { optionImages: null as any });
    // Unset pictures read back as one empty slot per option
    expect(read()[0].optionImages).toEqual(['', '']);
  });

  it('drops the picture of a blank option together with the option', () => {
    const { store, read } = seed([IMAGES]);
    store.getState().updateField('p1', 'i1', { options: ['Cat', '', 'Dog'], optionImages: [A, 'https://cdn.example.com/x.png', B] });
    const [field] = read();
    expect(field.options).toEqual(['Cat', 'Dog']);
    expect(field.optionImages).toEqual([A, B]);
  });

  it('updates the slider range', () => {
    const { store, read } = seed([SLIDER]);
    store.getState().updateField('p1', 's1', { minValue: 0, maxValue: 100, step: 10 });
    expect([read()[0].minValue, read()[0].maxValue, read()[0].step]).toEqual([0, 100, 10]);
  });

  it('clears an end label with null', () => {
    const { store, read } = seed([SLIDER]);
    store.getState().updateField('p1', 's1', { lowLabel: null as any });
    expect(read()[0].lowLabel).toBeUndefined();
  });
});

describe('convertFieldType', () => {
  it('carries options between image choice and the other choice types', () => {
    const radio: FieldData = { id: 'r1', type: FieldType.RADIO_FIELD, label: 'Q', options: ['A', 'B'] };
    const { store, read } = seed([radio]);
    store.getState().convertFieldType('p1', 'r1', FieldType.IMAGE_CHOICE_FIELD);
    const [converted] = read();
    expect(converted.type).toBe(FieldType.IMAGE_CHOICE_FIELD);
    expect(converted.options).toEqual(['A', 'B']);
    expect(converted.optionImages).toEqual(['', '']);
  });

  it('converting to a slider never carries a text answer key', () => {
    const text: FieldData = {
      id: 't1', type: FieldType.TEXT_INPUT_FIELD, label: 'Q',
      grading: { mode: 'text', pointValue: 1, acceptedAnswers: ['5'] },
    };
    const { store, read } = seed([text]);
    store.getState().convertFieldType('p1', 't1', FieldType.SLIDER_FIELD);
    const [converted] = read();
    expect(converted.type).toBe(FieldType.SLIDER_FIELD);
    expect(converted.grading).toBeUndefined();
  });
});
