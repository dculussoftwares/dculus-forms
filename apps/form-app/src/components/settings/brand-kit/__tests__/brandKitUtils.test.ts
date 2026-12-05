import { thankYouHtmlToText, thankYouTextToHtml } from '../brandKitUtils';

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
