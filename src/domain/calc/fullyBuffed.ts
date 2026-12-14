import type { AttributeId } from '../types';
import type { SetSummary } from './sets';
import type { RelicCombatLine } from '../relics/relicCombat';
import type { FinalStats, PartnerCombatBonus } from './stats';

/**
 * "Fully buffed" stats (the owner, 2026-10-31): the In combat values with every combat-only stat bonus of the
 * worn sets and the equipped partner switched on at full stacks, as in ideal conditions. Display only;
 * scores keep counting these bonuses at their uptimes. The game data has conditional bonuses on Crit
 * Chance and Crit DMG only; "+X% damage" effects are not screen stats, so they are listed instead.
 *
 * Effect scope (review 5.0.98 F2): a bonus limited to another attribute's cards (Snowflake's Justice part on
 * a Void character) is left out, and a bonus for one kind of damage only (Sanguine Thorn's DoT Crit DMG) is
 * not added to the general stat; it is listed under `scoped` with its own total instead.
 */
/**
 * One line of the combat ledger (display only): a combat-only Crit bonus, where it comes from, when it applies, and whether it is
 * part of the Fully buffed column (scoped bonuses for one kind of damage are listed but are not in the column).
 */
export interface LedgerEntry {
  stat: 'critRate' | 'critDmg';
  value: number;
  from: string;
  kind: 'set' | 'partner' | 'relic';
  condition: string;
  text: string;
  inColumn: boolean;
  scope?: ScopedDamage;
}

export interface FullyBuffed {
  finals: FinalStats;
  /** Crit Chance before the 100% cap, when the bonuses would push it past the cap. */
  critRateUncapped: number | null;
  /** Every bonus counted in the column, plus the "+X% damage" lines, for the explanation. */
  sources: { from: string; text: string }[];
  /** Crit bonuses for one kind of damage only: not in the column, shown with their own total. */
  scoped: { from: string; text: string; appliesTo: ScopedDamage; stat: 'critRate' | 'critDmg'; value: number }[];
  /** The same bonuses with their conditions, in the order they were added (sets first, then the partner). */
  ledger: LedgerEntry[];
}

export type ScopedDamage = 'dot' | 'extraAttack';
export const SCOPED_DAMAGE_LABEL: Record<ScopedDamage, string> = { dot: 'DoT damage only', extraAttack: 'Extra Attacks only' };

/** Words for the relic percent lines that are not crit (kept here so this file does not import the relic resolver). */
const PCT_LABEL = { atkPct: 'Attack', defPct: 'Defense', hpPct: 'Max HP' } as const;

const ATTRIBUTE_LABEL: Record<AttributeId, string> = { passion: 'Passion', order: 'Order', justice: 'Justice', void: 'Void', instinct: 'Instinct' };

