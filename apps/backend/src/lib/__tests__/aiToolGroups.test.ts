import { describe, expect, it } from 'vitest';
import { CORE_TOOLS, LINK_TOOLS, READ_TOOLS, TOOL_GROUPS, predictToolGroups } from '../aiToolGroups.js';
import { createFormEditTools } from '../aiFormEditTools.js';

describe('predictToolGroups', () => {
  it.each([
    ['Create a contact us form and send a thank-you email', ['automations']],
    ['show the phone question only if they pick Phone', ['logic']],
    ['close the form after 100 responses', ['settings']],
    ['use our brand kit', ['brand']],
    ['move the email field above the name', ['structure']],
    ['email me when someone submits', ['automations', 'logic']],
    ['add a phone field', []],
  ])('%s', (text, groups) => {
    expect(predictToolGroups([text])).toEqual(expect.arrayContaining(groups));
    expect(predictToolGroups([text])).toHaveLength(groups.length);
  });

  it('looks at the turn a short answer belongs to', () => {
    expect(predictToolGroups(['yes', 'Shall I email you every response?'])).toContain('automations');
  });
});

it('loadTools offers only the groups the turn lacks', () => {
  const tools = (toolGroups: any[]) => createFormEditTools({ pages: [] }, { toolGroups });
  const some = tools(['automations']).loadTools;
  expect(some.description).not.toContain('automations');
  expect((some.inputSchema as any).safeParse({ groups: ['logic'] }).success).toBe(true);
  expect((some.inputSchema as any).safeParse({ groups: ['automations'] }).success).toBe(false);
});

it('lists every tool once', () => {
  const names = [...CORE_TOOLS, ...READ_TOOLS, ...LINK_TOOLS, ...Object.values(TOOL_GROUPS).flat()];
  expect(new Set(names).size).toBe(names.length);
});
