import type { Automation } from '../AutomationCard';
import { filterAutomations } from '../automationFilters';

jest.mock('../AutomationCard', () => ({}));

const make = (id: string, rest: Partial<Automation>) => ({ id, ...rest }) as Automation;
const list = [
  make('on', { status: 'ACTIVE' }),
  make('failing', { status: 'ACTIVE', consecutiveFailureCount: 2 }),
  make('partial', { status: 'PAUSED', lastRunStatus: 'PARTIAL' }),
  make('draft', { status: 'DRAFT' }),
];
const ids = (filter: Parameters<typeof filterAutomations>[1]) => filterAutomations(list, filter).map((a) => a.id);

test('filters automations by what the user would look for', () => {
  expect(ids('all')).toHaveLength(4);
  expect(ids('on')).toEqual(['on', 'failing']);
  expect(ids('paused')).toEqual(['partial', 'draft']);
  expect(ids('attention')).toEqual(['failing', 'partial']);
});
