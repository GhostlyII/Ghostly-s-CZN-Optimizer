import type { GameData } from './index';

/**
 * What the app's data is based on, in words (the owner, 2026-11-20): the game-data version (the game files the stats
 * come from) and the date of that game data, which the builds come from (the game's own recommendations, game round 2026-12-05).
 * Shown next to verdicts and recommendations so nobody trusts them blindly after a patch the bundle does not know yet.
 */
export interface DataDates {
  /** Game-data version, e.g. "2026.11.12". */
  version: string;
  /** The date of the game data the builds come from (meta.compiledOn); '' when unknown. */
  buildsFrom: string;
}

export function dataDates(gd: Pick<GameData, 'meta' | 'sourceById'>): DataDates {
  return { version: gd.meta.dataVersion, buildsFrom: gd.meta.compiledOn ?? '' };
}

/** The date the builds' game data is from (what the freshness badge and sentence show); '' when none is known. */
export function buildsDate(d: DataDates): string {
  return d.buildsFrom;
}

/** One plain sentence, for example "Game version 2026.12.01; builds from game data 2026-12-01." */
export function dataDatesText(gd: Pick<GameData, 'meta' | 'sourceById'>): string {
  const d = dataDates(gd);
  const from = buildsDate(d);
  return `Game version ${d.version}${from ? `; builds from game data ${from}` : ''}.`;
}
