// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assessInventory, KEEP_TAG } from '@/domain/calc/assessment';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { AssessmentPage } from '@/ui/pages/AssessmentPage';
import { pickSearch, searchOptionLabels, searchOptionValues } from '../helpers/searchSelect';

const gd = bundledGameData();
const DUPES = ['dup1', 'dup2', 'dup3'];

/** 120 sample pieces plus three exact copies of the first Discard piece, so one row collapses four pieces. */
function setup(importAt?: string, levels: 'max' | 'random' = 'max') {
  const account = emptyAccount();
  const base = generateFragments(gd, { count: 120, seed: 11, levels });
  const verdicts = assessInventory(gd, { ...account, inventory: base });
  // the first Discard piece in the page's order (set, then slot), so its row is on the first screen
  const first = base
    .filter((f) => !f.equippedBy && verdicts.get(f.id)?.verdict === 'discard')
    .sort((a, b) => a.setId.localeCompare(b.setId) || a.slot.localeCompare(b.slot))[0];
  account.inventory = [...base, ...DUPES.map((id) => ({ ...first, id }))];
  if (importAt) account.importHistory = [{ id: 'i1', at: importAt, fileName: 'x.json', format: 'simple-json', added: 1, updated: 0, skipped: 0, errors: 0 }];
  act(() => useApp.setState({ gd, account }));
  return { first };
}
const rows = () => screen.getAllByTestId('assess-row');

