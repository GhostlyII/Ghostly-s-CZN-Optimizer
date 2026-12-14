/** Q17: favourite characters come first in every character list; the order inside each group is unchanged (stable). */
export function favoritesFirst<T extends { id: string }>(list: readonly T[], states: Record<string, { favorite?: boolean } | undefined>): T[] {
  return [...list].sort((a, b) => Number(!!states[b.id]?.favorite) - Number(!!states[a.id]?.favorite));
}
