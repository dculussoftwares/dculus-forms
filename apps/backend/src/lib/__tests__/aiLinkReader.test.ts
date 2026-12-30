import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../safeFetch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../safeFetch.js')>()),
  safeFetch: vi.fn(),
}));

import { z } from 'zod';
import { buildNewField, fieldSettingsShape } from '../aiFieldInput.js';
import { createLinkTools, findLinks, pageText, parseGoogleForm } from '../aiLinkReader.js';
import { safeFetch, UnsafeUrlError } from '../safeFetch.js';

const FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSabcdefghijklmnop/viewform';
const fetchMock = vi.mocked(safeFetch);
const response = (status: number, body = '', headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8' }) =>
  ({ status, statusText: '', headers, body, bodyBuffer: Buffer.from(body), truncated: false });
const read = (url: string, links = [url]) => createLinkTools(links).readLink.execute!({ url }, { toolCallId: 't', messages: [] } as any) as Promise<any>;

const choice = (label: string, goTo: number | null = null, other = 0) => [label, null, goTo, null, other];
const googleForm = (items: unknown[], { title = 'Survey', description = 'About us', email = 1 }: { title?: string; description?: string | null; email?: number } = {}) =>
  `<html><title>x</title><script nonce="a">var FB_PUBLIC_LOAD_DATA_ = ${JSON.stringify([
    null,
    [description, items, null, null, null, null, null, null, title, null, [null, null, null, 2, null, null, email]],
    '/forms',
  ])};</script></html>`;

beforeEach(() => fetchMock.mockReset());

describe('findLinks', () => {
  it.each([
    ['Copy https://forms.gle/AbC1, please', ['https://forms.gle/AbC1']],
    ['forms.gle/AbC1', ['https://forms.gle/AbC1']],
    ['(see www.acme.com/event.)', ['https://www.acme.com/event']],
    ['http://acme.com/a#part and http://acme.com/a', ['https://acme.com/a']],
    ['rebuild “https://forms.gle/AbC1”…', ['https://forms.gle/AbC1']],
    ['(https://en.wikipedia.org/wiki/Jazz_(music)).', ['https://en.wikipedia.org/wiki/Jazz_(music)']],
    ['[https://acme.com/a](https://acme.com/a)', ['https://acme.com/a']],
    ['https://user:pw@acme.com', []],
    ['add an email field for anna@acme.com', []],
  ])('%s', (text, links) => expect(findLinks([text])).toEqual(links));
});

describe('parseGoogleForm', () => {
  it('reads every question type with its options, limits and required flag', () => {
    const grid = (label: string, several: 0 | 1) => [9, [['Bad'], ['Good']], 1, [label], null, null, null, null, null, null, null, [several]];
    const form = parseGoogleForm(googleForm([
      [1, 'Name', 'As on your ID', 0, [[1, null, 1]]],
      [1, 'Work email', null, 0, [[1, null, 0, null, [[2, 102, null, 'Enter an email']]]]],
      [1, 'Site', null, 0, [[1, null, 0, null, [[2, 103]]]]],
      [1, 'Age', null, 0, [[1, null, 0, null, [[1, 9, ['']]]]]],
      [1, 'Story', null, 1, [[1, null, 0]]],
      [1, 'Pick one', null, 2, [[1, [choice('A'), choice('B')], 1]]],
      [1, 'Pick from list', null, 3, [[1, [choice('C'), choice('E')], 0]]],
      [1, 'Pick many', null, 4, [[1, [choice('D'), choice('', null, 1)], 0]]],
      [1, 'Likely?', null, 5, [[1, [['0'], ['1'], ['2'], ['3']], 0, ['No', 'Yes']]]],
      [1, 'Rate each', null, 7, [grid('Food', 0), grid('Room', 0)]],
      [1, 'Day', null, 9, [[1, null, 0]]],
      [1, 'Hour', null, 10, [[1, null, 0]]],
      [1, 'CV', null, 13, [[1, null, 0]]],
      [1, 'Stars', null, 18, [[1, [['1'], ['2'], ['3'], ['4'], ['5']], 0]]],
    ]))!;
    expect(form).toMatchObject({ source: 'google_form', title: 'Survey', description: 'About us' });
    expect(form.sections).toHaveLength(1);
    expect(form.sections[0].questions).toEqual([
      { label: 'Name', type: 'text', required: true, hint: 'As on your ID' },
      { label: 'Work email', type: 'email' },
      { label: 'Site', type: 'url' },
      { label: 'Age', type: 'number' },
      { label: 'Story', type: 'textarea' },
      { label: 'Pick one', type: 'radio', required: true, options: ['A', 'B'] },
      { label: 'Pick from list', type: 'select', options: ['C', 'E'] },
      { label: 'Pick many', type: 'checkbox', options: ['D', 'Other'] },
      { label: 'Likely?', type: 'rating', ratingStyle: 'scale', min: 0, max: 3, lowLabel: 'No', highLabel: 'Yes' },
      { label: 'Rate each', type: 'matrix', required: true, rows: ['Food', 'Room'], columns: ['Bad', 'Good'] },
      { label: 'Day', type: 'date' },
      { label: 'Hour', type: 'time' },
      { label: 'CV', type: 'file' },
      { label: 'Stars', type: 'rating', ratingStyle: 'stars', max: 5 },
    ]);
    expect(form.notImported).toEqual([expect.stringContaining('"Other"')]);
  });

  it('splits sections and says what a link does not carry over', () => {
    const form = parseGoogleForm(googleForm([
      [1, 'Coming?', null, 2, [[1, [choice('Yes', 55), choice('No', -3)], 1]]],
      [55, 'Travel', 'How you get here', 8],
      [1, 'Map', null, 11],
      [1, 'Please read', 'House rules', 6],
      [1, 'Skills', null, 7, [[1, [['Low'], ['High']], 0, ['SQL'], null, null, null, null, null, null, null, [1]]]],
      [1, 'Hologram', null, 99, [[1, null, 0]]],
    ]))!;
    expect(form.sections.map((s) => [s.title, s.description, s.questions.map((q) => q.label)])).toEqual([
      [undefined, undefined, ['Coming?']],
      ['Travel', 'How you get here', ['Skills']],
    ]);
    const lost = form.notImported.join('\n');
    for (const part of ['jumps', 'pictures', 'Please read', 'several answers per row', 'Hologram']) expect(lost).toContain(part);
  });

  it.each([2, 3])('adds the email the form itself collects (%i)', (email) => {
    const form = parseGoogleForm(googleForm([[1, 'Name', null, 0, [[1, null, 0]]]], { email }))!;
    expect(form.sections[0].questions[0]).toEqual({ label: 'Email', type: 'email', required: true });
  });

  it('returns only what addFields accepts, and says what changed', () => {
    const grid = (label: string) => [9, Array.from({ length: 12 }, (_, i) => [`C${i}`]), 0, [label]];
    const form = parseGoogleForm(googleForm([
      [1, 'Terms', null, 4, [[1, [choice('I agree')], 1, null, [[7, 200, ['1']]]]]],
      [1, 'Consent', null, 4, [[1, [choice(`I agree that ${'x'.repeat(60)}`)], 1]]],
      [1, 'Empty list', null, 3, [[1, [choice('')], 0]]],
      [1, 'Short scale', null, 5, [[1, [['0'], ['1'], ['2']], 0, ['Bad', 'Good']]]],
      [1, 'Big grid', null, 7, Array.from({ length: 25 }, (_, i) => grid(i === 0 ? 'r'.repeat(130) : `R${i}`))],
      [1, 'Rate', null, 5, [[1, [['1'], ['2'], ['3']], 0, ['l'.repeat(80), '']]]],
      [2, 'T'.repeat(70), null, 8],
      [1, 'After', null, 0, [[1, null, 0]]],
      [3, 'Privacy notice', 'We keep your data.', 8],
    ]))!;
    const [first, second] = form.sections;
    expect(first.questions).toMatchObject([
      { label: 'Terms', type: 'yesNo', yesLabel: 'I agree', required: true },
      { label: 'Consent', type: 'yesNo', hint: expect.stringContaining('I agree that') },
      { label: 'Short scale', type: 'radio', options: ['0 - Bad', '1', '2 - Good'] },
      { label: 'Big grid', type: 'matrix' },
      { label: 'Rate', type: 'rating' },
    ]);
    expect(second.title).toHaveLength(50);
    for (const { label, type, ...settings } of form.sections.flatMap((section) => section.questions)) {
      const checked = z.object(fieldSettingsShape).strict().safeParse(settings);
      expect(checked.error, label).toBeUndefined();
      expect(buildNewField({ label, type, ...settings } as any)).not.toHaveProperty('error');
    }
    const lost = form.notImported.join('\n');
    for (const part of ['single option of "Terms"', 'Empty list', 'rows after the first 20', 'columns after the first 10', 'full wording of "TTT', 'Privacy notice']) {
      expect(lost).toContain(part);
    }
  });

  it('keeps the answer limits it can and reports the other rules', () => {
    const form = parseGoogleForm(googleForm([
      [1, 'Bio', null, 1, [[1, null, 0, null, [[6, 202, ['400']]]]]],
      [1, 'Up to two', null, 4, [[1, [choice('A'), choice('B'), choice('C')], 0, null, [[7, 201, ['2']]]]]],
      [1, 'Age', null, 0, [[1, null, 0, null, [[1, 1, ['18']]]]]],
      [1, 'Code', null, 0, [[1, null, 0, null, [[4, 299, ['^A']]]]]],
    ]))!;
    expect(form.sections[0].questions).toMatchObject([{ type: 'textarea', max: 400 }, { type: 'checkbox', max: 2 }, { type: 'number' }, { type: 'text' }]);
    expect(form.notImported).toEqual(['the answer rule on "Age"', 'the answer rule on "Code"']);
  });

  it('stops at a size limit and says where', () => {
    const form = parseGoogleForm(googleForm(Array.from({ length: 200 }, (_, i) => [i, `Q${i} ${'x'.repeat(280)}`, null, 0, [[1, null, 0]]])))!;
    expect(JSON.stringify(form).length).toBeLessThan(32_000);
    expect(form.notImported.join()).toContain('too long');
  });

  it.each([
    ['a closed form', '<title>Survey</title><p>No longer accepting responses</p>'],
    ['a changed format', '<script>var FB_PUBLIC_LOAD_DATA_ = [null,{"a":1}];</script>'],
    ['broken data', '<script>var FB_PUBLIC_LOAD_DATA_ = [null,];</script>'],
    ['no questions', googleForm([])],
  ])('returns null for %s', (_name, html) => expect(parseGoogleForm(html)).toBeNull());
});

describe('pageText', () => {
  it('keeps the content and drops scripts and navigation', () => {
    const page = pageText(`<title>Jazz</title><nav>Menu</nav><main><h1>Jazz Night</h1><p>${'Doors at 19:00. '.repeat(20)}</p></main><script>evil()</script>`);
    expect(page.title).toBe('Jazz');
    expect(page.text).toMatch(/^Jazz Night\nDoors at 19:00\./);
    expect(page.text).not.toMatch(/Menu|evil/);
  });

  it('keeps the header of an article, where its date and place are', () => {
    const { text } = pageText(`<header>Site</header><article><header><h1>Jazz</h1><p>12 May, Harbour Hall</p></header><p>${'word '.repeat(80)}</p></article>`);
    expect(text).toContain('12 May, Harbour Hall');
    expect(text).not.toContain('Site');
  });

  it('cuts off a page made of endless tags', () => {
    const { text } = pageText('<div><p>a</p></div>'.repeat(150_000));
    expect(text.length).toBeLessThan(40_000);
  });
});

describe('readLink', () => {
  const survey = googleForm([[1, 'Name', null, 0, [[1, null, 0]]]]);

  it('follows a short link and always refuses private networks', async () => {
    fetchMock.mockResolvedValueOnce(response(302, '', { location: `${FORM_URL}?usp=send_form` })).mockResolvedValueOnce(response(200, survey));
    expect(await read('https://forms.gle/AbC1')).toMatchObject({ source: 'google_form', title: 'Survey' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, options] of fetchMock.mock.calls) expect(options).toMatchObject({ allowLocal: false, allowPrivateNetwork: false });
  });

  it('opens the public page when the user pasted the editor address', async () => {
    fetchMock.mockResolvedValue(response(200, survey));
    await read('https://docs.google.com/forms/d/1abcdefghijklmnopqrstuvwxyz/edit');
    expect(fetchMock.mock.calls[0][0]).toBe('https://docs.google.com/forms/d/1abcdefghijklmnopqrstuvwxyz/viewform');
  });

  it('opens only links the user wrote', async () => {
    expect((await read('https://evil.example/log', ['https://acme.com/'])).error).toContain('Only links the user wrote');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('opens at most three links per message', async () => {
    fetchMock.mockResolvedValue(response(404));
    const tools = createLinkTools(['https://acme.com/']);
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await tools.readLink.execute!({ url: 'https://acme.com' }, {} as any) as any);
    expect(results[3].error).toContain('At most 3');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not request forms that only JavaScript can draw', async () => {
    expect((await read('https://acme.typeform.com/to/x')).error).toContain('provider');
    expect((await read('https://forms.office.com/r/x')).error).toContain('provider');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['closed form', FORM_URL, response(200, '<title>Closed</title>'), 'closed, private'],
    ['missing page', 'https://acme.com/x', response(404), 'no page'],
    ['sign-in', 'https://acme.com/x', response(401), 'sign-in'],
    ['server error', 'https://acme.com/x', response(500), '500'],
    ['file', 'https://acme.com/x', response(200, 'x'.repeat(500), { 'content-type': 'application/pdf' }), 'file'],
    ['empty shell', 'https://acme.com/x', response(200, '<div id="root"></div>'), 'almost no readable text'],
    ['redirect loop', 'https://acme.com/x', response(302, '', { location: 'https://acme.com/x' }), 'too many times'],
  ])('explains a %s and asks for the questions', async (_name, url, res, reason) => {
    fetchMock.mockResolvedValue(res);
    const { error } = await read(url);
    expect(error).toContain(reason);
    expect(error).toContain('paste the questions');
  });

  it('explains a form behind a Google sign-in', async () => {
    fetchMock
      .mockResolvedValueOnce(response(302, '', { location: 'https://accounts.google.com/v3/signin' }))
      .mockResolvedValueOnce(response(200, `<p>${'Sign in to continue. '.repeat(30)}</p>`));
    expect((await read(FORM_URL)).error).toContain('needs a sign-in');
  });

  it('gives no network detail when a link is refused or fails', async () => {
    fetchMock.mockRejectedValueOnce(new UnsafeUrlError('URL resolves to a private or reserved address'));
    const refused = await read('https://intranet.acme.com/');
    fetchMock.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.5:443'));
    const failed = await read('https://intranet.acme.com/');
    expect(refused.error).toBe(failed.error);
    expect(failed.error).not.toMatch(/10\.0|private/);
  });

  it('does not call a form closed when its page was cut off', async () => {
    fetchMock.mockResolvedValue({ ...response(200, '<script>var FB_PUBLIC_LOAD_DATA_ = [null,'), truncated: true });
    expect((await read(FORM_URL)).error).toContain('did not load completely');
  });

  it('reads pages in their own character set', async () => {
    const body = Buffer.concat([Buffer.from('<main>'), Buffer.from('Caf\xe9 '.repeat(60), 'latin1'), Buffer.from('</main>')]);
    fetchMock.mockResolvedValue({ ...response(200, body.toString('utf8'), { 'content-type': 'text/html; charset=windows-1252' }), bodyBuffer: body });
    expect((await read('https://acme.com/cafe')).text).toContain('Café');
  });

  it('marks a long page as shortened', async () => {
    fetchMock.mockResolvedValue(response(200, `<main>${'word '.repeat(9000)}</main>`));
    const page = await read('https://acme.com/long');
    expect(page.shortened).toBe(true);
    expect(page.text.length).toBeLessThanOrEqual(12_000);
  });
});
