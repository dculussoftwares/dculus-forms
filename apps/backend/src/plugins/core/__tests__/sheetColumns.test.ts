import { describe, it, expect } from 'vitest';
import {
  bootstrapColumnsFromHeader,
  type SchemaFieldInfo,
} from '../sheetColumns.js';

const field = (id: string, label: string, deleted = false): SchemaFieldInfo => ({ id, label, deleted });

describe('bootstrapColumnsFromHeader', () => {
  it('matches uniquely labelled columns to fields and keeps unmatched ones as blank placeholders', () => {
    const columns = bootstrapColumnsFromHeader(
      ['Name', 'Removed', 'Submitted At', 'Response ID'],
      [field('name', 'Name')]
    );

    expect(columns.map((c) => c.id)).toEqual(['name', '__unknown:1', '__submittedAt', '__responseId']);
  });

  it('does not claim a field for a label shared by several fields', () => {
    const columns = bootstrapColumnsFromHeader(
      ['Phone', 'Phone', 'Submitted At', 'Response ID'],
      [field('b', 'Phone'), field('a', 'Phone')]
    );

    expect(columns.map((c) => c.id)).toEqual(['__unknown:0', '__unknown:1', '__submittedAt', '__responseId']);
  });

  it('takes the trailing columns as the fixed ones when a form field has the same label', () => {
    const columns = bootstrapColumnsFromHeader(
      ['Response ID', 'Name', 'Submitted At', 'Response ID'],
      [field('rid', 'Response ID'), field('name', 'Name')]
    );

    expect(columns.map((c) => c.id)).toEqual(['rid', 'name', '__submittedAt', '__responseId']);
  });
});
