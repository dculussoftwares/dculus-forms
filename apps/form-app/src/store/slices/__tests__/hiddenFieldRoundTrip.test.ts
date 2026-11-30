/**
 * A hidden field's URL parameter and fallback value must survive every hop of the
 * builder's Y.js plumbing: creation, the rebuild every reorder / duplicate / move
 * goes through (serializeFieldToYMap -> extractFieldData) and the reload.
 */
jest.unmock('@dculus/types');
jest.mock('../../../lib/config', () => ({ getWebSocketUrl: () => '' }));
jest.mock('../../../lib/auth-client', () => ({ getBearerToken: () => '' }));

import * as Y from 'yjs';
import { FieldType, HiddenField, deserializeFormField } from '@dculus/types';
import { createFormField, createYJSFieldMap, serializeFieldToYMap } from '../../helpers/fieldHelpers';
import { extractFieldData } from '../../collaboration/CollaborationManager';

const attach = <T extends Y.AbstractType<any>>(type: T): T => {
  new Y.Doc().getMap('root').set('value', type);
  return type;
};

describe('hidden field Y.js round trip', () => {
  it('creates a never-required field that keeps its param name and fallback', () => {
    const field = createFormField(FieldType.HIDDEN_FIELD, {
      label: 'Source',
      paramName: 'utm_source',
      defaultValue: 'direct',
      required: true,
    }) as HiddenField;
    expect(field).toBeInstanceOf(HiddenField);
    expect(field.paramName).toBe('utm_source');
    expect(field.defaultValue).toBe('direct');
    expect(field.validation.required).toBe(false);
  });

  it('survives a rebuild and a reload', () => {
    const original = createFormField(FieldType.HIDDEN_FIELD, {
      label: 'Source',
      paramName: 'utm_source',
      defaultValue: 'direct',
    });
    const rebuilt = attach(createYJSFieldMap(extractFieldData(attach(serializeFieldToYMap(original)))));
    const reloaded = deserializeFormField(extractFieldData(rebuilt)) as HiddenField;
    expect(reloaded).toBeInstanceOf(HiddenField);
    expect(reloaded.paramName).toBe('utm_source');
    expect(reloaded.defaultValue).toBe('direct');
    expect(reloaded.label).toBe('Source');
  });

  it('leaves the key absent when no param name is set', () => {
    const map = attach(serializeFieldToYMap(createFormField(FieldType.HIDDEN_FIELD, { label: 'Ref' })));
    expect(map.has('paramName')).toBe(false);
    expect(extractFieldData(map).paramName).toBeUndefined();
  });
});
