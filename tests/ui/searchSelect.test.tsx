// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchSelect, filterOptions, type SearchOption } from '../../src/ui/components/SearchSelect';

const OPTS: SearchOption[] = [
  { value: 'a', label: 'Alpha Wolf', group: 'Beasts', hint: 'fang' },
  { value: 'b', label: 'Big Bear', group: 'Beasts' },
  { value: 'c', label: 'Wolfgang', group: 'People' },
  { value: 'd', label: 'Cat' },
];

function Harness(props: { onChange?: (v: string) => void; clearable?: boolean }) {
  const [v, setV] = useState('b');
  return <SearchSelect options={OPTS} value={v} onChange={(x) => { setV(x); props.onChange?.(x); }} ariaLabel="Animal" testId="ss" clearable={props.clearable} />;
}

afterEach(cleanup);

describe('SearchSelect', () => {
  it('a11y: aria-controls only while open, options sit in labelled groups, and no match highlights nothing', async () => {
    render(<Harness />);
    const input = screen.getByTestId('ss') as HTMLInputElement;
    expect(input).not.toHaveAttribute('aria-controls');
    await userEvent.click(input);
    expect(input).toHaveAttribute('aria-controls');
    expect(screen.getByRole('group', { name: 'Beasts' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'People' })).toBeInTheDocument();
    await userEvent.type(input, 'zzzz');
    expect(screen.getByText('No match')).toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-activedescendant');
    await userEvent.keyboard('{Enter}');
    expect(input.value).toBe('zzzz');
  });

  it('shows the selected label and lists everything with group headings on open', async () => {
    render(<Harness />);
    const input = screen.getByTestId('ss') as HTMLInputElement;
    expect(input.value).toBe('Big Bear');
    expect(input).toHaveAttribute('role', 'combobox');
    await userEvent.click(input);
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(screen.getByText('Beasts')).toBeInTheDocument();
    expect(screen.getByText('People')).toBeInTheDocument();
  });

  it('filters by label and hint, word starts first', async () => {
    expect(filterOptions(OPTS, 'wolf').map((o) => o.value)).toEqual(['a', 'c']);
    expect(filterOptions(OPTS, 'FANG').map((o) => o.value)).toEqual(['a']);
    expect(filterOptions(OPTS, 'ear').map((o) => o.value)).toEqual(['b']);
    render(<Harness />);
    await userEvent.click(screen.getByTestId('ss'));
    await userEvent.type(screen.getByTestId('ss'), 'cat');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await userEvent.clear(screen.getByTestId('ss'));
    await userEvent.type(screen.getByTestId('ss'), 'zzz');
    expect(screen.getByText('No match')).toBeInTheDocument();
  });

  it('picks with a click', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByTestId('ss'));
    await userEvent.click(screen.getByRole('option', { name: 'Cat' }));
    expect(onChange).toHaveBeenCalledWith('d');
    expect((screen.getByTestId('ss') as HTMLInputElement).value).toBe('Cat');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('works with the keyboard: arrows, Enter, Esc', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const input = screen.getByTestId('ss');
    await userEvent.click(input);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('c');
    await userEvent.click(input);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('closes on an outside click without changing', async () => {
    const onChange = vi.fn();
    render(
      <div>
        <button>outside</button>
        <Harness onChange={onChange} />
      </div>,
    );
    await userEvent.click(screen.getByTestId('ss'));
    await userEvent.click(screen.getByText('outside'));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clearable calls onChange with an empty value', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} clearable />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear Animal' }));
    expect(onChange).toHaveBeenCalledWith('');
  });
});

describe('Show-more row fill', () => {
  it('fills the last row, at least 4', async () => {
    const { fillRowCount } = await import('../../src/ui/components/TeamRecommender');
    expect(fillRowCount(3, 1)).toBe(4);
    expect(fillRowCount(3, 3)).toBe(6);
    expect(fillRowCount(4, 3)).toBe(5);
    expect(fillRowCount(6, 4)).toBe(6);
    expect(fillRowCount(5, 4)).toBe(7);
    expect(fillRowCount(3, 2)).toBe(5);
  });
});
