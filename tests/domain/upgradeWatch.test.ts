import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { isUpgradeOf, matchUpgradePiece, upgradeChanges, upgradePatch } from '@/domain/calc/upgradeWatch';
import type { FragmentDraft } from '@/domain/calc/rolls';
import type { Fragment, StatId } from '@/domain/types';

const gd = bundledGameData();
const T = '2026-10-25T00:00:00.000Z';
type Sub = [StatId, number, number];

/** the owner's Prelude to a Hero Shock from +0 to +5 (screenshots 174-180), as the Upgrade screen reads it. */
const step = (level: number, main: number, subs: Sub[]): FragmentDraft => ({
  slot: 'shock',
  setId: 'prelude-to-a-hero',
  rarity: 'legendary',
  level,
  mainStat: { stat: 'atkFlat', value: main },
  substats: subs.map(([stat, value, rolls]) => ({ stat, value, rolls })),
});
const SEQ: FragmentDraft[] = [
  step(0, 12, [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1]]),
  step(1, 14, [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.1, 1]]),
  step(2, 16, [['atkPct', 1, 1], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 2]]),
  step(3, 18, [['atkPct', 2, 2], ['critDmg', 3.8, 1], ['hpFlat', 10, 1], ['defPct', 1.9, 2]]),
  step(4, 20, [['atkPct', 2, 2], ['critDmg', 3.8, 1], ['hpFlat', 21, 2], ['defPct', 1.9, 2]]),
  step(5, 22, [['atkPct', 2, 2], ['critDmg', 3.8, 1], ['hpFlat', 21, 2], ['defPct', 3, 3]]),
];
const piece = (id: string, d: FragmentDraft): Fragment => ({
  ...d,
  id,
  locked: false,
  favorite: false,
  equippedBy: null,
  reservedFor: null,
  tags: [],
  notes: '',
  source: { kind: 'manual', at: T },
  createdAt: T,
  updatedAt: T,
});

describe('following a piece on the Upgrade screen (phase 4)', () => {
  it('each screen is an upgrade of every earlier one, never of a later one', () => {
    for (let i = 0; i < SEQ.length; i++)
      for (let j = 0; j < SEQ.length; j++) expect({ i, j, ok: isUpgradeOf(gd, SEQ[i], SEQ[j]) }).toEqual({ i, j, ok: j >= i });
  });

  it('finds the app copy even when it is several upgrades behind, and follows it with the hint', () => {
    const other = piece('other', { ...SEQ[0], substats: [{ stat: 'critRate', value: 1.5, rolls: 1 }, { stat: 'hpFlat', value: 10, rolls: 1 }, { stat: 'defFlat', value: 5, rolls: 1 }] });
    const inv = [piece('p', SEQ[0]), other];
    expect(matchUpgradePiece(gd, inv, SEQ[0])).toEqual({ piece: inv[0], upgrades: 0 });
    expect(matchUpgradePiece(gd, inv, SEQ[3])).toEqual({ piece: inv[0], upgrades: 3 });
    expect(matchUpgradePiece(gd, inv, SEQ[5], 'p')).toEqual({ piece: inv[0], upgrades: 5 });
  });

  it('does not guess between two copies, unless one is the piece it was following', () => {
    const inv = [piece('a', SEQ[0]), piece('b', SEQ[0])];
    expect(matchUpgradePiece(gd, inv, SEQ[1])).toEqual({ piece: null, reason: 'several' });
    expect(matchUpgradePiece(gd, inv, SEQ[1], 'b')).toMatchObject({ piece: { id: 'b' } });
  });

  it('a piece that went down, or another piece, is not matched', () => {
    expect(matchUpgradePiece(gd, [piece('p', SEQ[3])], SEQ[1])).toEqual({ piece: null, reason: 'none' });
    const lowerHp = { ...SEQ[2], substats: SEQ[2].substats.map((s) => (s.stat === 'hpFlat' ? { ...s, value: 8 } : s)) };
    expect(isUpgradeOf(gd, SEQ[1], lowerHp)).toBe(false);
  });

  it('describes each upgrade and patches the app copy', () => {
    expect(upgradeChanges(gd, SEQ[0], SEQ[1])).toEqual([{ stat: 'defPct', delta: 1.1, added: true }]);
    expect(upgradeChanges(gd, SEQ[1], SEQ[2])).toEqual([{ stat: 'defPct', delta: 0.8, added: false }]);
    expect(upgradeChanges(gd, SEQ[3], SEQ[4])).toEqual([{ stat: 'hpFlat', delta: 11, added: false }]);
    expect(upgradePatch(SEQ[5])).toEqual({ level: 5, mainStat: SEQ[5].mainStat, substats: SEQ[5].substats });
  });
});
