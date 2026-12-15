import { render } from '@testing-library/react';
import { CardCanvas } from '../CardCanvas';

const stageProps: any[] = [];
jest.mock('@dculus/ui', () => ({
  CardStage: (props: any) => {
    stageProps.push(props);
    return null;
  },
  CARD_COLUMN_CLASS: '',
  buttonTokenClass: () => '',
  useCardStage: () => null,
  useFormTheme: () => ({}),
}));
jest.mock('../CardFieldBlock', () => ({ CardFieldBlock: () => null }));
jest.mock('../../tabs/PageBuilderGridBlock', () => ({ GridBlock: () => null }));
jest.mock('../../field-library/FieldPickerPopover', () => ({ FieldPickerPopover: () => null }));
jest.mock('../../../../hooks/useFormPermissions', () => ({ useFormPermissions: () => ({}) }));
jest.mock('../../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('../../../../lib/config', () => ({ getCdnEndpoint: () => '' }));
// The real store reads import.meta (Vite), which jest cannot load
const mockStoreState = { updatePageShowName: jest.fn(), updatePageTitle: jest.fn() };
jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (state: typeof mockStoreState) => unknown) => selector(mockStoreState),
}));
jest.mock('../../recall/RecallInput', () => ({ RecallInput: () => null }));

describe('CardCanvas narrow', () => {
  beforeEach(() => {
    stageProps.length = 0;
  });

  it('lets the stage measure itself on the Desktop toggle and forces phone layout only on Mobile', () => {
    render(<CardCanvas {...({ layout: {}, page: { id: 'p1', fields: [] }, narrow: false } as any)} />);
    expect(stageProps[0].narrow).toBeUndefined();
    render(<CardCanvas {...({ layout: {}, page: { id: 'p1', fields: [] }, narrow: true } as any)} />);
    expect(stageProps[1].narrow).toBe(true);
  });
});
