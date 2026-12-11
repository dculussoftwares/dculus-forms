import { render, screen, fireEvent } from '@testing-library/react';
import { FormStylePicker, formStyleLayoutPatch, wizardFormStyleOf } from '../FormStylePicker';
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

  it('offers Classic (selected by default) and One question at a time when the flag is on', () => {
    const onChange = jest.fn();
    render(<FormStylePicker value="classic" onChange={onChange} />);
    expect(screen.getByTestId('wizard-form-style-classic')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('wizard-form-style-cards')).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(screen.getByTestId('wizard-form-style-cards'));
    expect(onChange).toHaveBeenCalledWith('cards');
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

describe('template form style', () => {
  it("starts from the template's own style", () => {
    expect(wizardFormStyleOf({ pageMode: 'cards' })).toBe('cards');
    expect(wizardFormStyleOf({ pageMode: 'multipage' })).toBe('classic');
    expect(wizardFormStyleOf({})).toBe('classic');
    expect(wizardFormStyleOf(undefined)).toBe('classic');
  });
});
