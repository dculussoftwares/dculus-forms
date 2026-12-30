import { renderHook } from '@testing-library/react';
import { useAIChips } from '../useAIChips';
import en from '../../locales/en/aiEditDrawer.json';

let mockState: Record<string, unknown> = {};

jest.mock('../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (s: unknown) => unknown) => selector(mockState),
}));
jest.mock('../useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const field = (id: string, type = 'text_input_field') => ({ id, type });
const keysFor = (pages: unknown[], rest = {}) => {
  mockState = { pages, layout: {}, conditions: [], ...rest };
  return renderHook(() => useAIChips()).result.current.map((chip) => chip.key);
};

describe('useAIChips', () => {
  it('offers whole forms while the form is empty', () => {
    expect(keysFor([{ id: 'p1', fields: [] }])).toEqual(['contactForm', 'eventForm', 'feedbackForm', 'quizForm']);
  });

  it('offers what a built form still lacks', () => {
    const fields = [field('a'), field('b', 'email_field'), field('c')];
    expect(keysFor([{ id: 'p1', fields }])).toEqual(['thankYouEmail', 'notifyMe', 'thankYouPage', 'addLogic']);
    expect(keysFor([{ id: 'p1', fields }, { id: 'p2', fields: [] }], { layout: { thankYouContent: '<p>x</p>' }, conditions: [{ id: 'r' }] }))
      .toEqual(['thankYouEmail', 'notifyMe', 'reviewForm', 'reorganisePages']);
  });

  it('does not offer a thank-you email without an email question', () => {
    expect(keysFor([{ id: 'p1', fields: [field('a')] }])).not.toContain('thankYouEmail');
  });

  it('drops what the chat already set up', () => {
    mockState = { pages: [{ id: 'p1', fields: [field('b', 'email_field')] }], layout: {}, conditions: [] };
    const { result } = renderHook(() => useAIChips('thankYouEmail notifyMe'));
    expect(result.current.map((chip) => chip.key)).toEqual(['thankYouPage', 'reviewForm']);
  });

  it('has prompts that state a goal and never name an agent tool', () => {
    for (const { label, prompt } of Object.values(en.chips) as Array<{ label: string; prompt: string }>) {
      expect(label).toBeTruthy();
      expect(prompt).not.toMatch(/\b(listFields|getField|loadTools|propose[A-Z]\w*|upsert[A-Z]\w*|create[A-Z]\w*|(add|update|remove)(Fields|Page\w*))\b/);
    }
  });
});
