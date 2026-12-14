// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { SLOT_IDS } from '@/domain/types';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { RollWorthTable } from '@/ui/components/RollWorthTable';
import { CharacterPage } from '@/ui/pages/CharacterPage';

/** 5.0.137: "Why this grade" on a piece, and "How this is scored" on the character page. */
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeEach(async () => {
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'character', characterId: 'renoa', toasts: [], confirmReq: null }, true);
  await useApp.getState().init(new MemoryStorageAdapter());
  act(() => {
    const st = useApp.getState();
    st.addFragments(generateFragments(gd, { count: 120, seed: 7, levels: 'max', rarityWeights: { uncommon: 0, rare: 0 } }).map((f, i) => ({ ...f, id: `frag-${i}` })));
    st.updateCharacter('renoa', { owned: true });
    for (const slot of SLOT_IDS) {
      const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
      if (f) st.equip('renoa', f.id);
    }
  });
});
afterEach(() => cleanup());

describe('Why this grade (5.0.137)', () => {
  it('the grade badge opens the explanation without selecting the card', async () => {
    const user = userEvent.setup();
    render(<CharacterPage />);
    const card = screen.getByTestId('slot-card-shock');
    expect(screen.queryByTestId('piece-why')).toBeNull();
    await user.click(within(card).getByTestId('piece-why-open'));
    const why = screen.getByTestId('piece-why');
    expect(screen.queryByTestId('slot-picker')).toBeNull(); // the card's own click (open the slot picker) did not fire
    expect(within(why).getByTestId('piece-why-main')).toHaveTextContent(/Main stat .*Renoa/);
    expect(within(why).getByTestId('piece-why-table').querySelectorAll('tbody tr').length).toBeGreaterThan(0);
    expect(within(why).getByTestId('piece-why-total')).toHaveTextContent(/points = [A-Z]+/);
    expect(within(why).getByTestId('piece-why-total')).toHaveTextContent(/A needs 4 points, S needs 5/);
    expect(within(why).getByTestId('piece-why-basis')).toHaveTextContent(/Worth per roll/);
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('piece-why')).toBeNull();
    // the rest of the card still opens the picker
    await user.click(card);
    expect(screen.getByTestId('slot-picker')).toBeInTheDocument();
  });

  it('Enter on the grade button opens the explanation, not the card, and the badge is one tab stop', async () => {
    const user = userEvent.setup();
    render(<CharacterPage />);
    const card = screen.getByTestId('slot-card-shock');
    const btn = within(card).getByTestId('piece-why-open');
    expect(btn.querySelectorAll('[tabindex]')).toHaveLength(0); // no focusable Tip inside the button
    btn.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('piece-why')).toBeInTheDocument();
    expect(screen.queryByTestId('slot-picker')).toBeNull();
  });

  it('the character page explains the score: the 80/20 line and what one more roll is worth', () => {
    render(<CharacterPage />);
    const why = screen.getByTestId('score-why');
    expect(within(why).getByTestId('score-grade-line')).toHaveTextContent(/Build grade = 80% from the pieces \(.*%\) \+ 20% from damage or role \(.*%\) = /);
    const table = within(why).getByTestId('roll-worth');
    expect(within(table).getByTestId('roll-worth-critRate')).toBeInTheDocument();
    expect(within(table).getByTestId('roll-worth-critDmg')).toBeInTheDocument();
    // 5.0.138: a row only for a stat with a positive change; every other pool stat is named in one of the muted reason lines.
    const rowStats = [...table.querySelectorAll('tbody tr')].map((tr) => tr.getAttribute('data-testid')!.replace('roll-worth-', ''));
    const listed = ['notWeighted', 'cap', 'alwaysCrit'].flatMap((r) => (screen.queryByTestId(`roll-worth-zero-${r}`)?.textContent ?? '').replace(/^[^:]*: /, '').replace(/\.$/, '').split(', ').filter(Boolean));
    for (const s of gd.substatPool) {
      const named = listed.includes(gd.statById[s].label);
      expect(rowStats.includes(s) !== named).toBe(true); // in the table XOR in a reason line, never both and never neither
    }
    expect(within(why).getByTestId('roll-worth').querySelector('thead')).toHaveTextContent('Damage change');
    expect(within(why).getByTestId('score-basis')).toHaveTextContent(/Renoa/);
  });
});

describe('RollWorthTable (5.0.137 review)', () => {
  const row = (stat: string, roll: number, delta: number, base: number, zeroReason?: 'cap' | 'alwaysCrit' | 'notWeighted') => ({ stat, roll, delta, deltaPct: base ? (delta / base) * 100 : 0, base, zeroReason }) as never;
  it('shows up to two decimals, the zero reasons and the average-roll note', () => {
    render(<RollWorthTable rows={[row('extraDmg', 3.05, 2, 100), row('atkFlat', 6.5, 1, 100), row('critRate', 1.6, 0, 100, 'alwaysCrit')]} />);
    const t = screen.getByTestId('roll-worth');
    expect(within(t).getByTestId('roll-worth-extraDmg')).toHaveTextContent('+3.05%');
    expect(within(t).getByTestId('roll-worth-atkFlat')).toHaveTextContent('+6.5');
    // 5.0.138: the zero row is no table row any more; its reason is one muted line naming the stat.
    expect(within(t).queryByTestId('roll-worth-critRate')).toBeNull();
    expect(screen.getByTestId('roll-worth-zero-alwaysCrit')).toHaveTextContent('Every hit counts as a crit for this goal: Crit Chance.');
    expect(document.body).toHaveTextContent("Average roll = the middle of the game's roll range (each step assumed equally likely).");
  });
  it('is hidden when there is no score to compare to', () => {
    render(<RollWorthTable rows={[row('atkFlat', 6.5, 0, 0)]} />);
    expect(screen.queryByTestId('roll-worth')).toBeNull();
    expect(screen.getByTestId('roll-worth-empty')).toHaveTextContent('Equip pieces to see what one more roll is worth.');
  });
});
