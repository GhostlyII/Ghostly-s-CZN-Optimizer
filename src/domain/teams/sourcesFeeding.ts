import type { GameData } from '../gameData';

/**
 * Which community sites still feed a character (game round, decision 2026-12-05): builds come from the game's own files,
 * so a site is only named on the character page where it supplies a recommended partner or a recommended team.
 * Source ids are matched by site: "prydwen-character-pages" and "prydwen-teams" are both Prydwen, "sproot-sheet" and
 * "sproot-teams" are both Sproot. The game's own ids ("game-teams", "game-files") are never community sites.
 */
export function sourceSite(sourceId: string): string {
  return sourceId.startsWith('prydwen-') ? 'prydwen' : sourceId.startsWith('sproot-') ? 'sproot' : sourceId;
}

export interface SourceFeed {
  /** Site key from sourceSite(). */
  site: string;
  partners: boolean;
  teams: boolean;
}

/** The sites that supply at least one recommended partner or team for this character, with what each one feeds. */
export function sourcesFeeding(gd: Pick<GameData, 'partnerRecs' | 'teams'>, characterId: string): SourceFeed[] {
  const feeds = new Map<string, SourceFeed>();
  const get = (site: string) => {
    let f = feeds.get(site);
    if (!f) feeds.set(site, (f = { site, partners: false, teams: false }));
    return f;
  };
  for (const r of gd.partnerRecs[characterId] ?? []) get(sourceSite(r.source)).partners = true;
  for (const t of gd.teams) {
    if (t.source === 'game-teams') continue;
    if (t.members.includes(characterId) || t.pages.includes(characterId)) get(sourceSite(t.source)).teams = true;
  }
  return [...feeds.values()];
}

/** "partner picks", "teams" or "partner picks and teams". */
export function feedNote(f: SourceFeed): string {
  return f.partners && f.teams ? 'partner picks and teams' : f.teams ? 'teams' : 'partner picks';
}
