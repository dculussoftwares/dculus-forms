import { renderHook } from '@testing-library/react';
import { useAIChips } from '../useAIChips';

let mockPages: unknown[] = [];

jest.mock('../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (s: { pages: unknown[] }) => unknown) => selector({ pages: mockPages }),
}));
jest.mock('../useTranslation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// Read tools are left out for small forms (the snapshot is in <current_context>), so a chip that
// tells the model to call one fails. No chip prompt may name an agent tool.
const TOOL_NAMES = /\b(listFields|getField|propose[A-Z]\w*|upsert[A-Z]\w*|add[A-Z]\w*Field|delete[A-Z]\w*)\b/;

describe('useAIChips', () => {
  it('never names agent tools in chip prompts', () => {
    mockPages = [
      { id: 'p1', fields: [{ id: 'a', type: 'TEXT_INPUT_FIELD' }, { id: 'b', type: 'EMAIL_FIELD' }, { id: 'c', type: 'NUMBER_FIELD' }] },
      { id: 'p2', fields: [] },
      { id: 'p3', fields: [] },
    ];
    const { result } = renderHook(() => useAIChips());
    expect(result.current.length).toBeGreaterThan(0);
    for (const chip of result.current) {
      expect(chip.prompt).not.toMatch(TOOL_NAMES);
    }
  });

  it('offers the analyse chip with a context-first prompt', () => {
    mockPages = [{ id: 'p1', fields: [{ id: 'a', type: 'TEXT_INPUT_FIELD', validation: { required: true, maxLength: 5 } }] }];
    const { result } = renderHook(() => useAIChips());
    const analyse = result.current.find((c) => c.key === 'analyseForm');
    expect(analyse).toBeDefined();
    expect(analyse!.prompt).toMatch(/current form context/);
    expect(analyse!.prompt).not.toMatch(TOOL_NAMES);
  });
});
