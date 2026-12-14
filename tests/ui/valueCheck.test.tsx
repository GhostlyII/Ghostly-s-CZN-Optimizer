// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { markValueCheck, validateFragment } from '@/domain/calc/rolls';
import { bundledGameData } from '@/domain/gameData';
import { applyImport, planImport } from '@/domain/io/importer';
import type { Fragment } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { FragmentCard } from '@/ui/components/FragmentCard';
import { FragmentEditor } from '@/ui/components/FragmentEditor';

const gd = bundledGameData();
afterEach(() => cleanup());

const at = '2026-12-03T00:00:00.000Z';
const piece = (over: Partial<Fragment> = {}): Fragment => ({
  id: 'f1',
  slot: 'ideal',
  setId: 'tetras-authority',
  rarity: 'legendary',
  level: 5,
  mainStat: { stat: 'critRate', value: 27 },
  substats: [
    { stat: 'critDmg', value: 10.5 },
    { stat: 'atkFlat', value: 5 },
    { stat: 'egoRecovery', value: 10 },
    { stat: 'extraDmg', value: 6 },
  ],
  locked: false,
  favorite: false,
  equippedBy: null,
  reservedFor: null,
  tags: [],
  notes: '',
  source: { kind: 'import', at },
  createdAt: at,
  updatedAt: at,
  ...over,
});

/** A hub-czn style snapshot with one piece whose Crit DMG cannot come from any roll count. */
const snapshot = (critDmg: number) => ({
  capture_time: '2026-12-03T12:00:00',
  inventory: {
    res: 'ok',
    piece_items: [
      {
        id: 910001,
        res_id: 3314009,
        level: 5,
        lock: false,
        char_res_id: 0,
        stat_list: [
          { stat: 'S_ATK_INC_ADD_OUT', slot: 0, type: 0, value: 22 },
          { stat: 'S_CRI_INC_ADD', slot: 1, type: 1, value: 2.0 },
          { stat: 'S_CRI_DMG_RATE_INC_ADD', slot: 2, type: 1, value: critDmg },
          { stat: 'S_ATK_INC_RATE_OUT', slot: 3, type: 1, value: 1.3 },
        ],
      },
    ],
  },
  characters: { res: 'ok', user: { nickname: 'x' }, characters: [] },
});
const plan = (snap: unknown) => {
  const r = planImport(gd, emptyAccount(), JSON.stringify(snap), 'Game sync (global)');
  if (!r.ok) throw new Error(r.error);
  return r.plan;
};

describe('values that fail the roll check: imported but marked', () => {
  it('a synced piece with an impossible value is kept, marked, and listed with a warning', () => {
    const p = plan(snapshot(99));
    expect(p.items[0].status).toBe('new');
    expect(p.items[0].errors).toEqual([]);
    expect(p.items[0].warnings.join(' ')).toMatch(/Values look wrong - check this piece/);
    expect(p.items[0].incoming.valueCheck).toBe('failed');
    const acct = applyImport(emptyAccount(), p, { mode: 'merge', identical: 'skip', importEquipment: true }).account;
    expect(acct.inventory).toHaveLength(1);
    expect(acct.inventory[0].valueCheck).toBe('failed');
    // true roll counts from the sync are kept
    expect(acct.inventory[0].substats.every((s) => typeof s.rolls === 'number')).toBe(true);
  });

  it('a legal synced piece carries no marker', () => {
    const p = plan(snapshot(4));
    expect(p.items[0].incoming.valueCheck).toBeUndefined();
  });

  it('markValueCheck sets and clears the marker', () => {
    const bad = piece({ substats: [{ stat: 'critDmg', value: 99 }] });
    expect(validateFragment(gd, bad).rollErrors.length).toBeGreaterThan(0);
    const marked = markValueCheck(gd, bad);
    expect(marked.valueCheck).toBe('failed');
    expect(markValueCheck(gd, { ...marked, substats: [{ stat: 'critDmg', value: 4 }] }).valueCheck).toBeUndefined();
  });

  it('the card shows a warning chip only for marked pieces', () => {
    render(<FragmentCard f={piece({ valueCheck: 'failed' })} />);
    expect(screen.getByTestId('value-check')).toHaveTextContent('Values look wrong - check this piece');
    cleanup();
    render(<FragmentCard f={piece()} />);
    expect(screen.queryByTestId('value-check')).toBeNull();
  });
});

describe('editor: marker cleared on a valid edit; roll counts kept only when chosen', () => {
  const open = (f: Fragment) => {
    act(() => useApp.setState({ gd, account: { ...emptyAccount(), inventory: [f] } }));
    render(<FragmentEditor initial={f} onClose={() => {}} />);
  };

  it('a marked piece cannot be saved until its values are fixed, then the marker goes', async () => {
    open(piece({ valueCheck: 'failed', substats: [{ stat: 'critDmg', value: 99 }] }));
    expect(screen.getByTestId('save-fragment')).toBeDisabled();
    const v = screen.getByTestId('sub-value-0');
    await userEvent.clear(v);
    await userEvent.type(v, '4.8');
    expect(screen.getByTestId('save-fragment')).toBeEnabled();
    await userEvent.click(screen.getByTestId('save-fragment'));
    const saved = useApp.getState().account.inventory[0];
    expect(saved.valueCheck).toBeUndefined();
    // the count came from typing, not from a choice: not saved
    expect(saved.substats[0].rolls).toBeUndefined();
  });

  it('a roll count the player picked is saved with the line', async () => {
    open(piece({ substats: [{ stat: 'critDmg', value: 4.8 }] }));
    await userEvent.selectOptions(screen.getByTestId('sub-rolls-0'), '2');
    await userEvent.click(screen.getByTestId('save-fragment'));
    expect(useApp.getState().account.inventory[0].substats[0].rolls).toBe(2);
  });

  it('a count that came with the piece stays saved', async () => {
    open(piece({ substats: [{ stat: 'critDmg', value: 4.8, rolls: 2 }] }));
    await userEvent.click(screen.getByTestId('save-fragment'));
    expect(useApp.getState().account.inventory[0].substats[0].rolls).toBe(2);
  });
});
