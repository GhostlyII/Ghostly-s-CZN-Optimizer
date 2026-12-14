import usageJson from '@data/game/top-player-usage.json';

/**
 * Counts of teams and relics used by top-ranked players (the owner, 2026-12-10). No names or account ids.
 * Used in three places and never to override the math: the partners a support is usually teamed with (weight 2 per ranking team entry), the
 * tie-break inside a support's team-damage bucket, and the tie-break of a damage dealer's equal estimated gain. The data can be injected for tests.
 */
export interface TopUsage {
  meta?: { updated?: string; players?: number; teamEntries?: number; note?: string };
  /** A team seen in the ranking: its members (app character ids, sorted) and how many players run it. */
  teams: { members: string[]; count: number }[];
  /** Per character: how many ranked players use it, and how many of them wear each relic. */
  relics: Record<string, { players: number; relics: Record<string, number> }>;
}

/** The badge shows only when at least this many ranked players use the character (a smaller sample says nothing). */
export const MIN_USAGE_PLAYERS = 5;

export interface RelicUsage {
  used: number;
  players: number;
}

const bundled = usageJson as unknown as TopUsage;
let injected: TopUsage | null = null;

/** Tests only: replace the data (null = the bundled file). Callers clear the advisor and partner caches themselves. */
export function setTopUsage(data: TopUsage | null): void {
  injected = data;
}

export const topUsage = (): TopUsage => injected ?? bundled;

/** How many of the character's ranked players wear the relic, or null when the character has no ranking data. */
export function relicUsage(characterId: string, relicId: string, data: TopUsage = topUsage()): RelicUsage | null {
  const r = data.relics?.[characterId];
  if (!r || !r.players) return null;
  return { used: r.relics?.[relicId] ?? 0, players: r.players };
}

/** The usage worth showing: only with enough players. */
export const shownUsage = (u: RelicUsage | null | undefined): RelicUsage | null => (u && u.players >= MIN_USAGE_PLAYERS ? u : null);

export const isTopUsageInjected = () => injected !== null;
