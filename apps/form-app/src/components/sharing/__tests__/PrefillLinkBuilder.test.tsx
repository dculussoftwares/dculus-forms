import { render, screen, fireEvent } from '@testing-library/react';
import { PrefillLinkBuilder } from '../PrefillLinkBuilder';
import mockEnCollect from '../../../locales/en/collectResponses.json';

jest.unmock('@dculus/types');

jest.mock('@/hooks/useTranslation', () => ({
  useTranslation: (namespace: string) => ({
    t: (key: string) => {
      const messages: Record<string, unknown> = { collectResponses: mockEnCollect };
      let node: unknown = messages[namespace];
      for (const segment of key.split('.')) {
        node = node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined;
      }
      return typeof node === 'string' ? node : key;
    },
  }),
}));

// Overrides the partial global mock in setupTests with plain elements.
jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const passthrough =
    (tag: string) =>
    ({ children, ...props }: any) =>
      React.createElement(tag, props, children);
  return {
    Badge: passthrough('span'),
    Button: passthrough('button'),
    Input: (props: any) => React.createElement('input', props),
    Label: passthrough('label'),
    Select: passthrough('div'),
    SelectTrigger: passthrough('div'),
    SelectValue: () => null,
    SelectContent: passthrough('div'),
    SelectItem: passthrough('div'),
    toastSuccess: jest.fn(),
    toastError: jest.fn(),
  };
});

const field = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  label: id,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: '',
  validation: { required: false },
  ...extra,
});

const formSchema = {
  pages: [
    {
      id: 'p1',
      title: 'Page 1',
      order: 0,
      fields: [
        field('source', 'hidden_field', { label: 'Source', paramName: 'utm_source' }),
        field('name', 'text_input_field', { label: 'Name' }),
        field('mail', 'email_field', { label: 'Mail' }),
        field('cv', 'file_upload_field', { label: 'CV' }),
      ],
    },
  ],
  layout: {},
  isShuffleEnabled: false,
};

describe('PrefillLinkBuilder', () => {
  const open = () => {
    render(<PrefillLinkBuilder formUrl="https://viewer.example/f/abc" formSchema={formSchema} />);
    fireEvent.click(screen.getByTestId('prefill-link-toggle'));
  };

  it('lists the fields a link can fill, hidden ones included, but not file uploads', () => {
    open();
    expect(screen.getByTestId('prefill-input-source')).toBeInTheDocument();
    expect(screen.getByTestId('prefill-input-name')).toBeInTheDocument();
    expect(screen.queryByTestId('prefill-input-cv')).toBeNull();
    expect(screen.getByText('utm_source')).toBeInTheDocument();
  });

  it('builds the link from the typed values', () => {
    open();
    expect(screen.getByTestId('prefill-link-copy')).toBeDisabled();
    fireEvent.change(screen.getByTestId('prefill-input-source'), { target: { value: 'newsletter' } });
    fireEvent.change(screen.getByTestId('prefill-input-name'), { target: { value: 'Ada Lovelace' } });
    expect(screen.getByTestId('prefill-link-output')).toHaveTextContent(
      'https://viewer.example/f/abc?utm_source=newsletter&name=Ada+Lovelace'
    );
    expect(screen.getByTestId('prefill-link-copy')).not.toBeDisabled();
  });

  it('blocks the link while two fields share a link key', () => {
    const clash = {
      ...formSchema,
      pages: [{ ...formSchema.pages[0], fields: [...formSchema.pages[0].fields, field('ref', 'hidden_field', { label: 'Ref', paramName: 'name' })] }],
    };
    render(<PrefillLinkBuilder formUrl="https://viewer.example/f/abc" formSchema={clash} />);
    fireEvent.click(screen.getByTestId('prefill-link-toggle'));
    expect(screen.getByTestId('prefill-link-collision')).toHaveTextContent('name');
    fireEvent.change(screen.getByTestId('prefill-input-name'), { target: { value: 'Ada' } });
    expect(screen.getByTestId('prefill-link-copy')).toBeDisabled();
  });

  it('flags a value the form would drop and blocks copying', () => {
    open();
    fireEvent.change(screen.getByTestId('prefill-input-mail'), { target: { value: 'not-an-email' } });
    expect(screen.getByTestId('prefill-invalid-mail')).toBeInTheDocument();
    expect(screen.getByTestId('prefill-link-copy')).toBeDisabled();
    fireEvent.change(screen.getByTestId('prefill-input-mail'), { target: { value: 'ada@example.com' } });
    expect(screen.queryByTestId('prefill-invalid-mail')).toBeNull();
    expect(screen.getByTestId('prefill-link-copy')).not.toBeDisabled();
  });
});
