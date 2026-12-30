import { describe, expect, it } from 'vitest';
import { findFieldByReference, plainTextToEmailHtml } from './emailMessage';

const fields = (reference: string) => (reference === 'Full name' ? { id: 'f1', label: 'Full "name"' } : null);

describe('plainTextToEmailHtml', () => {
  it('escapes text and keeps paragraphs and line breaks', () => {
    expect(plainTextToEmailHtml('a <b>\nc\r\n\r\nd', null)).toEqual({ html: '<p>a &lt;b&gt;<br>c</p><p>d</p>' });
    expect(plainTextToEmailHtml('   ', null)).toEqual({ html: '<p></p>' });
  });

  it('turns {{Field label}} into the mention the editor and the email step read', () => {
    const result = plainTextToEmailHtml('Hi {{ Full name }}!', fields) as { html: string };
    expect(result.html).toMatch(/^<p>Hi <span data-lexical-beautiful-mention="true"/);
    expect(result.html).toContain('data-lexical-beautiful-mention-value="f1"');
    expect(result.html).not.toContain('"name"');
    expect(result.html).toMatch(/<\/span>!<\/p>$/);
  });

  it('refuses a placeholder that matches no field, or any in an email without a response', () => {
    expect(plainTextToEmailHtml('Hi {{Nope}}', fields)).toEqual({ error: 'unknownField', reference: 'Nope' });
    expect(plainTextToEmailHtml('Hi {{Full name}}', null)).toEqual({ error: 'noResponse' });
  });
});

describe('findFieldByReference', () => {
  const fields = [{ id: 'f1', label: 'Full name?' }, { id: 'f2', label: 'Work email' }, { id: 'f3', label: 'Home email' }, { id: 'f4', label: 'உங்கள் பெயர்' }, { id: 'g1' }];
  it.each([
    ['f2', 'f2'],
    ['full NAME', 'f1'],
    ['name', 'f1'],
    ['உங்கள் பெயர்?', 'f4'],
    ['email', undefined],
    ['??', undefined],
    ['Phone', undefined],
  ])('%s', (reference, id) => expect(findFieldByReference(fields, reference)?.id).toBe(id));
});
