import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  FileUploadField,
  FillableFormFieldValidation,
  FILE_UPLOAD_MAX_FILE_SIZE_MB,
  type FormSchema,
} from '@dculus/types';
import {
  createSharedUploads,
  describeUploadFailure,
  describeUploadWait,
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

/** A stand-in XMLHttpRequest the test drives by hand; `last` is the most recent request. */
class FakeXhr {
  static last: FakeXhr;
  method = '';
  url = '';
  withCredentials = false;
  body: unknown;
  status = 0;
  responseText = '';
  upload: { onprogress: ((event: Partial<ProgressEvent>) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  send(body: unknown) {
    this.body = body;
  }
  progress(loaded: number, total: number, lengthComputable = true) {
    this.upload.onprogress?.({ loaded, total, lengthComputable });
  }
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
    this.onload?.();
  }
}

const useFakeXhr = () => vi.stubGlobal('XMLHttpRequest', FakeXhr);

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
  it('posts the file with the form and bot pass in the query, with cookies, and returns the key', async () => {
    useFakeXhr();
    const picked = file();
    const upload = uploadFormResponseFile(picked, 'f1', 'https://api/upload', 'pass-1');
    const xhr = FakeXhr.last;

    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('https://api/upload?type=FormResponse&formId=f1&botPass=pass-1');
    expect(xhr.withCredentials).toBe(true);
    const body = xhr.body as FormData;
    expect(body.get('file')).toBe(picked);
    expect(body.get('type')).toBe('FormResponse');
    expect(body.get('formId')).toBe('f1');

    xhr.respond(200, { key: 'files/form-response/f1/k.pdf' });
    await expect(upload).resolves.toBe('files/form-response/f1/k.pdf');
  });

  it('leaves the bot pass out when there is none', async () => {
    useFakeXhr();
    const upload = uploadFormResponseFile(file(), 'f1', 'https://api/upload', null);
    expect(FakeXhr.last.url).toBe('https://api/upload?type=FormResponse&formId=f1');
    FakeXhr.last.respond(201, { key: 'k' });
    await expect(upload).resolves.toBe('k');
  });

  it('reports the fraction of bytes sent, and nothing when the size is unknown', async () => {
    useFakeXhr();
    const onProgress = vi.fn();
    const upload = uploadFormResponseFile(file(), 'f1', 'u', null, onProgress);
    const xhr = FakeXhr.last;

    xhr.progress(25, 100);
    xhr.progress(10, 0, false);
    xhr.progress(100, 100);
    xhr.respond(200, { key: 'k' });

    await upload;
    expect(onProgress.mock.calls).toEqual([[0.25], [1]]);
  });

  it.each([['onerror'], ['ontimeout'], ['onabort']] as const)(
    'turns a network failure (%s) into a message about the connection',
    async (handler) => {
      useFakeXhr();
      const upload = uploadFormResponseFile(file(), 'f1', 'u', null);
      FakeXhr.last[handler]?.();
      await expect(upload).rejects.toThrow(/"cv\.pdf".*check your connection/);
    }
  );

  it('asks for a new bot pass when the server wants one', async () => {
    useFakeXhr();
    const upload = uploadFormResponseFile(file(), 'f1', 'u', null);
    FakeXhr.last.respond(403, { code: 'BOT_CHECK_REQUIRED' });
    await expect(upload).rejects.toBeInstanceOf(BotChallengeError);
  });

  it.each([
    [413, { code: 'FILE_TOO_LARGE' }, /too large/],
    [429, {}, /Too many uploads/],
    [503, { code: 'UPLOAD_BUSY' }, /busy/],
    [403, { error: 'Form has reached its maximum response limit' }, /maximum response limit/],
    [502, '<html>Bad gateway</html>', /error 502/],
  ])('explains a %i rejection', async (status, body, expected) => {
    useFakeXhr();
    const upload = uploadFormResponseFile(file(), 'f1', 'u', null);
    FakeXhr.last.respond(status, body);
    await expect(upload).rejects.toThrow(expected);
  });

  it('fails clearly when a success carries no key', async () => {
    useFakeXhr();
    const upload = uploadFormResponseFile(file(), 'f1', 'u', null);
    FakeXhr.last.respond(200, 'not json');
    await expect(upload).rejects.toThrow(/Could not upload "cv\.pdf"/);
  });
});

