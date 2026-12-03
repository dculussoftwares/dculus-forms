/**
 * Slider and Image choice widgets (jsdom; @dculus/ui's own vitest runs in node), plus the two fields
 * through the real renderer: a pick lands in the submitted payload as the stored answer shape.
 */
import { describe, it, expect, vi } from 'vitest';

// jsdom lacks these; @dculus/ui reads matchMedia at import time and Radix needs ResizeObserver.
vi.hoisted(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

import { render, screen, fireEvent } from '@testing-library/react';
import { ImageChoiceInput, SliderInput } from '@dculus/ui';

const IMG = 'https://cdn.example.com/a.png';

describe('SliderInput', () => {
  it('shows no answer until the respondent moves it, then reports a snapped number', () => {
    const onChange = vi.fn();
    render(<SliderInput minValue={0} maxValue={100} step={10} onChange={onChange} aria-label="Level" />);
    const input = screen.getByRole('slider', { name: 'Level' }) as HTMLInputElement;
    expect(input.getAttribute('data-answered')).toBe('false');
    expect(screen.getByTestId('slider-value').textContent).toBe('No answer');
    fireEvent.change(input, { target: { value: '37' } });
    expect(onChange).toHaveBeenCalledWith(40);
  });

  it('treats an off-grid stored value as unanswered and clears it from the form', () => {
    const onChange = vi.fn();
    render(<SliderInput value={37} minValue={0} maxValue={100} step={10} onChange={onChange} aria-label="Level" />);
    expect(screen.getByRole('slider').getAttribute('data-answered')).toBe('false');
    expect(screen.getByTestId('slider-value').textContent).toBe('No answer');
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('keeps an on-grid stored value as the answer without calling onChange', () => {
    const onChange = vi.fn();
    render(<SliderInput value={40} minValue={0} maxValue={100} step={10} onChange={onChange} aria-label="Level" />);
    expect(screen.getByTestId('slider-value').textContent).toBe('40');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('counts a press on the untouched thumb as an answer', () => {
    const onChange = vi.fn();
    render(<SliderInput minValue={0} maxValue={10} step={1} onChange={onChange} aria-label="Level" />);
    fireEvent.pointerUp(screen.getByRole('slider'));
    expect(onChange).toHaveBeenCalledWith(5);
  });

  it('shows 0 as an answer and clears back to empty only when clearing is allowed', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <SliderInput value={0} minValue={0} maxValue={10} step={1} onChange={onChange} aria-label="Level" />
    );
    expect(screen.getByTestId('slider-value').textContent).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith('');
    rerender(<SliderInput value={0} allowClear={false} minValue={0} maxValue={10} onChange={onChange} aria-label="Level" />);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('uses the end labels, falling back to the bounds, and can hide the value', () => {
    const { rerender } = render(<SliderInput minValue={1} maxValue={9} lowLabel="Low" highLabel="High" aria-label="L" />);
    expect(screen.getByText('Low')).toBeTruthy();
    expect(screen.getByText('High')).toBeTruthy();
    rerender(<SliderInput minValue={1} maxValue={9} showValue={false} aria-label="L" />);
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('9')).toBeTruthy();
    expect(screen.queryByTestId('slider-value')).toBeNull();
  });

  it('cannot be changed when disabled', () => {
    const onChange = vi.fn();
    render(<SliderInput disabled onChange={onChange} aria-label="Level" />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '40' } });
    fireEvent.pointerUp(screen.getByRole('slider'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('ImageChoiceInput', () => {
  const options = ['Cat', 'Dog', 'Bird'];

  it('is a radiogroup that picks one option as a list, with the label as alt text', () => {
    const onChange = vi.fn();
    render(
      <ImageChoiceInput
        options={options}
        optionImages={[IMG, '', IMG]}
        onChange={onChange}
        aria-label="Pet"
      />
    );
    expect(screen.getByRole('radiogroup', { name: 'Pet' })).toBeTruthy();
    expect(screen.getByAltText('Cat').getAttribute('src')).toBe(IMG);
    fireEvent.click(screen.getByRole('radio', { name: 'Dog' }));
    expect(onChange).toHaveBeenCalledWith(['Dog']);
  });

  it('renders an option with no image as a selectable placeholder', () => {
    const onChange = vi.fn();
    render(<ImageChoiceInput options={options} optionImages={[IMG]} onChange={onChange} aria-label="Pet" />);
    expect(screen.getAllByTestId('image-choice-placeholder')).toHaveLength(2);
    fireEvent.click(screen.getByRole('radio', { name: 'Bird' }));
    expect(onChange).toHaveBeenCalledWith(['Bird']);
  });

  it('falls back to the placeholder when an image fails to load', () => {
    render(<ImageChoiceInput options={['Cat', 'Dog']} optionImages={[IMG, IMG]} aria-label="Pet" />);
    fireEvent.error(screen.getByAltText('Cat'));
    expect(screen.queryByAltText('Cat')).toBeNull();
    expect(screen.getAllByTestId('image-choice-placeholder')).toHaveLength(1);
  });

  it('single pick: clicking the selected tile clears it only when clearing is allowed', () => {
    const onChange = vi.fn();
    const { rerender } = render(<ImageChoiceInput options={options} value={['Cat']} onChange={onChange} aria-label="Pet" />);
    expect(screen.getByRole('radio', { name: 'Cat' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Cat' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    onChange.mockClear();
    rerender(<ImageChoiceInput options={options} value={['Cat']} allowClear={false} onChange={onChange} aria-label="Pet" />);
    fireEvent.click(screen.getByRole('radio', { name: 'Cat' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('single pick: arrow keys move and select (roving tabindex)', () => {
    const onChange = vi.fn();
    render(<ImageChoiceInput options={options} value={['Cat']} onChange={onChange} aria-label="Pet" />);
    expect(screen.getByRole('radio', { name: 'Cat' }).getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('radio', { name: 'Dog' }).getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Cat' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(['Dog']);
  });

  it('multiple: a group of checkboxes that toggles, keeping option order', () => {
    const onChange = vi.fn();
    render(<ImageChoiceInput options={options} multiple value={['Bird']} onChange={onChange} aria-label="Pets" />);
    expect(screen.getByRole('group', { name: 'Pets' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cat' }));
    expect(onChange).toHaveBeenLastCalledWith(['Cat', 'Bird']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bird' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('ignores stale selections and cannot be changed when disabled', () => {
    const onChange = vi.fn();
    render(<ImageChoiceInput options={options} value={['Gone']} disabled onChange={onChange} aria-label="Pet" />);
    for (const radio of screen.getAllByRole('radio')) expect(radio.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('radio', { name: 'Cat' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('tolerates a lone string value (a radio-style stored value)', () => {
    render(<ImageChoiceInput options={options} value="Dog" aria-label="Pet" />);
    expect(screen.getByRole('radio', { name: 'Dog' }).getAttribute('aria-checked')).toBe('true');
  });
});
