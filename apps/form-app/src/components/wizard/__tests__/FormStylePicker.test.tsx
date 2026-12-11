import { render, screen, fireEvent } from '@testing-library/react';
import { FormStylePicker, formStyleLayoutPatch } from '../FormStylePicker';
import { buildFormSchema } from '../../../pages/CreateFormWizard';
import en from '../../../locales/en/createFormWizard.json';

let mockFlag = true;

jest.mock('@apollo/client/react', () => ({ useMutation: jest.fn(), useQuery: jest.fn(), useLazyQuery: jest.fn() }));
jest.mock('../../../graphql/mutations', () => ({}));
jest.mock('../../../graphql/templates', () => ({}));
jest.mock('@/hooks', () => ({ useAppConfig: jest.fn() }));
jest.mock('../../../hooks/useOrgBrandKit', () => ({ useOrgBrandKit: jest.fn() }));
jest.mock('../../form-builder/design/LookPicker', () => ({ LookPicker: () => null }));
jest.mock('../../form-builder/tabs/layout/LayoutThumbnails', () => ({ LayoutThumbnails: () => null }));
jest.mock('../../form-builder/GradientSparkles.js', () => ({ GradientSparkles: () => null }));
jest.mock('../../icons/AIIcon', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../services/pexelsService', () => ({}));
jest.mock('../../../services/pixabayService', () => ({}));
jest.mock('../../utils/HoverPreviewVideo', () => ({}));
jest.mock('../../../utils/graphqlErrors', () => ({ getErrorDetails: jest.fn() }));
jest.mock('react-router', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../../lib/config', () => ({
  isCardFormsEnabled: () => mockFlag,
  getCdnEndpoint: () => '',
}));
jest.mock('../../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      let node: any = en;
      for (const segment of key.split('.')) node = node?.[segment];
      return typeof node === 'string' ? node : key;
    },
  }),
}));

describe('FormStylePicker', () => {
  beforeEach(() => {
    mockFlag = true;
  });

  it('renders nothing when the card-forms flag is off', () => {
    mockFlag = false;
    const { container } = render(<FormStylePicker value="classic" onChange={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('offers Card form first and Classic form, each with a preview', () => {
    const onChange = jest.fn();
    render(<FormStylePicker value="cards" onChange={onChange} />);
    const [first, second] = screen.getAllByRole('radio');
    expect(first).toHaveAttribute('data-testid', 'wizard-form-style-cards');
    expect(first).toHaveAttribute('aria-checked', 'true');
    expect(first).toHaveTextContent('Card form');
    expect(second).toHaveTextContent('Classic form');
    expect(first.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(second);
    expect(onChange).toHaveBeenCalledWith('classic');
  });

  it('is a roving radio group: only the selected option is tabbable, arrows select and move focus', () => {
    const onChange = jest.fn();
    render(<FormStylePicker value="classic" onChange={onChange} />);
    const classic = screen.getByTestId('wizard-form-style-classic');
    const cards = screen.getByTestId('wizard-form-style-cards');
    expect(classic).toHaveAttribute('tabindex', '0');
    expect(cards).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(classic, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('cards');
    expect(document.activeElement).toBe(cards);
  });
});

describe('wizard form schema form style', () => {
  it('writes layout.pageMode cards only for the cards style', () => {
    expect(formStyleLayoutPatch('cards')).toEqual({ pageMode: 'cards' });
    expect(formStyleLayoutPatch('classic')).toEqual({});
  });

  it('buildFormSchema: cards sets pageMode, classic leaves no pageMode key', () => {
    const cards = buildFormSchema([], 'single', 'L1', undefined, undefined, 'cards');
    expect(cards.layout.pageMode).toBe('cards');
    const classic = buildFormSchema([], 'single', 'L1');
    expect('pageMode' in classic.layout).toBe(false);
  });
});
