import type { GameData } from '../gameData';
import type { Fragment, SlotId } from '../types';
import { SLOT_IDS } from '../types';
import { compareWithTarget, type ScannedCharacter } from './equipPlan';

/** A piece Equip for me should put on: the stats it is recognised by (the same shape as the helper's target). */
type Target = Pick<Fragment, 'slot' | 'setId' | 'rarity' | 'level' | 'mainStat' | 'substats'>;

/**
 * The check after Equip for me (the owner, 2026-11-20): what the character wears in the game now, compared with the build
 * the run was asked to put on, slot by slot. `off` lists each targeted slot that is not as in the build.
 */
export function verifyAfterEquip(gd: GameData, targets: Partial<Record<SlotId, Target>>, worn: ScannedCharacter, only?: SlotId[]): { ok: boolean; off: { slot: SlotId; label: string; status: string }[] } {
  const wanted = Object.fromEntries(SLOT_IDS.map((s) => [s, targets[s] ? (targets[s] as unknown as Fragment) : null]));
  const cmp = compareWithTarget(gd, wanted, worn);
  const off = cmp.slots
    .filter((x) => x.target && x.status !== 'match' && (!only || only.includes(x.slot)))
    .map((x) => ({
      slot: x.slot,
      label: `${gd.slotById[x.slot].numeral} ${gd.slotById[x.slot].name}`,
      status: x.status === 'different' ? 'another piece' : x.status === 'empty' ? 'empty' : 'not readable',
    }));
  return { ok: off.length === 0, off };
}
