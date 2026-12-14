import type { GameData } from '../gameData';
import type { AttributeId, FinalStatId } from '../types';
import { fullyBuffed } from './fullyBuffed';
import { relicPctWorthOf, withPotential7 } from './kit';
import { elementStatFor, type BuildStats, type PreparedCharacter } from './stats';

/**
 * 5.0.137 "Where each bonus comes from" for one build and one stat (read-only; display only, no score changes):
 * the lines the Stats table's ledger already holds (Base, Partner, fragments, set effect, Potential, Affinity, Save Data relics, other),
 * ending in the In combat value, plus the combat-only bonuses that value does not include (sets and partner conditions at full
 * stacks, Potential 7 at these stats).
 */
export interface SourceLine {
  label: string;
  value: number;
  /** 'pct' lines are percent; 'flat' lines are points of the stat. */
  unit: 'flat' | 'pct';
}

export interface CombatSourceLine extends SourceLine {
  /** Where it comes from and when it applies. */
  note: string;
  /** False for bonuses that apply to one kind of damage only: listed, not added to the stat. */
  counted: boolean;
}

export interface StatSources {
  stat: FinalStatId;
  /** Non-zero lines that make up the In combat value (the base line is always there). */
  lines: SourceLine[];
  /** The In combat value: BuildStats.finals[stat], the number the Stats table shows in its In combat column. */
  total: number;
  /** Combat-only bonuses, not part of `total`. */
  combat: CombatSourceLine[];
  /** `total` with every counted combat-only bonus on (Crit Chance capped at 100%). */
  withCombat: number;
}

/** Percent stats (the ones the app shows with a % sign; same set as ui/format FINAL_IS_PCT). */
const isPct = (stat: FinalStatId): boolean => stat !== 'atk' && stat !== 'def' && stat !== 'hp' && stat !== 'egoRecovery';

export const SOURCE_STATS = (attribute: AttributeId): FinalStatId[] => ['atk', 'def', 'hp', 'critRate', 'critDmg', elementStatFor(attribute) as FinalStatId, 'extraDmg', 'dotDmg'];

export function statSources(gd: GameData, stats: BuildStats, p: PreparedCharacter, attribute: AttributeId, stat: FinalStatId): StatSources {
  const total = stats.finals[stat];
  const lines: SourceLine[] = stats.breakdown[stat]
    .filter((l) => l.kind !== 'total' && l.kind !== 'detail' && (l.kind === 'base' || Math.abs(l.value) > 1e-9))
    .map((l) => ({ label: l.label, value: l.value, unit: l.kind === 'pct' || l.kind === 'mult' || (l.kind === 'base' && isPct(stat)) ? 'pct' : 'flat' }));
  const combat: CombatSourceLine[] = [];
  let sum = 0;
  const buffed = fullyBuffed(stats.finals, stats.sets, p.combatBonuses ?? [], { set: (id) => gd.setById[id]?.name ?? id, stat: (id) => id }, attribute, p.relicLines, relicPctWorthOf(p));
  for (const e of buffed?.ledger ?? []) {
    if (e.stat !== stat) continue;
    combat.push({ label: `${e.from} (${e.kind === 'partner' ? 'partner' : e.kind === 'relic' ? 'relic, if all conditions are met' : 'set'})`, value: e.value, unit: 'pct', note: e.condition, counted: e.inColumn });
    if (e.inColumn) sum += e.value;
  }
  // Potential 7 (the stat bonuses the damage goals add on top of the character screen), at this build's stats.
  const p7 = withPotential7(p, stats.finals, p.potential7 ?? []).finals[stat] - total;
  if (Math.abs(p7) > 1e-9) {
    combat.push({ label: 'Potential 7', value: p7, unit: isPct(stat) ? 'pct' : 'flat', note: "Potential 7 at this build's stats.", counted: true });
    sum += p7;
  }
  const raw = total + sum;
  return { stat, lines, total, combat, withCombat: stat === 'critRate' ? Math.min(100, raw) : raw };
}
