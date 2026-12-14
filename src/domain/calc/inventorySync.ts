import type { GameData } from '../gameData';
import { displayKey } from '../io/importer';
import type { Fragment } from '../types';
import type { FragmentDraft } from './rolls';
import { matchUpgradePiece, upgradePatch } from './upgradeWatch';

/**
 * Keeping the saved inventory in step with a Storage sweep (overnight audit 2026-11-22; pure functions, nothing is wired to the app yet).
 * Every piece the sweep read is matched to a saved piece by the same rule the upgrade watch uses (same set, slot, rarity and main stat; level not
 * lower; every saved sub-stat still there and not smaller). Identical twins are paired one to one. A read that fits several saved pieces equally
 * well is reported as ambiguous and changes nothing: the app never guesses.
 */
export interface InventorySyncPlan {
  /** Saved pieces identical to a piece the sweep read. */
  unchanged: string[];
  /** Saved pieces the game shows upgraded since the last sync: the patch brings them up to date. */
  updates: { id: string; patch: Pick<Fragment, 'level' | 'mainStat' | 'substats'> }[];
  /** Pieces the game has that the app does not (no saved piece fits). */
  added: FragmentDraft[];
  /** Reads that fit several saved pieces equally well. */
  ambiguous: FragmentDraft[];
  /** Saved pieces no read matched (dismantled in the game, or not read). */
  unseen: string[];
}

export function planInventorySync(gd: GameData, inventory: Fragment[], reads: FragmentDraft[]): InventorySyncPlan {
  const plan: InventorySyncPlan = { unchanged: [], updates: [], added: [], ambiguous: [], unseen: [] };
  const claimed = new Set<string>();
  const left: FragmentDraft[] = [];
  // Pass 1: exact twins, so an upgrade candidate can never steal a piece that is simply unchanged.
  for (const read of reads) {
    const key = displayKey(gd, read);
    const twin = inventory.find((f) => !claimed.has(f.id) && displayKey(gd, f) === key);
    if (twin) {
      claimed.add(twin.id);
      plan.unchanged.push(twin.id);
    } else left.push(read);
  }
  // Pass 2: upgrades, among the pieces nothing has claimed yet.
  for (const read of left) {
    const m = matchUpgradePiece(gd, inventory.filter((f) => !claimed.has(f.id)), read);
    if (m.piece) {
      claimed.add(m.piece.id);
      plan.updates.push({ id: m.piece.id, patch: upgradePatch(read) });
    } else if (m.reason === 'several') plan.ambiguous.push(read);
    else plan.added.push(read);
  }
  plan.unseen = inventory.filter((f) => !claimed.has(f.id)).map((f) => f.id);
  return plan;
}

/** A new saved piece from a piece the sweep read (not worn by anyone and not locked as far as the sweep knows; the Game Reader sets who wears it). */
export function fragmentFromDraft(draft: FragmentDraft, id: string, at: string): Fragment {
  return {
    id,
    slot: draft.slot,
    setId: draft.setId,
    rarity: draft.rarity,
    level: draft.level,
    mainStat: { ...draft.mainStat },
    substats: draft.substats.map((x) => ({ ...x })),
    locked: false,
    favorite: false,
    equippedBy: null,
    reservedFor: null,
    tags: [],
    notes: '',
    source: { kind: 'ocr', at },
    createdAt: at,
    updatedAt: at,
  };
}

/**
 * What the Assessment page may do with a plan, as plain numbers and wording. Missing pieces are never removed: a saved piece the sweep did not see
 * may have been dismantled in the game, but a sweep that was not complete cannot say so, and even a complete one only reports it.
 */
export function describeSyncPlan(plan: InventorySyncPlan, complete: boolean): { lines: string[]; canUpdate: number; canAdd: number } {
  const lines = [
    `${plan.unchanged.length} saved piece${plan.unchanged.length === 1 ? '' : 's'} identical to the game`,
    `${plan.updates.length} upgraded in the game since the last sync`,
    `${plan.added.length} in the game but not saved${complete ? '' : ' (not added: the sweep was not complete)'}`,
    `${plan.ambiguous.length} unclear (fit several saved pieces equally well; nothing is changed for them)`,
    complete ? `${plan.unseen.length} saved but not seen in the game (reported only; nothing is removed)` : 'Not every piece was read, so no saved piece counts as missing',
  ];
  return { lines, canUpdate: plan.updates.length, canAdd: complete ? plan.added.length : 0 };
}
