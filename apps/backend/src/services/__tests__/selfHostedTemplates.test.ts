import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const findMany = vi.fn();
const createTemplate = vi.fn();
vi.mock('../../lib/prisma.js', () => ({ prisma: { formTemplate: { findMany } } }));
vi.mock('../templateService.js', () => ({ createTemplate }));

const { ensureSelfHostedTemplates } = await import('../selfHostedTemplates.js');
const { loadCatalog } = await import('../../publicTemplates/loadCatalog.js');
const slugs = loadCatalog().map(({ def }) => def.slug);

describe('ensureSelfHostedTemplates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findMany.mockResolvedValue([]);
    createTemplate.mockResolvedValue({});
    vi.stubEnv('DCULUS_EDITION', 'selfhosted');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('does nothing in the cloud edition', async () => {
    vi.stubEnv('DCULUS_EDITION', '');
    expect(await ensureSelfHostedTemplates()).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('adds every built-in template to an empty instance, off the public gallery', async () => {
    expect(await ensureSelfHostedTemplates()).toBe(slugs.length);
    expect(createTemplate.mock.calls.every(([input]) => input.isPublic === false)).toBe(true);
  });

  it('adds only the missing ones', async () => {
    findMany.mockResolvedValue(slugs.slice(1).map((slug) => ({ slug })));
    expect(await ensureSelfHostedTemplates()).toBe(1);
    expect(createTemplate.mock.calls[0][0].slug).toBe(slugs[0]);
  });

  it('never stops the instance from starting', async () => {
    findMany.mockRejectedValue(new Error('db down'));
    await expect(ensureSelfHostedTemplates()).resolves.toBe(0);
  });
});
