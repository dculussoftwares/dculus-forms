import { isKitNameTaken, thankYouHtmlToText, thankYouTextToHtml, uniqueKitName } from '../brandKitUtils';

jest.mock('../../../../lib/config', () => ({ getCdnEndpoint: () => 'https://cdn.example' }));

describe('thank-you text conversion', () => {
  it('round-trips paragraphs and escapes markup', () => {
    const html = thankYouTextToHtml('Thanks <b>a lot</b> & see you\n\nBye');
    expect(html).toBe('<p>Thanks &lt;b&gt;a lot&lt;/b&gt; &amp; see you</p><p>Bye</p>');
    expect(thankYouHtmlToText(html)).toBe('Thanks <b>a lot</b> & see you\nBye');
  });

  it('reads headings, line breaks and entities as text', () => {
    expect(thankYouHtmlToText('<h2>Done!</h2><p>One<br>Two&nbsp;three</p><script>x()</script>')).toBe(
      'Done!\nOne\nTwo three\nx()'
    );
    expect(thankYouHtmlToText(null)).toBe('');
  });
});

describe('kit names', () => {
  const kits = [
    { id: 'a', name: 'Brand kit' },
    { id: 'b', name: 'Brand kit 2' },
  ];

  it('detects a taken name regardless of case and spacing, ignoring the kit itself', () => {
    expect(isKitNameTaken('  brand KIT ', kits)).toBe(true);
    expect(isKitNameTaken('Brand kit', kits, 'a')).toBe(false);
    expect(isKitNameTaken('Acme', kits)).toBe(false);
  });

  it('picks the next free numbered name', () => {
    expect(uniqueKitName('Brand kit', kits)).toBe('Brand kit 3');
    expect(uniqueKitName('Acme', kits)).toBe('Acme');
  });
});
