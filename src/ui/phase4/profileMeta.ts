import type { AccountData } from '../../domain/types';
import type { GameData } from '../../domain/gameData';
import type { ProfileInfo, ProfilePicture } from '../../shared/czno-api';
import { importSource } from './importMeta';

/** C4: the face image path (public/game/...) for a profile's picture, or null for the colour and initial. */
export function profileFacePath(gd: GameData, picture: ProfilePicture | null | undefined): string | null {
  if (!picture || picture.kind !== 'character') return null;
  const path = gd.assets.characters[picture.id]?.portrait;
  return path && path.startsWith('faces/') ? path : null;
}

/** C4: characters that have a chibi face to choose from, in the game's order. */
export function pictureChoices(gd: GameData): { id: string; name: string; path: string }[] {
  return gd.characters.flatMap((c) => {
    const path = profileFacePath(gd, { kind: 'character', id: c.id });
    return path ? [{ id: c.id, name: c.name, path }] : [];
  });
}

export function profileInitial(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

const ORDER_KEY = 'czno.profileOrder';
const LAST_KEY = 'czno.lastProfile';

function read(key: string): string | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, value); } catch { /* kept for this session only */ }
}

export function savedOrder(): string[] {
  try { const v = JSON.parse(read(ORDER_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
export function saveOrder(ids: string[]): void { write(ORDER_KEY, JSON.stringify(ids)); }

/** PR12: the profiles in the order the player arranged them; ones not in the saved order keep their place at the end. */
export function orderProfiles<T extends { id: string }>(profiles: T[], order: string[]): T[] {
  const rank = (p: T) => { const i = order.indexOf(p.id); return i < 0 ? order.length + profiles.indexOf(p) : i; };
  return [...profiles].sort((a, b) => rank(a) - rank(b));
}

export function moveProfile(ids: string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** PR5: the profile that was open before the current one, so Ctrl+K can offer "switch back". */
export function rememberLastProfile(id: string): void { write(LAST_KEY, id); }
export function lastProfile(): string | null { return read(LAST_KEY); }

/** PR4: whole days since the profile was last saved, or null when it never was. */
export function staleDays(p: Pick<ProfileInfo, 'savedAt'>, now = Date.now()): number | null {
  if (!p.savedAt) return null;
  const t = new Date(p.savedAt).getTime();
  return Number.isNaN(t) ? null : Math.floor((now - t) / 86_400_000);
}
export const STALE_AFTER_DAYS = 14;

export interface ProfileSummary {
  fragments: number;
  owned: number;
  total: number;
  partners: number;
  lastSyncAt: string | null;
  region: string | null;
}

/** PR1, PR2, PR9: what the open profile holds. Other profiles' data is not loaded, so only the open one has a summary. */
export function summarizeAccount(account: Pick<AccountData, 'inventory' | 'characters' | 'partners' | 'importHistory' | 'settings'>, totalCharacters: number): ProfileSummary {
  const sync = account.importHistory.find((h) => importSource(h) === 'sync');
  return {
    fragments: account.inventory.length,
    owned: Object.values(account.characters).filter((c) => c?.owned).length,
    total: totalCharacters,
    partners: account.partners.length,
    lastSyncAt: sync?.at ?? null,
    region: account.settings.accountSyncIdentity?.region ?? null,
  };
}

/** PR7: what belongs to one profile and what every profile shares. */
export const PER_PROFILE = ['Fragments (inventory)', 'Characters and their settings', 'Partners', 'Saved builds and priorities', 'Optimizer settings', 'Backups', 'Sync from game link'];
export const SHARED = ['Appearance and theme', 'Calculation options', 'Helper consents', 'Suggested relics: Chaos world', 'Game-data changes'];
