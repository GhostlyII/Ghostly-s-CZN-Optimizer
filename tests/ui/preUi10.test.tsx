// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { FragmentEditor } from '@/ui/components/FragmentEditor';
import { InventoryPage } from '@/ui/pages/InventoryPage';
import { OptimizerPage } from '@/ui/pages/OptimizerPage';

const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight;
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetWidth;
});

describe('Fragment editor sub-stat header (pre-1.0 UI)', () => {
  beforeEach(() => {
    act(() => useApp.setState({ gd, account: emptyAccount() }));
  });

  it('shows a Stat / Value / Rolls header on the same four tracks as every row, and keeps the row names', () => {
    render(<FragmentEditor onClose={() => undefined} />);
    const head = screen.getByTestId('sub-line-head');
    expect(Array.from(head.children).map((c) => c.textContent)).toEqual(['Stat', 'Value', 'Rolls', '']);
    const rowFirst = screen.getByTestId('sub-value-0').closest('.sub-line-row')!;
    // Three field cells plus the remove button: the same four tracks as the header.
    expect(rowFirst.children).toHaveLength(head.children.length);
    for (let i = 0; i < 4; i++) {
      expect(screen.getByRole('combobox', { name: `Sub-stat ${i + 1} stat` })).toBeTruthy();
      expect(screen.getByRole('spinbutton', { name: `Sub-stat ${i + 1} value` })).toBeTruthy();
      expect(screen.getByRole('combobox', { name: `Sub-stat ${i + 1} rolls` })).toBeTruthy();
    }
    expect(within(rowFirst as HTMLElement).getByTitle('Clear row')).toBeTruthy();
  });

  it('keeps a row problem on its own row', () => {
    render(<FragmentEditor onClose={() => undefined} />);
    fireEvent.click(screen.getByTestId('sub-stat-0'));
    const options = screen.queryAllByRole('option');
    const crit = options.find((o) => /Crit DMG/i.test(o.textContent ?? ''));
    expect(crit).toBeTruthy();
    fireEvent.click(crit!);
    fireEvent.change(screen.getByTestId('sub-value-0'), { target: { value: '999' } });
    const row = screen.getByTestId('sub-value-0').closest('.sub-line')!;
    expect(screen.queryByTestId('sub-problem-1')).toBeNull();
    expect(within(row as HTMLElement).queryByTestId('sub-problem-0')).not.toBeNull();
  });
});

describe('Inventory table set cell (pre-1.0 UI)', () => {
  const pieces = generateFragments(gd, { count: 12, seed: 5, levels: 'max' });
  it('gives the full set name through the cell title and its text, and the rarity cell uses the text-safe colour', () => {
    // The row list is virtualised: give every element a size so jsdom renders rows.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, bottom: 800, right: 1200, width: 1200, height: 800, x: 0, y: 0, toJSON: () => ({}) });
    const oh = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    const ow = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 800 });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 1200 });
    onTestFinished(() => {
      if (oh) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', oh);
      if (ow) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', ow);
    });
    const account = emptyAccount();
    account.inventory = pieces;
    account.settings.inventoryView = 'table';
    act(() => useApp.setState({ gd, account }));
    render(<InventoryPage />);
    const rows = screen.getAllByTestId('inv-row');
    expect(rows.length).toBeGreaterThan(0);
    const first = rows[0];
    const cell = first.querySelector<HTMLElement>('.inv-set-cell')!;
    expect(cell).toBeTruthy();
    const name = cell.getAttribute('title')!;
    expect(gd.sets.some((s) => s.name === name)).toBe(true);
    expect(within(cell).getByText(name)).toBeTruthy();
    const rarity = Array.from(first.querySelectorAll<HTMLElement>('span')).find((s) => s.style.color.includes('--r-text'));
    expect(rarity).toBeTruthy();
    // The row is not given extra tab stops by the set cell.
    expect(cell.querySelectorAll('button, a, [tabindex]')).toHaveLength(0);
  });
});

describe('Optimizer stat goals: Min / Max table', () => {
  beforeEach(async () => {
    useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
    useUi.setState({ ...initialUi, page: 'optimizer', characterId: 'renoa', toasts: [], confirmReq: null }, true);
    useResults.setState({ byCharacter: {}, team: null });
    await useApp.getState().init(new MemoryStorageAdapter());
    act(() => {
      const st = useApp.getState();
      st.addFragments(generateFragments(gd, { count: 60, seed: 7, levels: 'max' }).map((f, i) => ({ ...f, id: `frag-${i}` })));
      for (const c of ['renoa']) st.updateCharacter(c, { owned: true });
      st.setOptimizerConfig('renoa', {
        ...defaultOptimizerConfig(gd, 'renoa', null),
        constraints: [
          { stat: 'critRate', min: 5, enabled: true },
          { stat: 'critDmg', min: 100, max: 220, enabled: true },
        ],
        setRequirement: { mode: 'any' },
      });
    });
  });

  const box = (stat: string, b: 'minimum' | 'maximum') => screen.getByRole('spinbutton', { name: `${stat} ${b}` }) as HTMLInputElement;
  const read = () => (useApp.getState().account as unknown as { optimizerConfigs: Record<string, { constraints: { stat: string; min?: number; max?: number; enabled: boolean; note?: string }[] }> }).optimizerConfigs;

  it('names each box "<Stat> minimum/maximum" and edits min and max independently', () => {
    render(<OptimizerPage />);
    expect([box('Crit Chance', 'minimum').value, box('Crit Chance', 'maximum').value]).toEqual(['5', '']);
    expect([box('Crit DMG', 'minimum').value, box('Crit DMG', 'maximum').value]).toEqual(['100', '220']);
    fireEvent.change(box('Crit DMG', 'minimum'), { target: { value: '120' } });
    const crit = Object.values(read()).flatMap((c) => c.constraints ?? []).find((c) => c.stat === 'critDmg')!;
    expect(crit.min).toBe(120);
    expect(crit.max).toBe(220);
    fireEvent.change(box('Crit DMG', 'maximum'), { target: { value: '250' } });
    const crit2 = Object.values(read()).flatMap((c) => c.constraints ?? []).find((c) => c.stat === 'critDmg')!;
    expect(crit2.min).toBe(120);
    expect(crit2.max).toBe(250);
  });

  it('clearing one goal keeps the other', () => {
    render(<OptimizerPage />);
    fireEvent.change(box('Crit Chance', 'minimum'), { target: { value: '' } });
    expect(box('Crit DMG', 'minimum').value).toBe('100');
    expect(box('Crit DMG', 'maximum').value).toBe('220');
    // Renoa's defaults hold the guide goal Crit Chance 60, so the cleared own goal stays switched off (blocking the guide goal's
    // return on reload) and never becomes that guide goal (review finding 1).
    const rates = Object.values(read()).flatMap((c) => c.constraints ?? []).filter((c) => c.stat === 'critRate');
    expect(rates).toHaveLength(1);
    expect(rates[0].enabled).toBe(false);
    expect(rates[0].min).toBe(5);
    expect(rates[0].note).toBeUndefined();
    expect(box('Crit Chance', 'minimum').value).toBe('');
    expect(box('Crit Chance', 'minimum').placeholder).toBe('5');
    // Typed again: still an own goal (no guide note).
    fireEvent.change(box('Crit Chance', 'minimum'), { target: { value: '7' } });
    const again = Object.values(read()).flatMap((c) => c.constraints ?? []).filter((c) => c.stat === 'critRate');
    expect(again).toEqual([{ stat: 'critRate', min: 7, enabled: true }]);
  });
});
