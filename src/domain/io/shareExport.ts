import type { BuildProfile, Fragment, Loadout } from '../types';
import type { AccountDocument } from '../../persistence/schema';

/**
 * "Export for a friend" (Q36, the owner 2026-11-27): an importable file of the pieces, saved builds and custom build types WITHOUT anything that
 * identifies the account: no game id (gameUid), no Sync identity (account name, region), no import ids or history, no partner cards, no
 * characters' own progress or notes, no settings. Piece and build ids are replaced by ids made from the piece's own content, so they say
 * nothing about the account and importing the same file twice finds the same pieces.
 *
 * Custom build types keep their names (and ids) but lose their notes, source text and links, and saved builds keep their names but not their notes.
 *
 * Kept out on purpose too: who wears a piece (equippedBy), reservations, notes, tags, favorites and locks (personal choices, and the friend's
 * characters are not yours), and the original created / updated times (set to the export time).
 *
 * EXPORT_FORMAT lives in exportFormat.ts, which imports this file; the same text is repeated here to avoid a circular import (a test keeps them equal).
 * The matching import is in shareImport.ts.
 */
export const SHARE_FORMAT = 'czno-optimizer';

/** Small, stable 53-bit string hash (cyrb53): ids from content, not from the account. */
function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** The piece's own content (not its id): the same key the importer uses to spot a piece with the same stats. */
function contentKey(f: Pick<Fragment, 'slot' | 'setId' | 'rarity' | 'level' | 'mainStat' | 'substats'>): string {
  const subs = [...f.substats].map((s) => `${s.stat}:${s.value}`).sort().join(',');
  return `${f.slot}|${f.setId}|${f.rarity}|${f.level}|${f.mainStat.stat}:${f.mainStat.value}|${subs}`;
}

export interface ShareData {
  inventory: Fragment[];
  loadouts: Loadout[];
  customProfiles: BuildProfile[];
}

/**
 * A custom build type for the share file. Its name and numbers stay (and its id, so importing it twice finds the same type), but the free text a
 * person typed does not travel: notes, the source note / link and the source label, and the comments on set options. The profile format requires
 * a source label, so it is replaced by the neutral word 'custom'. Piece ids and loadout ids are already made from content.
 */
function shareProfile(p: BuildProfile): BuildProfile {
  const { sourceUrl: _url, sourceNote: _note, ...rest } = p;
  return { ...rest, source: 'custom', notes: [], setOptions: p.setOptions.map((o) => ({ ...o, comment: '' })) };
}

export function buildShareData(account: Pick<AccountDocument, 'inventory' | 'loadouts' | 'customProfiles'>, now: string): ShareData {
  const seen = new Map<string, number>();
  const idOf = new Map<string, string>();
  const inventory: Fragment[] = account.inventory.map((f) => {
    const key = contentKey(f);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    const id = `share-${hash(key)}${n > 1 ? `-${n}` : ''}`;
    idOf.set(f.id, id);
    return {
      id,
      slot: f.slot,
      setId: f.setId,
      rarity: f.rarity,
      level: f.level,
      mainStat: { ...f.mainStat },
      substats: f.substats.map((s) => ({ ...s })),
      locked: false,
      favorite: false,
      equippedBy: null,
      reservedFor: null,
      tags: [],
      notes: '',
      source: { kind: 'manual', at: now },
      createdAt: now,
      updatedAt: now,
    };
  });
  const loadouts: Loadout[] = account.loadouts.map((l) => {
    const slots = Object.fromEntries(Object.entries(l.slots).flatMap(([slot, id]) => (id && idOf.has(id) ? [[slot, idOf.get(id)!]] : [])));
    return { id: `share-b-${hash(`${l.characterId}|${l.name}|${JSON.stringify(slots)}`)}`, characterId: l.characterId, name: l.name, slots, origin: l.origin, notes: '', createdAt: now, updatedAt: now };
  });
  return { inventory, loadouts, customProfiles: account.customProfiles.map(shareProfile) };
}

/** Every key name found anywhere in a value (used by the test that proves nothing identifying is left). */
export function allKeys(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) allKeys(x, out);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (out.add(k), allKeys(x, out));
  return out;
}
