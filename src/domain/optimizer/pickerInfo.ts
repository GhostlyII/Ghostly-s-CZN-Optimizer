import type { GameData } from '../gameData';
import type { AccountDocument } from '../../persistence/schema';
import type { BuildRank } from '../calc/buildRank';
import { characterSetup } from '../calc/accountRanks';
import { accountPriority } from '../calc/priority';
import { rosterParticipants } from './roster';
import type { Fragment, SlotId } from '../types';

/**
 * Helpers for the Optimizer's character picker (page suggestions OP1-OP12, 2026-11-23). Display only: nothing here changes how
 * the optimizer searches or scores.
 */

export const RECENT_KEY = 'czno.optimizerRecent';
export const RECENT_MAX = 8;
export const TEAM_KEY = 'czno.optimizerTeam';
export const TEAM_MAX = 4;

function readList(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* not remembered */
  }
}

/** Characters opened in the Optimizer lately, newest first (kept on this PC only). */
export function readRecents(): string[] {
  return readList(RECENT_KEY).slice(0, RECENT_MAX);
}

export function pushRecent(id: string): string[] {
  const next = [id, ...readList(RECENT_KEY).filter((x) => x !== id)].slice(0, RECENT_MAX);
  writeList(RECENT_KEY, next);
  return next;
}

/** The team being optimized, in the order to optimize them (OP9). */
export function readTeam(): string[] {
  return readList(TEAM_KEY).slice(0, TEAM_MAX);
}

export function writeTeam(ids: string[]): void {
  writeList(TEAM_KEY, ids.slice(0, TEAM_MAX));
}

/** Orders a team by the roster priority (Characters, List): the highest priority first, as the roster search does. */
export function orderTeam(gd: GameData, account: AccountDocument, ranks: Map<string, BuildRank>, team: string[]): string[] {
  const order = accountPriority(gd, account, ranks);
  const at = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...team].sort((a, b) => at(a) - at(b) || a.localeCompare(b));
}

export interface PoolSummary {
  total: number;
  maxLevel: number;
  locked: number;
  reserved: number;
  equipped: number;
  free: number;
}

/** OP10: what the optimizer has to work with. */
export function poolSummary(gd: Pick<GameData, 'rarityById'>, inventory: Fragment[]): PoolSummary {
  let maxLevel = 0;
  let locked = 0;
  let reserved = 0;
  let equipped = 0;
  for (const f of inventory) {
    if (f.level >= (gd.rarityById[f.rarity]?.maxLevel ?? 5)) maxLevel++;
    if (f.locked) locked++;
    if (f.reservedFor) reserved++;
    if (f.equippedBy) equipped++;
  }
  return { total: inventory.length, maxLevel, locked, reserved, equipped, free: inventory.length - equipped };
}

/** OP8: whether a stored result is what the character wears: all of its pieces, some, or none. */
export function runEquipStatus(itemIds: Partial<Record<SlotId, string>>, inventory: Fragment[], characterId: string): { worn: number; total: number; state: 'equipped' | 'partly' | 'not' } {
  const ids = Object.values(itemIds).filter((x): x is string => !!x);
  const byId = new Map(inventory.map((f) => [f.id, f]));
  const worn = ids.filter((id) => byId.get(id)?.equippedBy === characterId).length;
  return { worn, total: ids.length, state: ids.length > 0 && worn === ids.length ? 'equipped' : worn > 0 ? 'partly' : 'not' };
}

/**
 * OP5: how long Optimize roster may take. Every searched character gets its own time limit (Optimizer settings), so the sum is
 * the upper bound; most searches end sooner when they finish before the limit. An estimate, worded as one.
 */
export function rosterEstimate(gd: GameData, account: AccountDocument): { characters: number; maxSeconds: number } {
  const order = accountPriority(gd, account, new Map());
  const { members } = rosterParticipants(gd, account, order);
  let maxSeconds = 0;
  for (const id of members) maxSeconds += characterSetup(gd, account, id).cfg.timeLimitSec;
  return { characters: members.length, maxSeconds };
}

export function estimateText(e: { characters: number; maxSeconds: number }): string {
  if (e.characters === 0) return 'no owned character to optimize';
  const min = Math.ceil(e.maxSeconds / 60);
  return `${e.characters} character${e.characters === 1 ? '' : 's'}, up to about ${min} min if every search uses its full time limit (usually less; estimate)`;
}
