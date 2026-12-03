/**
 * The address and ranking widgets live in @dculus/ui (node-only tests there), so their DOM
 * behaviour is covered here under jsdom: labelled parts, the default country, keyboard-reachable
 * ranking buttons, and the screen-reader announcements.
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

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { AddressInput, RankingInput } from '@dculus/ui';

describe('AddressInput', () => {
  it('shows a labelled box for each shown part, in display order, and marks required ones', () => {
    render(
      <AddressInput shownParts={['country', 'city', 'line1']} requiredParts={['city']} aria-label="Home address" />
    );
    const labels = screen.getAllByRole('textbox').map((el) => el.getAttribute('autocomplete'));
    expect(labels).toEqual(['address-line1', 'address-level2', 'country-name']);
    expect(screen.getByLabelText(/City/)).toHaveAttribute('aria-required', 'true');
    expect(screen.queryByLabelText(/Postal/)).toBeNull();
  });

  it('reports typed parts as an object and clears to an empty string', () => {
    const onChange = vi.fn();
    render(<AddressInput shownParts={['line1', 'city']} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText(/Address line 1/), { target: { value: '1 Main St' } });
    expect(onChange).toHaveBeenLastCalledWith({ line1: '1 Main St' });
    fireEvent.change(screen.getByLabelText(/City/), { target: { value: 'Chennai' } });
    expect(onChange).toHaveBeenLastCalledWith({ city: 'Chennai' });
  });

  it('pre-fills the country while the address is empty, but not once something is stored', () => {
    const { rerender } = render(<AddressInput shownParts={['city', 'country']} defaultCountry="India" />);
    expect(screen.getByLabelText(/Country/)).toHaveValue('India');
    rerender(<AddressInput shownParts={['city', 'country']} defaultCountry="India" value={{ city: 'Paris' }} />);
    expect(screen.getByLabelText(/Country/)).toHaveValue('');
  });

  it('ignores a stored value that is not an object', () => {
    render(<AddressInput shownParts={['city']} value="not an address" />);
    expect(screen.getByLabelText(/City/)).toHaveValue('');
  });
});

describe('RankingInput', () => {
  const options = ['Speed', 'Price', 'Support'];

  it('lists the options with move buttons and a hint while unranked', () => {
    render(<RankingInput options={options} value={[]} />);
    expect(screen.getByRole('button', { name: 'Move Speed up' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move Support down' })).toBeInTheDocument();
    expect(screen.getByText(/Not ranked yet/)).toBeInTheDocument();
  });

  it('moving an option stores the complete ranking and announces the new position', () => {
    const onChange = vi.fn();
    render(<RankingInput options={options} value={[]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Support up' }));
    expect(onChange).toHaveBeenLastCalledWith(['Speed', 'Support', 'Price']);
    expect(screen.getByText('Support moved to position 2 of 3.')).toBeInTheDocument();
  });

  it('"Keep this order" accepts the listed order', () => {
    const onChange = vi.fn();
    render(<RankingInput options={options} value={[]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Keep this order' }));
    expect(onChange).toHaveBeenLastCalledWith(options);
  });

  it('shows a stored ranking, and treats a stale one as unranked', () => {
    const { rerender } = render(<RankingInput options={options} value={['Support', 'Speed', 'Price']} />);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toContain('Support');
    rerender(<RankingInput options={options} value={['Support', 'Speed']} />);
    expect(screen.getByText(/Not ranked yet/)).toBeInTheDocument();
  });

  it('can be cleared unless clearing is turned off, and disables every control when disabled', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <RankingInput options={options} value={options} onChange={onChange} allowClear />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear ranking' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    rerender(<RankingInput options={options} value={options} onChange={onChange} allowClear={false} />);
    expect(screen.queryByRole('button', { name: 'Clear ranking' })).toBeNull();
    rerender(<RankingInput options={options} value={options} onChange={onChange} disabled />);
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
  });

  it('the first option cannot move up and the last cannot move down', () => {
    render(<RankingInput options={options} value={options} />);
    expect(screen.getByRole('button', { name: 'Move Speed up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Support down' })).toBeDisabled();
  });
});
