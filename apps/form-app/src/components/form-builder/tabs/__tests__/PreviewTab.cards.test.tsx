import { render } from '@testing-library/react';
import { PreviewTab } from '../PreviewTab';

const mockRenderer = jest.fn((_props: any) => null);
let mockState: any;

jest.mock('@/store/useFormBuilderStore.ts', () => ({ useFormBuilderStore: () => mockState }));
jest.mock('@apollo/client/react', () => ({ useMutation: () => [jest.fn()] }));
jest.mock('@dculus/ui', () => ({
  FormRenderer: (props: any) => mockRenderer(props),
  toastSuccess: jest.fn(),
  toastError: jest.fn(),
}));
jest.mock('../../../../lib/config', () => ({ getCdnEndpoint: () => 'cdn' }));
jest.mock('../../../../graphql/mutations', () => ({ SUBMIT_RESPONSE: {} }));
jest.mock('../../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

const field = (id: string) => ({ id, type: 'text_input_field', label: id });
const pages = [
  { id: 'p1', title: 'P1', order: 0, fields: [field('a'), field('b')] },
  { id: 'p2', title: 'P2', order: 1, fields: [field('c')] },
];

const lastInitialPageId = () => mockRenderer.mock.calls.at(-1)![0].initialPageId;

describe('PreviewTab deep link', () => {
  beforeEach(() => mockRenderer.mockClear());

  it('passes the card step key of the selected field in card mode', () => {
    mockState = {
      pages,
      layout: { code: 'L1', pageMode: 'cards' },
      conditions: [],
      selectedPageId: 'p1',
      selectedFieldId: 'b',
    };
    render(<PreviewTab formId="f1" />);
    expect(lastInitialPageId()).toBe('p1::b');
  });

  it('falls back to the page id in card mode without a selected field', () => {
    mockState = {
      pages,
      layout: { code: 'L1', pageMode: 'cards' },
      conditions: [],
      selectedPageId: 'p2',
      selectedFieldId: null,
    };
    render(<PreviewTab formId="f1" />);
    expect(lastInitialPageId()).toBe('p2');
  });

  it('passes the page id in classic mode even with a selected field', () => {
    mockState = {
      pages,
      layout: { code: 'L1', pageMode: 'multipage' },
      conditions: [],
      selectedPageId: 'p1',
      selectedFieldId: 'b',
    };
    render(<PreviewTab formId="f1" />);
    expect(lastInitialPageId()).toBe('p1');
  });
});
