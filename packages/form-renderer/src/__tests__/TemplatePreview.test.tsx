import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { TemplatePreview, SCOPE_CLASS, isTemplateFormSchema } from '../index';

const schema = {
  isShuffleEnabled: false,
  layout: {
    code: 'L1',
    theme: 'light',
    textColor: '#1f2937',
    spacing: 'normal',
    content: '<h1>Contact us</h1>',
    customBackGroundColor: '#ffffff',
    backgroundImageKey: '',
    pageMode: 'single_page',
  },
  pages: [
    {
      id: 'page-1',
      title: 'Details',
      order: 0,
      fields: [
        {
          id: 'f-name',
          type: 'text_input_field',
          label: 'Your name',
          defaultValue: '',
          prefix: '',
          hint: '',
          placeholder: '',
          validation: { required: false, type: 'text_input_field' },
        },
      ],
    },
  ],
};

afterEach(cleanup);

describe('TemplatePreview', () => {
  it('renders the intro screen inside the style scope, then the fields', async () => {
    const { container } = render(<TemplatePreview formSchema={schema} />);
    expect(container.firstElementChild?.classList.contains(SCOPE_CLASS)).toBe(true);
    expect(screen.getByText('Contact us')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /get started/i }));
    await waitFor(() => expect(screen.getAllByText('Your name').length).toBeGreaterThan(0));
  });

  it('adds a caller class next to the scope class', () => {
    const { container } = render(<TemplatePreview formSchema={schema} className="rounded-xl" />);
    expect(container.firstElementChild?.className).toBe(`${SCOPE_CLASS} rounded-xl`);
  });

  it.each([
    ['null', null],
    ['no layout', { pages: [{ id: 'p', fields: [] }] }],
    ['no pages', { pages: [], layout: {} }],
    ['pages without fields', { pages: [{ id: 'p' }], layout: {} }],
    ['pages without an id', { pages: [{ fields: [] }], layout: {} }],
    ['a non-text page title', { pages: [{ id: 'p', title: {}, fields: [] }], layout: {} }],
    ['an array layout', { pages: [{ id: 'p', fields: [] }], layout: [] }],
  ])('renders nothing for a schema with %s', (_label, bad) => {
    const { container } = render(<TemplatePreview formSchema={bad as never} />);
    expect(container.innerHTML).toBe('');
    expect(isTemplateFormSchema(bad)).toBe(false);
  });

  it('calls onSubmitAttempt instead of submitting', async () => {
    const onSubmitAttempt = vi.fn();
    render(<TemplatePreview formSchema={schema} onSubmitAttempt={onSubmitAttempt} />);
    fireEvent.click(screen.getByRole('button', { name: /get started/i }));
    await screen.findAllByText('Your name');
    const submit = screen.queryAllByRole('button').find((b) => /submit/i.test(b.textContent ?? ''));
    expect(submit).toBeTruthy();
    fireEvent.click(submit!);
    await waitFor(() => expect(onSubmitAttempt).toHaveBeenCalled());
  });
});

describe('TemplateFormSchema type', () => {
  it('renders a card-mode schema one question at a time and still only calls onSubmitAttempt', async () => {
    const onSubmitAttempt = vi.fn();
    const cards = {
      ...schema,
      layout: { ...schema.layout, pageMode: 'cards' },
      pages: [
        {
          ...schema.pages[0],
          fields: [
            schema.pages[0].fields[0],
            { ...schema.pages[0].fields[0], id: 'f-city', label: 'Your city' },
          ],
        },
      ],
    };
    render(<TemplatePreview formSchema={cards} onSubmitAttempt={onSubmitAttempt} />);
    fireEvent.click(screen.getByRole('button', { name: /get started/i }));
    const card = await screen.findByTestId('viewer-card');
    expect(card.getAttribute('data-step-key')).toBe('page-1::f-name');
    expect(screen.queryByText('Your city')).toBeNull();

    fireEvent.click(screen.getByTestId('viewer-next-button'));
    await waitFor(() => expect(screen.getByTestId('viewer-card').getAttribute('data-step-key')).toBe('page-1::f-city'));
    fireEvent.click(screen.getByTestId('viewer-submit-button'));
    await waitFor(() => expect(onSubmitAttempt).toHaveBeenCalled());
  });

  it("accepts Dculus' own FormSchema type without a cast", () => {
    const typed: import('@dculus/types').FormSchema = schema as never;
    const accepts = (s: import('../index').TemplateFormSchema) => s;
    expect(accepts(typed)).toBe(typed);
  });
});
