import { render, screen } from '@testing-library/react';
import { FieldType } from '@dculus/types';
import { CardNumberBadge, useCardNumber } from '../CardNumberBadge';

let mockState: any;
jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (s: any) => unknown) => selector(mockState),
}));
jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string, o?: any) => `${key}:${o?.values?.number ?? ''}` }),
}));

const pages = [
  {
    id: 'p1',
    title: 'P',
    order: 1,
    fields: [
      { id: 'a', type: FieldType.TEXT_INPUT_FIELD, label: 'a' },
      { id: 'b', type: FieldType.EMAIL_FIELD, label: 'b' },
    ],
  },
];

const Probe = ({ id }: { id: string }) => <CardNumberBadge number={useCardNumber(id)} />;

describe('CardNumberBadge', () => {
  it('shows the card number in card mode', () => {
    mockState = { pages, layout: { pageMode: 'cards' } };
    render(<Probe id="b" />);
    expect(screen.getByTestId('card-number-badge')).toHaveTextContent('2');
  });

  it('renders nothing in classic mode', () => {
    mockState = { pages, layout: { pageMode: 'multipage' } };
    const { container } = render(<Probe id="b" />);
    expect(container).toBeEmptyDOMElement();
  });
});
