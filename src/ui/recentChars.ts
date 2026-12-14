import { readPref, writePref } from './pagePrefs';

const KEY = 'czno.recentCharacters';
export const RECENT_MAX = 5;

/** Q14: the characters opened most recently on this PC (newest first), for the quick search. */
export function readRecentCharacters(): string[] {
  const v = readPref<unknown>(KEY, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
}
export function noteRecentCharacter(id: string): string[] {
  const next = [id, ...readRecentCharacters().filter((x) => x !== id)].slice(0, RECENT_MAX);
  writePref(KEY, next);
  return next;
}
