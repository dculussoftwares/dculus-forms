import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { AddressInput } from '../../../../../packages/ui/src/address-input';

const Harness = () => {
  const [value, setValue] = React.useState<unknown>('');
  return (
    <>
      <AddressInput value={value as any} onChange={setValue as any} shownParts={['city', 'country']} defaultCountry="India" />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  );
};

describe('AddressInput default country', () => {
  it('keeps the country empty once the respondent clears the pre-filled default', () => {
    render(<Harness />);
    const country = screen.getByDisplayValue('India') as HTMLInputElement;
    fireEvent.change(country, { target: { value: '' } });
    expect((screen.getAllByRole('textbox').find((i) => (i as HTMLInputElement).autocomplete === 'country-name') as HTMLInputElement).value).toBe('');
    expect(screen.queryByDisplayValue('India')).toBeNull();
    expect(screen.getByTestId('value').textContent).toBe('""');
  });
});
