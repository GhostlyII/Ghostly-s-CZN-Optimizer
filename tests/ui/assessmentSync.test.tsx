// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { FragmentDraft } from '@/domain/calc/rolls';
import type { Fragment } from '@/domain/types';
import { emptyAccount } from '@/persistence/schema';
import { useMarkPass } from '@/state/markPass';
import { useApp } from '@/state/store';
import { AssessmentPage } from '@/ui/pages/AssessmentPage';

afterEach(() => {
  cleanup();
  localStorage.clear();
  act(() => useMarkPass.setState({ status: 'idle', message: '', reads: [], complete: false, seen: 0, unreadable: 0, expected: null }));
});

const draft = (level: number, subs: [string, number, number][], main = 25): FragmentDraft =>
  ({ slot: 'ideal', setId: 'tetras-authority', rarity: 'legendary', level, mainStat: { stat: 'hpPct', value: main }, substats: subs.map(([stat, value, rolls]) => ({ stat, value, rolls })) }) as FragmentDraft;
const saved = (id: string, d: FragmentDraft): Fragment =>
  ({ ...d, id, locked: false, favorite: false, equippedBy: null, reservedFor: null, tags: [], notes: '', source: { kind: 'ocr', at: '2026-11-22' }, createdAt: '', updatedAt: '' }) as Fragment;

const base = draft(3, [['atkFlat', 7, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 1]]);
const upgraded = draft(4, [['atkFlat', 7, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 3.0, 2]]);
const fresh = draft(0, [['atkFlat', 5, 1], ['critDmg', 2.5, 1], ['hpFlat', 8, 1]], 20);

describe('Assessment: saved pieces vs the game (inventory sync, run 2)', () => {
  it('shows nothing until a sweep has read pieces', () => {
    act(() => useApp.setState({ account: { ...emptyAccount(), inventory: [saved('a', base)] } }));
    render(<AssessmentPage />);
    expect(screen.queryByTestId('assess-sync')).toBeNull();
  });

  it('applies an upgrade, adds a new piece only after a complete sweep, and never removes a saved piece', async () => {
    act(() => useApp.setState({ account: { ...emptyAccount(), inventory: [saved('a', base), saved('gone', draft(5, [['atkFlat', 9, 2], ['critDmg', 6.1, 2], ['hpFlat', 14, 1], ['defPct', 3.4, 1]], 30))] } }));
    act(() => useMarkPass.setState({ status: 'finished', message: 'done', reads: [upgraded, fresh], complete: true, seen: 2, expected: 2, unreadable: 0 }));
    render(<AssessmentPage />);
    const card = screen.getByTestId('assess-sync');
    expect(card).toHaveTextContent('1 upgraded in the game since the last sync');
    expect(card).toHaveTextContent('1 saved but not seen in the game (reported only; nothing is removed)');
    const user = userEvent.setup();
    await user.click(screen.getByTestId('assess-sync-update'));
    expect(useApp.getState().account.inventory.find((f) => f.id === 'a')!.level).toBe(4);
    expect(useApp.getState().account.inventory).toHaveLength(2);
    expect(screen.getByTestId('assess-sync-add')).toBeEnabled();
  });

  it('does not offer to add pieces after an incomplete sweep', () => {
    act(() => useApp.setState({ account: { ...emptyAccount(), inventory: [saved('a', base)] } }));
    act(() => useMarkPass.setState({ status: 'finished', message: 'done', reads: [base, fresh], complete: false, seen: 2, expected: null, unreadable: 0 }));
    render(<AssessmentPage />);
    expect(screen.getByTestId('assess-sync')).toHaveTextContent('Not every piece was read, so no saved piece counts as missing');
    expect(screen.getByTestId('assess-sync-add')).toBeDisabled();
  });
});
