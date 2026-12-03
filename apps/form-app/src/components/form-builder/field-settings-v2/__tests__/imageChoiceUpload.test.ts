import { resolveUploadTarget } from '../imageChoiceUpload';

describe('resolveUploadTarget', () => {
  it('keeps the position when the option has not moved', () => {
    expect(resolveUploadTarget(1, 'Dog', ['Cat', 'Dog'], true)).toBe(1);
  });

  it('follows the option by name when an earlier option was removed', () => {
    expect(resolveUploadTarget(2, 'Bird', ['Dog', 'Bird'], true)).toBe(1);
  });

  it('drops the result when the option is gone', () => {
    expect(resolveUploadTarget(1, 'Dog', ['Cat', 'Bird'], true)).toBe(-1);
  });

  it('drops the result when another field is now being edited', () => {
    expect(resolveUploadTarget(0, 'Cat', ['Cat', 'Dog'], false)).toBe(-1);
  });

  it('drops the result for a blank name that moved, and for an ambiguous name', () => {
    expect(resolveUploadTarget(1, '', ['A', 'B'], true)).toBe(-1);
    expect(resolveUploadTarget(5, 'X', ['X', 'Q', 'X'], true)).toBe(-1);
  });
});
