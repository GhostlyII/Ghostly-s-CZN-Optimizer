// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GuidedEquipDialog, RESUME_EQUIP_KEY, ResumeGuidedEquip } from '@/ui/components/GuidedEquip';
import { useApp } from '@/state/store';
import { useEquipScan } from '@/state/equipScan';
import { emptyAccount } from '@/persistence/schema';
import type { Fragment } from '@/domain/types';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const piece = (id: string, slot: Fragment['slot'], level: number, rarity: Fragment['rarity'] = 'legendary'): Fragment => ({
  id,
  slot,
  setId: 'tetras-authority',
  rarity,
  level,
  mainStat: { stat: slot === 'shock' ? 'atkFlat' : slot === 'suppression' ? 'defFlat' : 'hpFlat', value: 22 },
  substats: [],
  locked: false,
  favorite: false,
  equippedBy: null,
  reservedFor: null,
  tags: [],
  notes: '',
  source: { kind: 'manual', at: '2026-10-16T00:00:00.000Z' },
  createdAt: '2026-10-16T00:00:00.000Z',
  updatedAt: '2026-10-16T00:00:00.000Z',
});

describe('Equip in game window', () => {
  it('handles every piece of the build, whatever its rarity or level (all six slots)', () => {
    const pieces = { shock: piece('a', 'shock', 5), suppression: piece('b', 'suppression', 4, 'rare'), denial: piece('c', 'denial', 2) };
    render(<GuidedEquipDialog characterId="olga" pieces={pieces} onClose={() => {}} />);
    const card = screen.getByTestId('equip-for-me');
    expect(card).not.toHaveTextContent('skips these slots');
    expect(card).toHaveTextContent('All six slots are checked');
  });

  it('records the build in Ghostly’s CZN Optimizer once Equip for me has put every piece on in the game', async () => {
    const pieces = { shock: piece('a', 'shock', 5), ideal: piece('b', 'ideal', 5) };
    act(() => useApp.setState({ account: { ...emptyAccount(), inventory: [pieces.shock, pieces.ideal] } }));
    act(() =>
      useEquipScan.setState({ mode: 'equip', status: 'finished', message: 'done', equipped: { characterId: 'olga', slots: [{ slot: 'shock', outcome: 'equipped' }, { slot: 'ideal', outcome: 'already' }] } }),
    );
    render(<GuidedEquipDialog characterId="olga" pieces={pieces} onClose={() => {}} />);
    await act(async () => undefined);
    expect(useApp.getState().account.inventory.map((f) => f.equippedBy)).toEqual(['olga', 'olga']);
  });

  it('does not record the build when a piece was not found', async () => {
    const pieces = { shock: piece('a', 'shock', 5), ideal: piece('b', 'ideal', 5) };
    act(() => useApp.setState({ account: { ...emptyAccount(), inventory: [pieces.shock, pieces.ideal] } }));
    act(() =>
      useEquipScan.setState({ mode: 'equip', status: 'finished', message: 'done', equipped: { characterId: 'olga', slots: [{ slot: 'shock', outcome: 'equipped' }, { slot: 'ideal', outcome: 'not-found' }] } }),
    );
    render(<GuidedEquipDialog characterId="olga" pieces={pieces} onClose={() => {}} />);
    await act(async () => undefined);
    expect(useApp.getState().account.inventory.map((f) => f.equippedBy)).toEqual([null, null]);
  });

  it('reopens itself after "Restart as administrator" for the same character and pieces', async () => {
    const f = piece('frag-1', 'shock', 5);
    // The Tauri app mounts before the account has loaded: the dialog waits for it.
    act(() => useApp.setState({ status: 'loading', account: emptyAccount() }));
    localStorage.setItem(RESUME_EQUIP_KEY, JSON.stringify({ characterId: 'olga', pieces: { shock: 'frag-1' } }));
    render(<ResumeGuidedEquip />);
    expect(screen.queryByTestId('guided-equip')).toBeNull();
    act(() => useApp.setState({ status: 'ready', account: { ...emptyAccount(), inventory: [f] } }));
    expect(await screen.findByTestId('guided-equip')).toHaveTextContent('Equip in game: Olga');
    expect(screen.getByTestId('guided-shock')).toHaveTextContent('Tetra');
    // Used once: a later start does not reopen it.
    expect(localStorage.getItem(RESUME_EQUIP_KEY)).toBeNull();
  });
});
