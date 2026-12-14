import type { GameData } from '../gameData';
import type { BuildRank } from './buildRank';

/**
 * The player's character priority (Characters → List): their saved order, then any character not in it,
 * best build rank first (no build last), then by name. First = most important.
 *
 * Characters the player does not own go to the bottom (by name) until the player moves one; then its
 * new place is kept (the owner, 2026-10-23). `owned` tells who is owned; `placed` lists the unowned
 * characters the player moved (settings.placedCharacters). Without `owned`, everyone counts as owned.
 */
export function priorityOrder(gd: GameData, saved: string[], ranks: Map<string, BuildRank>, owned?: (id: string) => boolean, placed: string[] = []): string[] {
  const known = new Set(gd.characters.map((c) => c.id));
  const isOwned = owned ?? (() => true);
  const pinned = new Set(placed);
  const atBottom = (id: string) => !isOwned(id) && !pinned.has(id);
  const kept = saved.filter((id, i) => known.has(id) && saved.indexOf(id) === i && !atBottom(id));
  const inKept = new Set(kept);
  const byRank = (a: { id: string; name: string }, b: { id: string; name: string }) =>
    (ranks.get(b.id)?.percent ?? -1) - (ranks.get(a.id)?.percent ?? -1) || a.name.localeCompare(b.name);
  const rest = gd.characters.filter((c) => !inKept.has(c.id) && !atBottom(c.id)).sort(byRank).map((c) => c.id);
  const bottom = gd.characters.filter((c) => atBottom(c.id)).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.id);
  return [...kept, ...rest, ...bottom];
}

/** The priority for an account: its saved order, owned characters and the unowned ones the player placed. */
export function accountPriority(gd: GameData, account: { settings: { characterOrder: string[]; placedCharacters?: string[] }; characters: Record<string, { owned?: boolean } | undefined> }, ranks: Map<string, BuildRank>): string[] {
  return priorityOrder(gd, account.settings.characterOrder, ranks, (id) => !!account.characters[id]?.owned, account.settings.placedCharacters ?? []);
}

/** `order` with `id` moved to just before `before` (or to the end when `before` is null). */
/** Moves `id` right after `after` (to the end when `after` is null or missing). */
export function moveAfter(order: string[], id: string, after: string | null): string[] {
  if (id === after) return order;
  const out = order.filter((x) => x !== id);
  const at = after === null ? -1 : out.indexOf(after);
  out.splice(at < 0 ? out.length : at + 1, 0, id);
  return out;
}

export function moveBefore(order: string[], id: string, before: string | null): string[] {
  if (id === before) return order;
  const out = order.filter((x) => x !== id);
  const at = before === null ? out.length : out.indexOf(before);
  out.splice(at < 0 ? out.length : at, 0, id);
  return out;
}