beforeEach(() => {
  localStorage.clear();
  act(() => useUi.setState({ page: 'assessment' }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('Storage Assessment table (AS2, AS4, AS5, AS6)', () => {
  it('collapses identical pieces into one row with a count, under a set and slot header (AS2)', () => {
    const { first } = setup();
    render(<AssessmentPage />);
    const counts = screen.getAllByTestId('assess-count').map((c) => c.textContent);
    expect(counts).toContain('×4');
    expect(screen.getAllByTestId('assess-group-head').length).toBeGreaterThan(0);
    const heads = screen.getAllByTestId('assess-group-head').map((h) => h.textContent ?? '');
    expect(heads.some((t) => t.includes(gd.setById[first.setId].name))).toBe(true);
    // fewer rows than pieces: the four identical pieces are one row
    const total = Number(/(\d+)/.exec(screen.getByTestId('assess-discard').textContent!)![1]);
    expect(rows().length).toBeLessThanOrEqual(total - 3);
  });

  it('keeping a collapsed row tags every piece in it (AS2)', async () => {
    const user = userEvent.setup();
    setup();
    render(<AssessmentPage />);
    const row = rows().find((r) => within(r).queryByText('×4'))!;
    await user.click(within(row).getByTestId('assess-keep'));
    const inv = useApp.getState().account.inventory;
    for (const id of DUPES) expect(inv.find((f) => f.id === id)!.tags).toContain(KEEP_TAG);
  });

  it('shows the piece picture and a grade badge on the rows (AS4)', () => {
    setup();
    render(<AssessmentPage />);
    for (const r of rows().slice(0, 10)) expect(r.querySelector('.piece-img')).toBeTruthy();
    expect(screen.getAllByTestId('assess-grade').length).toBeGreaterThan(0);
    for (const grade of screen.getAllByTestId('assess-grade')) {
      expect(grade).toHaveClass('grade-mark');
      expect(grade.textContent).toMatch(/^(ZERO|[A-Z]{1,3})[+-]?$/);
    }
  });

  it('shows the reasons as chips, with the sentences on expand (AS5)', async () => {
    const user = userEvent.setup();
    setup();
    render(<AssessmentPage />);
    const row = rows()[0];
    expect(within(row).getAllByTestId('reason-chip').length).toBeGreaterThan(0);
    expect(within(row).queryByTestId('reason-details')).toBeNull();
    await user.click(within(row).getByTestId('reason-toggle'));
    const details = within(row).getByTestId('reason-details');
    expect(details.querySelectorAll('li').length).toBe(within(row).getAllByTestId('reason-chip').length);
    for (const chip of within(row).getAllByTestId('reason-chip')) expect(chip.textContent!.length).toBeLessThan(40);
  });

  it('shows who the piece suits best as an avatar chip with potential bars (AS6)', () => {
    setup();
    render(<AssessmentPage />);
    const withWho = screen.getAllByTestId('assess-bestfor');
    expect(withWho.length).toBeGreaterThan(0);
    for (const c of withWho.slice(0, 5)) {
      expect(c.querySelector('.avatar')).toBeTruthy();
      expect(within(c).getByTestId('potential-bar').querySelectorAll('span').length).toBe(3);
    }
  });
});

describe('Storage Assessment tools (AS7-AS12)', () => {
  it('marks only one set when asked, with that set\'s count (AS7)', async () => {
    const user = userEvent.setup();
    setup();
    render(<AssessmentPage />);
    const select = screen.getByTestId('assess-mark-set');
    const values = await searchOptionValues(select);
    const labels = await searchOptionLabels(select);
    const options = values.map((value, i) => ({ value, text: labels[i] })).filter((o) => o.value);
    expect(options.length).toBeGreaterThan(1);
    const all = Number(/All sets \((\d+)\)/.exec(labels[0])![1]);
    const opt = options[0];
    const n = Number(/\((\d+)\)$/.exec(opt.text)![1]);
    expect(n).toBeLessThan(all);
    await pickSearch(select, opt.value);
    expect(screen.getByTestId('assess-mark')).toHaveTextContent(`${n} piece${n === 1 ? '' : 's'} ·`);
  });

  it('keeps "Include worn pieces" with the filters and remembers it; filters by set and slot (AS8)', async () => {
    const user = userEvent.setup();
    const { first } = setup();
    render(<AssessmentPage />);
    const filters = screen.getByTestId('assess-filters');
    const worn = within(filters).getByTestId('assess-worn') as HTMLInputElement;
    expect(worn.checked).toBe(false);
    await user.click(worn);
    expect(localStorage.getItem('czno.assessWorn')).toBe('true');
    cleanup();
    render(<AssessmentPage />);
    expect((within(screen.getByTestId('assess-filters')).getByTestId('assess-worn') as HTMLInputElement).checked).toBe(true);
    await pickSearch(screen.getByTestId('assess-set-filter'), first.setId);
    await user.selectOptions(screen.getByTestId('assess-slot-filter'), first.slot);
    for (const r of rows()) {
      expect(r.getAttribute('data-group-key')).toContain(`${first.setId}|${first.slot}|`);
    }
  });

  it('lists upgrade candidates by their chance of A or better (AS9)', async () => {
    const user = userEvent.setup();
    setup(undefined, 'random');
    render(<AssessmentPage />);
    await user.click(screen.getByTestId('assess-candidates'));
    expect(screen.getByTestId('assess-enhance')).toHaveClass('on');
    expect((screen.getByTestId('assess-sort') as HTMLSelectElement).value).toBe('chance');
    const chances = screen.queryAllByTestId('assess-likely').map((e) => Number(/(\d+)% to reach A or better/.exec(e.textContent!)![1]));
    expect(chances.length).toBeGreaterThan(0);
    for (let i = 1; i < chances.length; i++) expect(chances[i]).toBeLessThanOrEqual(chances[i - 1]);
    expect(screen.queryAllByTestId('assess-group-head')).toHaveLength(0);
  });

  it('shows how fresh the data is, and warns when the import is old or missing (AS10)', () => {
    setup();
    const { unmount } = render(<AssessmentPage />);
    const box = screen.getByTestId('assess-freshness');
    expect(box).toHaveTextContent(`Game version ${gd.meta.dataVersion}`);
    expect(within(box).getByTestId('fresh-import')).toHaveClass('warn');
    expect(within(box).getByTestId('fresh-import')).toHaveTextContent('No import recorded');
    unmount();
    cleanup();
    setup(new Date().toISOString());
    render(<AssessmentPage />);
    expect(screen.getByTestId('fresh-import')).toHaveClass('ok');
    cleanup();
    setup('2026-01-01T00:00:00Z');
    render(<AssessmentPage />);
    expect(screen.getByTestId('fresh-import')).toHaveClass('warn');
    expect(screen.getByTestId('fresh-import')).toHaveTextContent('more than 14 days ago');
  });

  it('copies the list on screen as text (AS11)', async () => {
    const user = userEvent.setup();
    setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<AssessmentPage />);
    const total = Number(/(\d+)/.exec(screen.getByTestId('assess-discard').textContent!)![1]);
    await user.click(screen.getByTestId('assess-copy'));
    expect(writeText).toHaveBeenCalledTimes(1);
    const text = writeText.mock.calls[0][0] as string;
    expect(text.split('\n')).toHaveLength(total + 1);
    expect(text.split('\n')[0]).toBe('Set | Slot | Level | Main stat | Sub-stats');
    expect(screen.getByTestId('assess-save')).toBeEnabled();
  });

  it('moves with j and k and tags the focused row "keep" with a (AS12)', () => {
    setup();
    render(<AssessmentPage />);
    expect(rows().some((r) => r.classList.contains('as-focus'))).toBe(false);
    fireEvent.keyDown(window, { key: 'j' });
    expect(rows()[0]).toHaveClass('as-focus');
    fireEvent.keyDown(window, { key: 'j' });
    expect(rows()[1]).toHaveClass('as-focus');
    fireEvent.keyDown(window, { key: 'k' });
    expect(rows()[0]).toHaveClass('as-focus');
    // typing in the search box does not move the focus
    fireEvent.keyDown(screen.getByTestId('assess-search'), { key: 'j' });
    expect(rows()[0]).toHaveClass('as-focus');
    const key = rows()[0].getAttribute('data-group-key')!;
    const before = useApp.getState().account.inventory.filter((f) => f.tags.includes(KEEP_TAG)).length;
    fireEvent.keyDown(window, { key: 'a' });
    const kept = useApp.getState().account.inventory.filter((f) => f.tags.includes(KEEP_TAG)).length;
    expect(kept).toBeGreaterThan(before);
    expect(key).toBeTruthy();
  });
});
