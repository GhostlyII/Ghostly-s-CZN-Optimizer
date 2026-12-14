import { fragmentKey } from '../io/importer';
import { SLOT_IDS, type Fragment, type SlotId } from '../types';

export interface EquipChange {
  fragmentId: string;
  from: string | null;
  to: string | null;
}

/** Fragments currently equipped by a character, keyed by slot. */
export function equippedMap(inventory: Fragment[], characterId: string): Partial<Record<SlotId, Fragment>> {
  const out: Partial<Record<SlotId, Fragment>> = {};
  for (const f of inventory) if (f.equippedBy === characterId) out[f.slot] = f;
  return out;
}

/**
 * Set the equipment of one character. `slots` maps slot -> fragment id (or null to empty the slot);
 * slots not mentioned are left as they are. Pieces taken from other characters are removed from them.
 * Never leaves two fragments in the same character slot.
 */
export function applySlots(inventory: Fragment[], characterId: string, slots: Partial<Record<SlotId, string | null>>, now = new Date().toISOString()): { inventory: Fragment[]; changes: EquipChange[] } {
  const byId = new Map(inventory.map((f, i) => [f.id, i]));
  const next = inventory.slice();
  const changes: EquipChange[] = [];
  const setOwner = (i: number, owner: string | null) => {
    const f = next[i];
    if ((f.equippedBy ?? null) === owner) return;
    changes.push({ fragmentId: f.id, from: f.equippedBy ?? null, to: owner });
    next[i] = { ...f, equippedBy: owner, updatedAt: now };
  };
  for (const slot of SLOT_IDS) {
    if (!(slot in slots)) continue;
    const wantId = slots[slot] ?? null;
    if (wantId !== null) {
      const wi = byId.get(wantId);
      if (wi === undefined) throw new Error(`Fragment ${wantId} not found.`);
      if (next[wi].slot !== slot) throw new Error(`Fragment ${wantId} is a ${next[wi].slot} piece, not ${slot}.`);
    }
    // Unequip whatever this character currently has in the slot (unless it is the wanted piece).
    for (let i = 0; i < next.length; i++) {
      const f = next[i];
      if (f.equippedBy === characterId && f.slot === slot && f.id !== wantId) setOwner(i, null);
    }
    if (wantId !== null) setOwner(byId.get(wantId)!, characterId);
  }
  return { inventory: next, changes };
}

export function unequipAll(inventory: Fragment[], characterId: string, now = new Date().toISOString()): { inventory: Fragment[]; changes: EquipChange[] } {
  return applySlots(inventory, characterId, Object.fromEntries(SLOT_IDS.map((s) => [s, null])), now);
}

/** Groups of two or more fragments with identical stats. They are reported, never merged automatically. */
export function findDuplicateGroups(inventory: Fragment[]): Fragment[][] {
  const map = new Map<string, Fragment[]>();
  for (const f of inventory) {
    const k = fragmentKey(f);
    map.set(k, [...(map.get(k) ?? []), f]);
  }
  return [...map.values()].filter((g) => g.length > 1);
}

export interface InventoryStats {
  total: number;
  bySlot: Record<SlotId, number>;
  byRarity: Record<string, number>;
  bySet: Record<string, number>;
  equipped: number;
  locked: number;
  reserved: number;
  maxLevel: number;
}

export function inventoryStats(inventory: Fragment[], maxLevelOf: (r: Fragment['rarity']) => number): InventoryStats {
  const s: InventoryStats = {
    total: inventory.length,
    bySlot: Object.fromEntries(SLOT_IDS.map((x) => [x, 0])) as Record<SlotId, number>,
    byRarity: {},
    bySet: {},
    equipped: 0,
    locked: 0,
    reserved: 0,
    maxLevel: 0,
  };
  for (const f of inventory) {
    s.bySlot[f.slot]++;
    s.byRarity[f.rarity] = (s.byRarity[f.rarity] ?? 0) + 1;
    s.bySet[f.setId] = (s.bySet[f.setId] ?? 0) + 1;
    if (f.equippedBy) s.equipped++;
    if (f.locked) s.locked++;
    if (f.reservedFor) s.reserved++;
    if (f.level >= maxLevelOf(f.rarity)) s.maxLevel++;
  }
  return s;
}