describe('createSharedUploads', () => {
  const deferred = () => {
    let resolve!: (key: string) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<string>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  it('runs one upload per file and tells every listener its progress', async () => {
    const share = createSharedUploads();
    const pending = deferred();
    let report!: (fraction: number) => void;
    const start = vi.fn((onProgress: (fraction: number) => void) => {
      report = onProgress;
      return pending.promise;
    });
    const picked = file();
    const chip = vi.fn();
    const submit = vi.fn();

    const first = share(picked, start, { onProgress: chip });
    report(0.3);
    // A submit while the upload is still running reuses it, and hears the latest progress at once.
    const second = share(picked, vi.fn(), { onProgress: submit });
    expect(submit).toHaveBeenCalledWith(0.3);
    report(0.8);
    pending.resolve('k');

    await expect(first).resolves.toBe('k');
    expect(second).toBe(first);
    expect(start).toHaveBeenCalledTimes(1);
    expect(chip.mock.calls).toEqual([[0.3], [0.8]]);
    expect(submit.mock.calls).toEqual([[0.3], [0.8]]);
  });

  it('works for callers without a progress listener', async () => {
    const share = createSharedUploads();
    const picked = file();
    const first = share(picked, () => Promise.resolve('k'));
    await expect(share(picked, () => Promise.resolve('other'))).resolves.toBe('k');
    await expect(first).resolves.toBe('k');
  });

  it('forgets a failed upload so trying again starts a new one', async () => {
    const share = createSharedUploads();
    const picked = file();
    await expect(share(picked, () => Promise.reject(new Error('busy')))).rejects.toThrow('busy');
    await expect(share(picked, () => Promise.resolve('k'))).resolves.toBe('k');
  });

  it('turns a start that throws into a rejected upload', async () => {
    const share = createSharedUploads();
    await expect(
      share(file(), () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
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

describe('upload activity', () => {
  const pending = () => {
    let resolve!: (key: string) => void;
    let reject!: (error: Error) => void;
    let report!: (fraction: number) => void;
    const start = (onProgress: (fraction: number) => void) => {
      report = onProgress;
      return new Promise<string>((res, rej) => {
        resolve = res;
        reject = rej;
      });
    };
    return { start, resolve: (k: string) => resolve(k), reject: (e: Error) => reject(e), report: (f: number) => report(f) };
  };

  it('counts uploads in progress and weighs their progress by size', async () => {
    const share = createSharedUploads();
    expect(share.getSnapshot()).toEqual({ count: 0, fraction: null });

    const small = pending();
    const big = pending();
    const a = share(file('a.pdf', 100), small.start);
    void share(file('b.pdf', 300), big.start);
    expect(share.getSnapshot()).toEqual({ count: 2, fraction: null });

    small.report(1);
    expect(share.getSnapshot()).toEqual({ count: 2, fraction: 0.25 });
    big.report(0.5);
    expect(share.getSnapshot().fraction).toBeCloseTo(0.625);

    small.resolve('k-a');
    await a;
    expect(share.getSnapshot().count).toBe(1);
  });

  it('goes back to idle once an upload settles, failed or not', async () => {
    const share = createSharedUploads();
    const failing = pending();
    const upload = share(file(), failing.start);
    failing.reject(new Error('busy'));
    await expect(upload).rejects.toThrow('busy');
    expect(share.getSnapshot()).toEqual({ count: 0, fraction: null });
  });

  it('notifies only when the count or the whole percentage changes, keeping the snapshot stable', () => {
    const share = createSharedUploads();
    const watcher = vi.fn();
    share.subscribe(watcher);
    const one = pending();
    void share(file('a.pdf', 1000), one.start);
    expect(watcher).toHaveBeenCalledTimes(1);

    one.report(0.101);
    const snapshot = share.getSnapshot();
    one.report(0.104);
    expect(watcher).toHaveBeenCalledTimes(2);
    expect(share.getSnapshot()).toBe(snapshot);
  });

  it('does not count a joined upload twice', () => {
    const share = createSharedUploads();
    const one = pending();
    const picked = file();
    void share(picked, one.start);
    void share(picked, one.start);
    expect(share.getSnapshot().count).toBe(1);
  });

  it('describes the wait for the submit overlay', () => {
    expect(describeUploadWait({ count: 1, fraction: null })).toBe('Waiting for 1 file to upload…');
    expect(describeUploadWait({ count: 2, fraction: 0.409 })).toBe('Waiting for 2 files to upload… 40%');
  });
});

describe('uploadPendingFiles: naming the field', () => {
  it('says which question a failed upload belongs to', async () => {
    const upload = vi.fn().mockRejectedValue(new Error('"cv.pdf" is too large.'));
    await expect(uploadPendingFiles({ cv: [file()] }, upload, (id) => (id === 'cv' ? 'Your CV' : undefined))).rejects.toThrow(
      '“Your CV”: "cv.pdf" is too large.'
    );
  });

  it('leaves a bot challenge and an unlabelled field as they are', async () => {
    const challenge = new BotChallengeError('required');
    await expect(uploadPendingFiles({ cv: [file()] }, vi.fn().mockRejectedValue(challenge), () => 'CV')).rejects.toBe(challenge);
    await expect(uploadPendingFiles({ cv: [file()] }, vi.fn().mockRejectedValue(new Error('busy')), () => undefined)).rejects.toThrow(
      /^busy$/
    );
  });
});
