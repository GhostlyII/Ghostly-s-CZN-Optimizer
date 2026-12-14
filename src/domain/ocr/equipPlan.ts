import type { FragmentDraft } from '../calc/rolls';
import type { GameData } from '../gameData';
import { displayKey, newId } from '../io/importer';
import { SLOT_IDS, type Fragment, type SlotId } from '../types';

/**
 * Turns what the equipment pass read into concrete changes: which inventory piece each character
 * wears in each slot. Worn pieces are matched to the inventory by their stats (rounded as the game
 * shows them). Among identical copies the piece the character already wears in the app wins, then an
 * unequipped one, then any other; one piece is never given to two slots. A worn piece that is not in
 * the inventory becomes a new fragment.
 */

export interface ScannedCharacter {
  characterId: string;
  /** Slots that showed a piece in game. Slots not listed were empty. */
  filled: SlotId[];
  pieces: { slot: SlotId; draft: FragmentDraft | null; problems: string[] }[];
}

export type SlotOutcome =
  | { kind: 'match'; fragmentId: string; movedFrom: string | null; already: boolean }
  | { kind: 'new'; fragment: Fragment }
  | { kind: 'empty'; unequips: string | null }
  | { kind: 'unreadable'; problems: string[] };

export interface CharacterEquipPlan {
  characterId: string;
  slots: Record<SlotId, SlotOutcome>;
  /** True when every slot was read cleanly; characters with an unreadable slot are skipped by default. */
  complete: boolean;
  changes: number;
}

export function planEquipment(gd: GameData, inventory: Fragment[], scanned: ScannedCharacter[], now = new Date().toISOString()): CharacterEquipPlan[] {
  const byKey = new Map<string, Fragment[]>();
  for (const f of inventory) {
    const k = displayKey(gd, f);
    byKey.set(k, [...(byKey.get(k) ?? []), f]);
  }
  const used = new Set<string>();
  const plans: CharacterEquipPlan[] = [];
  for (const c of scanned) {
    const slots = {} as Record<SlotId, SlotOutcome>;
    let complete = true;
    let changes = 0;
    for (const slot of SLOT_IDS) {
      const current = inventory.find((f) => f.equippedBy === c.characterId && f.slot === slot) ?? null;
      if (!c.filled.includes(slot)) {
        slots[slot] = { kind: 'empty', unequips: current?.id ?? null };
        if (current) changes++;
        continue;
      }
      const worn = c.pieces.find((p) => p.slot === slot);
      if (!worn?.draft || worn.problems.length) {
        slots[slot] = { kind: 'unreadable', problems: worn?.problems.length ? worn.problems : ['This slot was not read.'] };
        complete = false;
        continue;
      }
      const draft = worn.draft;
      const candidates = (byKey.get(displayKey(gd, draft)) ?? []).filter((f) => !used.has(f.id));
      const pick =
        candidates.find((f) => f.equippedBy === c.characterId) ?? candidates.find((f) => !f.equippedBy) ?? candidates[0] ?? null;
      if (pick) {
        used.add(pick.id);
        const already = pick.equippedBy === c.characterId && pick.slot === slot;
        slots[slot] = { kind: 'match', fragmentId: pick.id, movedFrom: pick.equippedBy && pick.equippedBy !== c.characterId ? pick.equippedBy : null, already };
        if (!already) changes++;
      } else {
        const fragment: Fragment = {
          ...draft,
          substats: draft.substats.map((s) => ({ ...s })),
          id: newId(),
          locked: false,
          favorite: false,
          equippedBy: null,
          reservedFor: null,
          tags: [],
          notes: '',
          source: { kind: 'ocr', at: now },
          createdAt: now,
          updatedAt: now,
        };
        slots[slot] = { kind: 'new', fragment };
        changes++;
      }
    }
    plans.push({ characterId: c.characterId, slots, complete, changes });
  }
  return plans;
}

/** One slot of a guided equip: what the build wants there and what the game showed. */
export interface GuideSlot {
  slot: SlotId;
  target: Fragment | null;
  /** match: the game shows the target piece; different: another piece; empty: nothing worn; unreadable: could not read it; extra: the build leaves it empty but a piece is worn. */
  status: 'match' | 'different' | 'empty' | 'unreadable' | 'extra';
  worn: FragmentDraft | null;
  problems: string[];
}

/**
 * Compares what the game shows on a character with a target build, slot by slot. Pieces are the same
 * when their stats are equal as the game displays them (the same rule as planEquipment).
 */
export function compareWithTarget(gd: GameData, target: Partial<Record<SlotId, Fragment | null>>, read: ScannedCharacter): { slots: GuideSlot[]; done: boolean } {
  const slots = SLOT_IDS.map((slot): GuideSlot => {
    const t = target[slot] ?? null;
    const filled = read.filled.includes(slot);
    const worn = read.pieces.find((p) => p.slot === slot);
    if (!filled) return { slot, target: t, status: t ? 'empty' : 'match', worn: null, problems: [] };
    if (!worn?.draft || worn.problems.length) return { slot, target: t, status: 'unreadable', worn: null, problems: worn?.problems.length ? worn.problems : ['This slot was not read.'] };
    if (!t) return { slot, target: null, status: 'extra', worn: worn.draft, problems: [] };
    return { slot, target: t, status: displayKey(gd, worn.draft) === displayKey(gd, t) ? 'match' : 'different', worn: worn.draft, problems: [] };
  });
  return { slots, done: slots.every((s) => s.status === 'match' || s.status === 'extra') };
}

/** New fragments to add, and the slot assignments for applySlots, for the chosen characters. */
export function equipmentChanges(plans: CharacterEquipPlan[], chosen: Set<string>): { added: Fragment[]; assignments: Record<string, Partial<Record<SlotId, string | null>>> } {
  const added: Fragment[] = [];
  const assignments: Record<string, Partial<Record<SlotId, string | null>>> = {};
  for (const p of plans) {
    if (!chosen.has(p.characterId)) continue;
    const a: Partial<Record<SlotId, string | null>> = {};
    for (const slot of SLOT_IDS) {
      const o = p.slots[slot];
      if (o.kind === 'match') a[slot] = o.fragmentId;
      else if (o.kind === 'new') {
        added.push(o.fragment);
        a[slot] = o.fragment.id;
      } else if (o.kind === 'empty') a[slot] = null;
      // unreadable: left as it is in the app
    }
    assignments[p.characterId] = a;
  }
  return { added, assignments };
}
