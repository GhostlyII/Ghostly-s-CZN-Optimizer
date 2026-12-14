import teamsJson from '@data/game/teams.json';
import { isTopUsageInjected as isInjected, topUsage, type TopUsage } from './topUsage';

/**
 * Who a support is usually teamed with (the owner, 2026-12-10): the damage dealers that share a team with it. The game's own recommended teams count
 * three times as much as the community lists, the teams of top-ranked players (counts only) twice per team entry. A support's team pieces are valued
 * on these characters' damage (supportValue.ts).
 */
interface TeamsData {
  teams: { source: string; members: string[] }[];
  mainDps: Record<string, number>;
}
const data = teamsJson as unknown as TeamsData;

export interface UsualPartners {
  /** At most 3 damage dealers, the most common partners first. */
  ids: string[];
  /** At least one of them comes from the game's own teams (else only community lists). */
  fromGame: boolean;
  /** Every one of them comes from the game's own teams. */
  allFromGame: boolean;
  /** Which kinds of team the chosen partners come from (the secondary "counted from ..." line). */
  sources: ('game' | 'ranking' | 'community')[];
}

export const GAME_WEIGHT = 3;
export const RANKING_WEIGHT = 2;
/** One team composition adds at most this much, so ranking data can at most equal two of the game's recommended teams (3 each). */
export const RANKING_CAP = 6;
const memo = new Map<string, UsualPartners | null>();

/** `usage` is given by tests (a fixture); the bundled ranking data is used, and cached, without it. */
export function usualPartners(supportId: string, usage?: TopUsage): UsualPartners | null {
  const cached = !usage && !isInjected();
  if (cached && memo.has(supportId)) return memo.get(supportId)!;
  const ranking = usage ?? topUsage();
  const weight = new Map<string, number>();
  const kinds = new Map<string, Set<'game' | 'ranking' | 'community'>>();
  const add = (supportTeam: string[], w: number, kind: 'game' | 'ranking' | 'community') => {
    if (w <= 0 || !supportTeam.includes(supportId)) return;
    for (const m of supportTeam) {
      if (m === supportId || !(m in data.mainDps)) continue;
      weight.set(m, (weight.get(m) ?? 0) + w);
      if (!kinds.has(m)) kinds.set(m, new Set());
      kinds.get(m)!.add(kind);
    }
  };
  for (const t of data.teams) add(t.members, t.source === 'game-teams' ? GAME_WEIGHT : 1, t.source === 'game-teams' ? 'game' : 'community');
  // A ranking team composition counts 2 per player who runs it, at most 6 (a count of 0 gives 0).
  for (const t of ranking.teams ?? []) add(t.members, Math.min(RANKING_WEIGHT * t.count, RANKING_CAP), 'ranking');
  // A lower mainDps tier number is a stronger damage dealer: ties go to it, then to the id.
  const top = [...weight].sort((a, b) => b[1] - a[1] || data.mainDps[a[0]] - data.mainDps[b[0]] || a[0].localeCompare(b[0])).slice(0, 3).map(([id]) => id);
  const has = (k: 'game' | 'ranking' | 'community') => top.some((id) => kinds.get(id)?.has(k));
  const out: UsualPartners | null = top.length
    ? {
        ids: top,
        fromGame: has('game'),
        allFromGame: top.every((id) => kinds.get(id)?.has('game')),
        sources: (['game', 'ranking', 'community'] as const).filter(has),
      }
    : null;
  if (cached) memo.set(supportId, out);
  return out;
}
