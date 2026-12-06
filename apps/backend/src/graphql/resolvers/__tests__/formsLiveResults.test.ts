import { describe, it, expect, vi, beforeEach } from 'vitest';

const checkFormAccess = vi.fn();
vi.mock('../formSharing.js', () => ({
  checkFormAccess: (...a: any[]) => checkFormAccess(...a),
  PermissionLevel: { OWNER: 'OWNER', EDITOR: 'EDITOR', VIEWER: 'VIEWER', NO_ACCESS: 'NO_ACCESS' },
}));
const findUnique = vi.fn();
vi.mock('../../../repositories/index.js', () => ({
  formRepository: { findUnique: (...a: any[]) => findUnique(...a) },
}));
vi.mock('../../../services/formService.js');
vi.mock('../../../services/templateService.js');
vi.mock('../../../services/formMetadataService.js');
vi.mock('../../../services/fileUploadService.js');
vi.mock('../../../services/hocuspocus.js');
vi.mock('../../../subscriptions/usageService.js');
vi.mock('../../../services/myResponseService.js');

import { formsResolvers } from '../forms.js';

const Form = (formsResolvers as any).Form;
const editor = { auth: { user: { id: 'u1' }, isAuthenticated: true } } as any;
const anon = { auth: { user: null, isAuthenticated: false } } as any;

describe('Form.liveResultsToken / liveResultsEnabled', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkFormAccess.mockResolvedValue({ hasAccess: true });
    findUnique.mockResolvedValue({ liveResultsEnabled: true, liveResultsToken: 'tok' });
  });

  it('returns the token and flag to EDITOR+', async () => {
    expect(await Form.liveResultsToken({ id: 'f1' }, {}, editor)).toBe('tok');
    expect(await Form.liveResultsEnabled({ id: 'f1' }, {}, editor)).toBe(true);
    expect(checkFormAccess).toHaveBeenCalledWith('u1', 'f1', 'EDITOR');
  });

  it('returns null token when live results are off', async () => {
    findUnique.mockResolvedValue({ liveResultsEnabled: false, liveResultsToken: 'stale' });
    expect(await Form.liveResultsToken({ id: 'f1' }, {}, editor)).toBeNull();
    expect(await Form.liveResultsEnabled({ id: 'f1' }, {}, editor)).toBe(false);
  });

  it('returns null for anonymous callers without touching the database', async () => {
    expect(await Form.liveResultsToken({ id: 'f1' }, {}, anon)).toBeNull();
    expect(await Form.liveResultsEnabled({ id: 'f1' }, {}, anon)).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('returns null for users below EDITOR', async () => {
    checkFormAccess.mockResolvedValue({ hasAccess: false });
    expect(await Form.liveResultsToken({ id: 'f1' }, {}, editor)).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe('Form.liveResultsQuestions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkFormAccess.mockResolvedValue({ hasAccess: true });
    findUnique.mockResolvedValue({ liveResultsEnabled: true, liveResultsToken: 'tok' });
  });

  it('lists the shareable question labels for EDITOR+ only', async () => {
    const parent = {
      id: 'f1',
      formSchema: {
        pages: [
          {
            id: 'p',
            fields: [
              { id: 'a', type: 'text_input_field', label: 'Name' },
              { id: 'b', type: 'radio_field', label: 'Pick', options: ['x', 'y'] },
              { id: 'c', type: 'matrix_field', label: 'Grid', rows: [{ id: 'r', label: 'R' }], columns: [{ id: 'c', label: 'C' }] },
            ],
          },
        ],
      },
    };
    expect(await Form.liveResultsQuestions(parent, {}, editor)).toEqual(['Pick', 'Grid']);
    expect(await Form.liveResultsQuestions(parent, {}, anon)).toBeNull();
  });
});