export function fullyBuffed(
  finals: FinalStats,
  sets: SetSummary,
  partnerBonuses: readonly PartnerCombatBonus[],
  names: { set(id: string): string; stat(id: string): string },
  attribute: AttributeId,
  /** 5.0.141: the chosen relics' in-combat lines; each goes to full (every condition met, stacks at the maximum) on top of what In combat already counts. */
  relicLines: readonly RelicCombatLine[] = [],
  /** Points of Attack / Defense / Max HP one percent of that relic line is worth in this build (see scaledPctWorth in kit.ts). */
  pctWorth?: (stat: 'atkPct' | 'defPct' | 'hpPct') => number,
): FullyBuffed | null {
  const out = { ...finals };
  const sources: FullyBuffed['sources'] = [];
  const scoped: FullyBuffed['scoped'] = [];
  const ledger: LedgerEntry[] = [];
  for (const a of sets.active) {
    for (const e of a.effects) {
      if (e.kind === 'stat') continue;
      // Limited to another attribute's cards: no benefit for this character.
      if (e.attribute && e.attribute !== attribute) continue;
      const v = e.value * a.multiplicity;
      const cards = e.attribute ? ` (${ATTRIBUTE_LABEL[e.attribute]} cards)` : '';
      if (e.kind === 'conditionalStat' && (e.stat === 'critRate' || e.stat === 'critDmg')) {
        const text = `+${v}% ${names.stat(e.stat)}${cards}`;
        if (e.appliesTo) {
          scoped.push({ from: names.set(a.setId), text: `${text}, ${SCOPED_DAMAGE_LABEL[e.appliesTo]}`, appliesTo: e.appliesTo, stat: e.stat, value: v });
          ledger.push({ stat: e.stat, value: v, from: names.set(a.setId), kind: 'set', condition: e.condition, text, inColumn: false, scope: e.appliesTo });
        } else {
          out[e.stat] += v;
          sources.push({ from: names.set(a.setId), text });
          ledger.push({ stat: e.stat, value: v, from: names.set(a.setId), kind: 'set', condition: e.condition, text, inColumn: true });
        }
      } else if (e.kind === 'damageAmount') {
        sources.push({ from: names.set(a.setId), text: `+${v}% damage${cards}${e.appliesTo ? `, ${SCOPED_DAMAGE_LABEL[e.appliesTo]}` : ''}` });
      }
    }
  }
  for (const b of partnerBonuses) {
    out[b.stat] += b.value;
    const text = `+${Math.round(b.value * 10) / 10}% ${names.stat(b.stat)}`;
    sources.push({ from: b.partnerName, text });
    ledger.push({ stat: b.stat, value: b.value, from: b.partnerName, kind: 'partner', condition: b.condition ?? '', text, inColumn: true });
  }
  for (const l of relicLines) {
    if (l.never || l.fullAmount <= 0) continue;
    const label = l.stat === 'damageAmount' ? 'damage' : l.stat === 'critRate' || l.stat === 'critDmg' ? names.stat(l.stat) : PCT_LABEL[l.stat];
    const text = `${l.maxStacks ? `+${l.value}% x ${l.maxStacks}` : `+${l.value}%`} ${label}${l.cardsText ? ` (${l.cardsText})` : ''}`;
    if (l.stat === 'damageAmount') {
      // Not a screen stat: listed like a set's "+X% damage" line, at its full amount, and never as an empty "+0%" row.
      const full = Math.round(l.fullAmount * 10) / 10;
      if (full > 0) sources.push({ from: l.relicName, text: `+${full}% damage${l.cardsText ? ` (${l.cardsText})` : ''}` });
      continue;
    }
    // The In combat column already holds the part that counts now; only the rest is added here.
    const rest = l.fullAmount - l.amount;
    if (rest <= 1e-9) continue;
    if (l.stat === 'critRate' || l.stat === 'critDmg') {
      out[l.stat] += rest;
      ledger.push({ stat: l.stat, value: rest, from: l.relicName, kind: 'relic', condition: l.maxStacks ? `${l.maxStacks} stacks` : l.when ?? 'conditions met', text, inColumn: true });
    } else {
      // Attack / Defense / Max HP %: worth the stat's inner bracket times the outer multiplier, as In combat counts it.
      const key = l.stat === 'atkPct' ? 'atk' : l.stat === 'defPct' ? 'def' : 'hp';
      out[key] += rest * (pctWorth?.(l.stat) ?? 0);
    }
    sources.push({ from: l.relicName, text });
  }
  if (!sources.length && !scoped.length) return null;
  const critRateUncapped = out.critRate > 100 ? out.critRate : null;
  out.critRate = Math.min(100, out.critRate);
  return { finals: out, critRateUncapped, sources, scoped, ledger };
}

/** A stat's Fully buffed value for one kind of damage (the column value plus that damage's own bonuses), capped like the column. */
export function scopedTotal(fb: FullyBuffed, stat: 'critRate' | 'critDmg', appliesTo: ScopedDamage): number {
  const v = fb.finals[stat] + fb.scoped.filter((s) => s.stat === stat && s.appliesTo === appliesTo).reduce((t, s) => t + s.value, 0);
  return stat === 'critRate' ? Math.min(100, v) : v;
}
