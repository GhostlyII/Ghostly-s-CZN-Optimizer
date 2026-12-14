import type { GameData } from '../gameData';
import type { OptimizerConfig } from '../optimizer/prepare';
import { uptimeKey } from './sets';

/**
 * Recommended sets whose conditional effect adds nothing to this character's score (the owner, 2026-11-20, review
 * F5): the character's deck table gives every effect it does not list a 0% share. The pieces still count for set
 * requirements; only the effect's bonus is left out. Effects meant for another attribute's cards are zero on
 * purpose and are not listed. This only says what is not counted: it never changes a score or a default.
 */
export interface UncountedSet {
  setId: string;
  name: string;
  pieces: number;
  /** The effect conditions that are not counted. */
  conditions: string[];
}

export function uncountedSets(gd: Pick<GameData, 'setById' | 'characterById'>, cfg: Pick<OptimizerConfig, 'setRequirement' | 'objective'>, characterId: string): UncountedSet[] {
  if (cfg.setRequirement.mode !== 'options') return [];
  const attribute = gd.characterById[characterId]?.attribute;
  const seen = new Set<string>();
  const out: UncountedSet[] = [];
  for (const option of cfg.setRequirement.options) {
    for (const ref of option.sets) {
      if (seen.has(ref.setId)) continue;
      seen.add(ref.setId);
      const def = gd.setById[ref.setId];
      if (!def) continue;
      const conditions: string[] = [];
      let counted = false;
      let relevant = false;
      def.effects.forEach((e, i) => {
        if (e.kind === 'stat') return;
        if (e.attribute && e.attribute !== attribute) return;
        relevant = true;
        const uptime = cfg.objective.uptimes[uptimeKey(def.id, i)] ?? e.defaultUptime;
        if (uptime > 0) counted = true;
        else conditions.push(e.condition);
      });
      if (relevant && !counted) out.push({ setId: def.id, name: def.name, pieces: def.pieces, conditions });
    }
  }
  return out;
}
