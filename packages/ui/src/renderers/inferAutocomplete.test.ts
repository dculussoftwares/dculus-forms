import { describe, expect, it } from 'vitest';
import { inferAutocomplete } from './FormFieldRenderer';

describe('inferAutocomplete', () => {
  it.each([
    ['Name', 'name'],
    ['Full name', 'name'],
    ['First name', 'given-name'],
    ['Surname', 'family-name'],
    ['Address', 'street-address'],
    ['Postal code', 'postal-code'],
    ['Company', 'organization'],
  ])('maps "%s" to %s', (label, token) => {
    expect(inferAutocomplete(label)).toBe(token);
  });

  it('leaves ambiguous or unrelated labels alone, so autofill never guesses wrong', () => {
    for (const label of ['Name of your pet', 'Email address of your boss', 'Favourite colour', '', undefined]) {
      expect(inferAutocomplete(label)).toBeUndefined();
    }
  });
});
