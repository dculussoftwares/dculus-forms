import { render, screen, fireEvent } from '@testing-library/react';
import { FilterRow } from '../FilterRow';
import taFilterRow from '../../../locales/ta/filterRow.json';

jest.unmock('@dculus/types');

jest.mock('../AsyncValueCombobox', () => ({ AsyncValueCombobox: () => null }));

jest.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      let node: unknown = taFilterRow;
      for (const segment of key.split('.')) {
        node = node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined;
      }
      return typeof node === 'string' ? node : key;
    },
  }),
}));

// Plain elements for every UI component; TimeInput exposes its accessible name and two edits.
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const passthrough = ({ children, ...props }: any) => {
    const domProps = Object.fromEntries(
      Object.entries(props).filter(([key]) => key.startsWith('aria-') || key.startsWith('data-'))
    );
    return React.createElement('div', domProps, children);
  };
  const TimeInput = ({ onChange, ...props }: any) =>
    React.createElement(
      'div',
      { role: 'group', 'aria-label': props['aria-label'] },
      React.createElement('button', { onClick: () => onChange('') }, 'clear'),
      React.createElement('button', { onClick: () => onChange('09:30') }, 'set')
    );
  return new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === '__esModule') return true;
        if (name === 'TimeInput') return TimeInput;
        if (name === 'SelectValue') return () => null;
        return passthrough;
      },
    }
  );
});

const field = (id: string, type: string, extra: Record<string, unknown> = {}) =>
  ({ id, type, label: id, validation: { required: false }, ...extra }) as any;

describe('FilterRow time and yes/no inputs', () => {
  it('names the time control in the current language', () => {
    render(
      <FilterRow
        fields={[field('t1', 'time_field')]}
        filter={{ fieldId: 't1', operator: 'EQUALS', value: '09:30', active: true }}
        onChange={jest.fn()}
        onRemove={jest.fn()}
        filterLogic="AND"
      />
    );
    expect(screen.getByRole('group', { name: 'நேரம்' })).toBeInTheDocument();
  });

  it('deactivates a time filter whose value is cleared, and reactivates it when set', () => {
    const onChange = jest.fn();
    render(
      <FilterRow
        fields={[field('t1', 'time_field')]}
        filter={{ fieldId: 't1', operator: 'EQUALS', value: '09:30', active: true }}
        onChange={onChange}
        onRemove={jest.fn()}
        filterLogic="AND"
      />
    );
    fireEvent.click(screen.getByText('clear'));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ value: '', active: false }));
    fireEvent.click(screen.getByText('set'));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ value: '09:30', active: true }));
  });

  it('shows translated Yes / No options when the field has no custom labels', () => {
    render(
      <FilterRow
        fields={[field('y1', 'yes_no_field')]}
        filter={{ fieldId: 'y1', operator: 'EQUALS', value: '', active: false }}
        onChange={jest.fn()}
        onRemove={jest.fn()}
        filterLogic="AND"
      />
    );
    expect(screen.getByText('ஆம்')).toBeInTheDocument();
    expect(screen.getByText('இல்லை')).toBeInTheDocument();
  });

  it('keeps the author labels over the translated defaults', () => {
    render(
      <FilterRow
        fields={[field('y1', 'yes_no_field', { yesLabel: 'Agree', noLabel: '  ' })]}
        filter={{ fieldId: 'y1', operator: 'EQUALS', value: '', active: false }}
        onChange={jest.fn()}
        onRemove={jest.fn()}
        filterLogic="AND"
      />
    );
    expect(screen.getByText('Agree')).toBeInTheDocument();
    expect(screen.getByText('இல்லை')).toBeInTheDocument();
  });
});
