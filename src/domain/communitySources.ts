import communitySourcesJson from '@data/game/community-sources.json';

/**
 * Community sources the app links to but never fetches (game round, 2026-12-05): the game's own data decides builds and weights; these sites are
 * credited and opened in the system browser only when the player clicks (Settings > Show Community Sources, off by default).
 */
export interface CommunitySource {
  id: string;
  name: string;
  url: string;
  offers: string[];
  credit: string;
}

export const communitySources: CommunitySource[] = (communitySourcesJson as { sources: CommunitySource[] }).sources;
