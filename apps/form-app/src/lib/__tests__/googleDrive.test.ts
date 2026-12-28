import { createGoogleDriveFolder } from '../googleDrive';

const originalFetch = global.fetch;

const respond = (ok: boolean, status: number, body: unknown) =>
  jest.fn().mockResolvedValue({ ok, status, json: async () => body });

afterEach(() => {
  global.fetch = originalFetch;
});

describe('createGoogleDriveFolder', () => {
  it('creates a folder under the given parent', async () => {
    const fetchMock = respond(true, 200, { id: 'f1', name: 'Reports' });
    global.fetch = fetchMock as any;

    await expect(createGoogleDriveFolder('tok', 'Reports', 'parent-1')).resolves.toEqual({ id: 'f1', name: 'Reports' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/drive/v3/files');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body)).toEqual({
      name: 'Reports',
      mimeType: 'application/vnd.google-apps.folder',
      parents: ['parent-1'],
    });
  });

  it('creates in My Drive when there is no parent', async () => {
    const fetchMock = respond(true, 200, { id: 'f1', name: 'Reports' });
    global.fetch = fetchMock as any;

    await createGoogleDriveFolder('tok', 'Reports');

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('parents');
  });

  it('throws when Drive rejects the request', async () => {
    global.fetch = respond(false, 403, {}) as any;

    await expect(createGoogleDriveFolder('tok', 'Reports')).rejects.toThrow('403');
  });
});
