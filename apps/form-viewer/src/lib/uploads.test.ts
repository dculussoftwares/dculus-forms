import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  FileUploadField,
  FillableFormFieldValidation,
  FILE_UPLOAD_MAX_FILE_SIZE_MB,
  type FormSchema,
} from '@dculus/types';
import {
  describeUploadFailure,
  hasPendingFiles,
  uploadFormResponseFile,
  uploadPendingFiles,
  validateFiles,
} from './uploads';
import { BotChallengeError } from './turnstile';

const file = (name = 'cv.pdf', size = 10, type = 'application/pdf') =>
  new File([new Uint8Array(size)], name, { type });

const schema = (field: FileUploadField): FormSchema =>
  ({ pages: [{ id: 'p1', title: '', order: 0, fields: [field] }] }) as unknown as FormSchema;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('validateFiles', () => {
  const optional = new FillableFormFieldValidation(false);

  it('accepts files within the field limits', () => {
    const field = new FileUploadField('cv', 'CV', '', '', optional, ['application/pdf'], 2, 1);
    expect(validateFiles({ cv: [file()] }, schema(field))).toBeNull();
  });

  it('names a file over the size limit', () => {
    const field = new FileUploadField('cv', 'CV', '', '', optional, [], 1, 1);
    expect(validateFiles({ cv: [file('big.pdf', 2 * 1024 * 1024)] }, schema(field))).toMatch(/"big\.pdf" exceeds/);
  });

  it('names a file of a type the field does not allow', () => {
    const field = new FileUploadField('cv', 'CV', '', '', optional, ['image/*'], 2, 1);
    expect(validateFiles({ cv: [file()] }, schema(field))).toMatch(/unsupported type/);
  });

  it('ignores stored keys', () => {
    const field = new FileUploadField('cv', 'CV', '', '', optional, ['image/*'], 1, 1);
    expect(validateFiles({ cv: ['files/form-response/f/cv.pdf'] }, schema(field))).toBeNull();
  });
});

describe('describeUploadFailure', () => {
  it.each([
    [413, {}, `at most ${FILE_UPLOAD_MAX_FILE_SIZE_MB} MB`],
    [429, {}, 'Too many uploads'],
    [503, {}, 'busy'],
    [403, { error: 'Form has reached its maximum response limit' }, 'maximum response limit'],
    [500, {}, 'error 500'],
  ])('explains a %i', (status, body, expected) => {
    expect(describeUploadFailure(file(), status, body)).toContain(expected);
  });
});

describe('uploadFormResponseFile', () => {
  it('posts the file with the form and bot pass in the query and returns the key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { key: 'files/form-response/f1/k.pdf' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(uploadFormResponseFile(file(), 'f1', 'https://api/upload', 'pass-1')).resolves.toBe(
      'files/form-response/f1/k.pdf'
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api/upload?type=FormResponse&formId=f1&botPass=pass-1');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
  });

  it('turns a network failure into a message about the connection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(uploadFormResponseFile(file(), 'f1', 'u', null)).rejects.toThrow(/check your connection/);
  });

  it('asks for a new bot pass when the server wants one', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(403, { code: 'BOT_CHECK_REQUIRED' })));
    await expect(uploadFormResponseFile(file(), 'f1', 'u', null)).rejects.toBeInstanceOf(BotChallengeError);
  });

  it('explains a rejection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(413, { code: 'FILE_TOO_LARGE' })));
    await expect(uploadFormResponseFile(file(), 'f1', 'u', null)).rejects.toThrow(/too large/);
  });
});

describe('uploadPendingFiles', () => {
  it('swaps each File for its key and keeps everything else', async () => {
    const picked = file();
    const upload = vi.fn().mockResolvedValue('files/form-response/f1/new.pdf');
    await expect(
      uploadPendingFiles({ cv: ['files/form-response/f1/old.pdf', picked], name: 'Ada' }, upload)
    ).resolves.toEqual({ cv: ['files/form-response/f1/old.pdf', 'files/form-response/f1/new.pdf'], name: 'Ada' });
    expect(upload).toHaveBeenCalledWith(picked);
    expect(hasPendingFiles({ cv: [picked] })).toBe(true);
    expect(hasPendingFiles({ cv: ['k'] })).toBe(false);
  });
});
