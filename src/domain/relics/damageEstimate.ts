import { damageScaleTerm } from '../calc/damageScale';
import { bestCardFor, bestDamagePart, cardName, damageParts, isX, type CardEffect, type KitAbilities, type KitCard } from './kit';
import { checkCondition, innately, type ConditionCheck, type KitContext } from './relicConditions';
import { shownText } from '../gameText';
import { statusInfo } from './relicKeywords';
import type { RelicEffect, RelicItem } from './relics';
import { relicStatsByStar } from './relics';

/**
 * Kit-aware Relics compare estimate (5.0.127, the owner: "every character's kit/playstyle must be factored in"; design and his answers in the vault
 * notes "CZN - Kit-Aware Relic Estimate Research 2026-11-27" and "CZN - Prep Research for 5.0.127 2026-11-27").
 *
 * - Damage uses the picked card's own game numbers: card % x hits, scaled on Attack, or for Defense-Based Damage on 2.1 x DEF + 0.3 x ATK
 *   (the optimizer's damageScaleTerm, so the two never disagree), x 0.36 x element x (1 + Damage Amount). X-cost cards use X = AP + the
 *   piece's "X is applied as X+N"; "+N% base Damage Amount for each X" is added to Damage Amount (assumed until tested in game, T5).
 * - Extra Attack / DoT / Shield / Heal rows use the kit's own best card for that part, only when the kit has one.
 * - A piece's effects come from the game's effect rows (RelicItem.effects). Conditions count as met (the owner), except a trigger the character's own
 *   cards can never cause (relicConditions.ts): that effect is left out and the reason is returned. Effects limited to certain cards count
 *   only when the picked card qualifies (the owner: team lines count when they qualify). "Per enemy" effects use the enemies picker.
 * - Enemy at 0 defense. Formulas from formulas.json; everything is an estimate and labelled as one. Display only.
 */
export interface EstimateInput {
  /** The build's final stats without any relic. */
  atk: number;
  def: number;
  baseDef: number;
  critRate: number;
  critDmg: number;
  /** The character's element damage bonus in percent. */
  elemental: number;
  extraDmg: number;
  dotDmg: number;
  /**
   * 2026-12-12 (the owner): Damage Amount already in the build's pool before any piece, in percent: the worn sets' Damage Amount at their uptimes (all damage /
   * Extra Attacks only / DoT only) and, for the generic build, a typical value (GENERIC_DMG_POOL). ONE Damage Amount sum: (1 + (piece Damage Amount + this) / 100).
   * Element DMG, Extra DMG and DoT DMG stay their own multipliers, exactly as the Optimizer (objectives.ts) combines them.
   */
  pool?: number;
  poolExtra?: number;
  poolDot?: number;
  atkCoefficient: number;
  defBased: { atkCoefficient: number; defCoefficient: number };
  weaknessMultiplier: number;
  critModel: 'displayedIsTotalMultiplier' | 'bonusOnTop';
  shieldCoefficient: number;
  additionalDefEfficiency: number;
  /** The character's ego colour (RED, BLUE...) for effects limited to an attribute's cards. */
  egoType: string;
  /** Max HP, for "Recover N% of Max HP" amounts (5.0.129; optional, no number without it). */
  hp?: number;
  /** 5.0.132: the enemy's damage multiplier (the game's dmg_decrease_rate for one enemy level); 1 = no defense. Fixed Damage ignores it. */
  enemyRate?: number;
}

export interface KitInput {
  name: string;
  kit: KitCard[];
  /** The card the damage rows use (already with the chosen epiphany). */
  card: KitCard | null;
  abilities: KitAbilities;
  /** AP spent on an X-cost card. */
  ap: number;
  enemies: number;
  /**
   * 5.0.141: how many stacks count for an effect with a stack maximum (value x stacks): the count and the maximum, from relicLineState (the
   * same setting the Optimizer uses). Absent = such an effect counts once, as before.
   */
  stacks?: (e: RelicEffect) => { count: number; max: number } | null;
}

export type RowKey = 'normal' | 'crit' | 'weakness' | 'weaknessCrit' | 'extra' | 'extraCrit' | 'dot' | 'shield' | 'heal';

/**
 * A status the piece applies (5.0.129): its name, stacks and how often, what it does in numbers for this build (damage per trigger, or the
 * column's hit with it), and the game's own description. "no" when the trigger can never happen for this character, with why.
 */
export interface StatusCell {
  name: string;
  stacks: number;
  frequency?: string;
  status: 'counts' | 'no';
  /** The number shown (damage per trigger, or the hit with the status); null when the status changes no damage. */
  value: number | null;
  /** A title other than "<name> x<stacks>" (a boost: "Counterattack +40%"). */
  title?: string;
  /** The stack count changes in the fight ("the highest Cost in hand"): no flat number. */
  varies?: string;
  /** One short line: what the number is ("Fixed Damage each time it triggers", "Hit with Vulnerable"). */
  detail: string;
  /** The game's description of the status. */
  text: string;
  /** The game's current wording when it differs (the owner, 2026-12-01); shown on screen. */
  gameText?: string;
}

export interface ProcCell {
  /** Which effect of the piece (index into its effects). */
  label: string;
  /** "triggers" with an amount or a plain description, or "no" with the reason. */
  status: 'triggers' | 'no';
  value: number | null;
  detail: string;
}

export interface ColumnEstimate {
  rows: Partial<Record<RowKey, number>>;
  /** Rows the piece's own effect (not its 5-star stat) changes: the * mark. */
  marks: Partial<Record<RowKey, boolean>>;
  /** The X an X-cost card plays as. */
  x: number | null;
  procs: ProcCell[];
  /** Statuses the piece applies (5.0.129). */
  statuses: StatusCell[];
  /** Effects left out, with why ("does not trigger for Adelheid: ...", "only for Upgrade cards"). */
  notCounted: string[];
  /** A number the panel uses differs from the piece's text (marked ~). */
  approx: boolean;
  /** The Hit row worked out with this column's numbers, one line per damage part (5.0.132, "Show the math"). */
  math: string[];
  damageAmountAdjustments: string[];
  /** Whether the piece's own effects count for this character and card (the Applies row, 5.0.128). */
  applies: Applies;
  /** Round 3b: the effects the estimate really applied for this card / part and condition (a Crit Chance effect whose card limit the card meets included); "Show the math" lists inputs from these. */
  applied: RelicEffect[];
}

/**
 * The Applies row (5.0.128, the owner's design): every column says whether its piece's own effects count, so a column never sits silent.
 * always = counted with no situation; when = counted, only in the situation the piece's text names ("At the start of an Elite Battle");
 * never = it has effects but none can count for this character / card; none = nothing the rows can show (stat only, Critical Chance...).
 */
export interface Applies {
  status: 'always' | 'when' | 'never' | 'none';
  text: string;
  /** Every reason, for the tooltip. */
  detail: string;
}

/** The situation a piece's text puts before an effect's number ("At the start of an Elite Battle"); null when it always applies. */
export function whenOf(item: RelicItem, eff: RelicEffect): string | null {
  const v = String(Math.abs(eff.value)).replace('.', '\\.');
  // A status is found by its name ("1 Punishment"), other effects by their number ("+25%").
  const name = eff.kind === 'status' && eff.status ? statusInfo(eff.status)?.name.toLowerCase() : undefined;
  const line =
    (name ? item.lines.find((l) => l.text.toLowerCase().includes(name)) : item.lines.find((l) => new RegExp(`(^|[^\\d.])${v}\\s*%`).test(l.text))) ??
    (item.lines.length === 1 ? item.lines[0] : undefined);
  if (!line) return null;
  const t = line.text.trim();
  const m = t.match(/^(when|whenever|on|at the start of|at the end of|if|in|after|each time|upon|while|during)\b[^,|]*/i) ?? t.match(/\b(against targets?[^,.|]*|if the enemy is alone|to a target [^,.|]*)/i);
  if (!m) return null;
  const p = m[0].trim();
  if (/^at the start of (the )?(battle|turn)$/i.test(p)) return null;
  return p.charAt(0).toUpperCase() + p.slice(1);
}

const STAT_KINDS = new Set(['damageAmount', 'shieldGain', 'healAmount', 'critDmg', 'critRate', 'atkPct', 'defPct', 'xAdd', 'hpPct']);

/** Does the picked card qualify for an effect limited to some cards (card type, talent, attribute)? */
export function qualifies(e: RelicEffect, card: KitCard | null, egoType: string, part?: CardEffect): { ok: boolean; why?: string } {
  const f = e.cards;
  if (!f) return { ok: true };
  if (!card) return { ok: false, why: 'only for certain cards' };
  // 5.0.128: limits from the text. "to Extra Attacks" reaches the Extra Attack part (the given part, else any part of the card).
  if (f.extraOnly && !(part ? part.extra : damageParts(card).some((p) => p.extra))) return { ok: false, why: 'only for Extra Attacks' };
  // 5.0.131: "Basic Attack Cards" are the starting cards (the game's SORT_START).
  if (f.basicOnly && !card.basic) return { ok: false, why: 'only for Basic Attack Cards' };
  if (f.minCost !== undefined || f.maxCost !== undefined) {
    const want = f.minCost === f.maxCost ? `${f.minCost}-Cost` : f.maxCost !== undefined ? `Cost ${f.maxCost} or less` : `${f.minCost}-Cost or higher`;
    if (isX(card)) return { ok: false, why: `only for ${want} cards (X-cost card)` };
    if ((f.minCost !== undefined && card.cost < f.minCost) || (f.maxCost !== undefined && card.cost > f.maxCost)) return { ok: false, why: `only for ${want} cards` };
  }
  if (f.types.length && !f.types.includes(card.category)) return { ok: false, why: `only for ${f.types.map(typeName).join(' / ')} cards` };
  const missing = f.talents.filter((t) => !card.talents.some((ct) => ct === t || ct.startsWith(t + '_')));
  if (missing.length) return { ok: false, why: `only for ${missing.map(talentName).join(' / ')} cards` };
  if (f.egoTypes.length && !f.egoTypes.includes(egoType)) return { ok: false, why: `only for ${f.egoTypes.map(colourName).join(' / ')} cards` };
  if (f.allTarget && card.target !== 'TARGET_ALL_MONSTER') return { ok: false, why: 'only for All-Target attacks' };
  return { ok: true };
}
/**
 * 5.0.141: the share of some cards an effect's card limit reaches (1 without a limit; 0 with no card). The card-only part of the estimate's
 * limit check, shared with relicCombat.ts so the Optimizer and the Relics compare read the same limit.
 */
export function qualifyShare(e: RelicEffect, cards: KitCard[], egoType: string): { share: number; ok: KitCard[]; why?: string } {
  if (!e.cards) return { share: 1, ok: cards };
  const results = cards.map((c) => ({ c, q: qualifies(e, c, egoType) }));
  const ok = results.filter((r) => r.q.ok).map((r) => r.c);
  const why = results.find((r) => !r.q.ok)?.q.why ?? (cards.length ? undefined : 'no damage card');
  return { share: cards.length ? ok.length / cards.length : 0, ok, why: ok.length ? undefined : why };
}

const typeName = (t: string) => ({ CARD_ATK: 'Attack', CARD_SKILL: 'Skill', CARD_POWER: 'Upgrade' })[t] ?? t;
const talentName = (t: string) => (t === 'TALENT_ORIGIN' ? 'Unique' : t.replace(/^TALENT_/, '').toLowerCase().split('_').map((w) => w.replace(/^\w/, (m) => m.toUpperCase())).join(' '));
const colourName = (c: string) => ({ RED: 'Passion', GREEN: 'Order', BLUE: 'Justice', ORANGE: 'Instinct', PURPLE: 'Void' })[c] ?? c;

const PROC_LABEL: Record<string, string> = { procDamage: 'Fixed Damage', procShield: 'Shield', procHeal: 'Heal', procRecover: 'Recover', leech: 'DMG-Based Recovery', hitAdd: 'Extra hit' };

export function estimateColumn(item: RelicItem | null, e: EstimateInput, k: KitInput): ColumnEstimate {
  const stat5 = item ? relicStatsByStar(item.slot, item.rarity)[4] : undefined;
  let atk = e.atk + (stat5?.stat === 'attack' ? stat5.value : 0);
  let def = e.def + (stat5?.stat === 'defense' ? stat5.value : 0);
  const critDmg = e.critDmg;
  let shieldGain = 0;
  let healAmount = 0;
  let xAdd = 0;
  let approx = false;
  const marks: ColumnEstimate['marks'] = {};
  const notCounted: string[] = [];
  const procs: ProcCell[] = [];
  const ctx: KitContext = { name: k.name, abilities: k.abilities, kit: k.kit };
  const effects = item?.effects ?? [];
  const pendingProcs: { eff: RelicEffect; check: ConditionCheck }[] = [];
  const stackOf = new Map<RelicEffect, { count: number; max: number }>();
  // The card each row uses: the damage rows the picked card, Extra Attack / DoT the kit's card for them, Shield / Heal its shield / heal card.
  const sh = rowCardFor(k, 'shield');
  const he = rowCardFor(k, 'heal');
  // 5.0.130: any card can be picked; the damage rows use it only when it deals damage (a Shield card picked shows Shield, not a fake hit).
  const dmgCard = k.card && damageParts(k.card).length ? k.card : null;
  const extraPart = k.abilities.extra ? bestDamagePart(k.kit, 'extra') : null;
  const dotPart = k.abilities.dot ? bestDamagePart(k.kit, 'dot') : null;
  // Damage bonuses are kept per effect, so each row adds only those that reach its own card (review 5.0.127).
  const damageBonuses: { eff: RelicEffect; v: number }[] = [];
  const critBonuses: { eff: RelicEffect; v: number }[] = [];
  const noCrit = !!item?.lines.some((l) => /cannot deal critical hits/i.test(l.text));
  if (noCrit) notCounted.push('Cannot deal Critical Hits: the critical rows equal the normal hit');

  // The Applies row: effects that count in a row shown, effects that can never count (with why), effects the rows cannot show.
  const counted: RelicEffect[] = [];
  const blocked: { what: string; why: string }[] = [];
  const unshown: string[] = [];
  const statuses: StatusCell[] = [];
  const critChanceApplied: RelicEffect[] = [];
  const pendingStatuses: { eff: RelicEffect; check: ConditionCheck }[] = [];
  // 5.0.131: extra hits always added to the hit (Mountain of Corpses), a status's damage raised by the piece (Victor's Laurel).
  const hitBonuses: RelicEffect[] = [];
  const pendingBoosts: RelicEffect[] = [];
  let hpMult = 1;
  for (const eff of effects) {
    const check = checkCondition(eff.condition, ctx);
    // 5.0.129: a status the piece applies gets its own row with its own numbers (never added into the hit rows: stacks, timing and the
    // team decide how often it works).
    if (eff.kind === 'status') {
      const info = eff.status ? statusInfo(eff.status) : undefined;
      const name = info?.name ?? 'Status';
      if (!check.met) {
        statuses.push({ name, stacks: eff.value, frequency: eff.frequency, status: 'no', value: null, detail: `${check.reason}.`, text: info?.text ?? '', gameText: info?.gameText });
        blocked.push({ what: name, why: check.reason ?? 'does not trigger' });
      } else {
        // Counted for the Applies row only when it changes a number (review 5.0.129); see the status loop below.
        pendingStatuses.push({ eff, check });
      }
      continue;
    }
    if (eff.kind === 'hitAdd' || eff.kind === 'statusBoost') {
      const what = eff.kind === 'hitAdd' ? 'Extra hit' : `${statusInfo(eff.status ?? '')?.name ?? 'Status'} +${eff.value}%`;
      if (!check.met) { blocked.push({ what, why: check.reason ?? 'does not trigger' }); continue; }
      if (eff.kind === 'statusBoost') pendingBoosts.push(eff);
      // A chance or a one-time extra hit (Mountain of Corpses: the first Attack Card) is its own line, never in every Hit (review 5.0.131).
      else if (eff.chance || eff.once) pendingProcs.push({ eff, check });
      else hitBonuses.push(eff);
      continue;
    }
    const isProc = !STAT_KINDS.has(eff.kind);
    if (!check.met) {
      if (isProc) procs.push({ label: PROC_LABEL[eff.kind], status: 'no', value: null, detail: `${check.reason}.` });
      else notCounted.push(`${statName(eff.kind)} +${eff.value}% does not trigger: ${check.reason}`);
      blocked.push({ what: isProc ? PROC_LABEL[eff.kind] : statName(eff.kind), why: check.reason ?? 'does not trigger' });
      continue;
    }
    if (isProc) { pendingProcs.push({ eff, check }); counted.push(eff); continue; }
    // Only plain numbers and "per enemy" are counted; a number that depends on targets, cards or stacks in the fight is not (review 5.0.127).
    if (eff.valueType !== 'VALUE_COMMON' && !eff.perEnemy) {
      notCounted.push(`${statName(eff.kind)} (changes with ${dependsOn(eff.valueType)}): not counted`);
      unshown.push(`${statName(eff.kind)} changes with ${dependsOn(eff.valueType)}`);
      continue;
    }
    const stacked = eff.maxStacks ? k.stacks?.(eff) ?? null : null;
    if (stacked) stackOf.set(eff, stacked);
    const v = eff.value * (eff.perEnemy ? k.enemies : 1) * (stacked ? stacked.count : 1);
    if (eff.kind === 'damageAmount') { damageBonuses.push({ eff, v }); if (eff.approx) approx = true; continue; }
    if (eff.kind === 'critDmg') { critBonuses.push({ eff, v }); if (eff.approx) approx = true; continue; }
    if (eff.kind === 'critRate') {
      if (dmgCard && v && qualifies(eff, dmgCard, e.egoType).ok) critChanceApplied.push(eff);
      if (v) notCounted.push(`Critical Chance ${v > 0 ? '+' : ''}${v}%: changes how often a hit is critical, not its size`);
      unshown.push(`Critical Chance ${v > 0 ? '+' : ''}${v}%: how often a hit is critical, not its size`);
      continue;
    }
    const target = eff.kind === 'shieldGain' ? sh?.card ?? null : eff.kind === 'healAmount' ? he?.card ?? null : null;
    const q = eff.kind === 'shieldGain' || eff.kind === 'healAmount' ? qualifies(eff, target, e.egoType) : eff.cards ? { ok: false, why: 'only for certain cards' } : { ok: true };
    if (!q.ok) { notCounted.push(`${statName(eff.kind)} +${eff.value}%: ${q.why}`); blocked.push({ what: statName(eff.kind), why: q.why ?? 'only for certain cards' }); continue; }
    // A Shield Gain / Heal Amount piece for a kit without shield / heal cards never counts: the game applies them "to cards", the wearer's
    // own (5.0.129, from the game's tooltip "+N% Damage, Shield Gain, and Heal Amounts to cards").
    if ((eff.kind === 'shieldGain' && !sh) || (eff.kind === 'healAmount' && !he)) {
      const why = `${k.name}'s own cards give no ${eff.kind === 'shieldGain' ? 'Shield' : 'Heal'}`;
      notCounted.push(`${statName(eff.kind)} +${eff.value}%: ${why}`);
      blocked.push({ what: statName(eff.kind), why });
      continue;
    }
    if (eff.kind === 'hpPct' && !effects.some((x) => x.kind === 'procRecover')) {
      unshown.push(`Max HP +${eff.value}%: only Recover amounts use it`);
      continue;
    }
    counted.push(eff);
    if (eff.approx) approx = true;
    switch (eff.kind) {
      case 'hpPct': hpMult *= 1 + v / 100; break;
      case 'atkPct': atk *= 1 + v / 100; marks.normal = marks.crit = marks.weakness = marks.weaknessCrit = marks.extra = marks.extraCrit = marks.dot = true; break;
      // Defense % marks the damage rows only when that damage is Defense-Based (review 5.0.127).
      case 'defPct': def *= 1 + v / 100; marks.shield = marks.heal = true; if (dmgCard && damageParts(dmgCard).some((p) => p.def)) marks.normal = marks.crit = marks.weakness = marks.weaknessCrit = true; if (extraPart?.def) marks.extra = marks.extraCrit = true; if (dotPart?.def) marks.dot = true; break;
      case 'shieldGain': shieldGain += v; marks.shield = true; break;
      case 'healAmount': healAmount += v; marks.heal = true; break;
      case 'xAdd': xAdd += v; break;
    }
  }

  /** Damage Amount (or Crit DMG) from the piece that reaches one row's card; notes the ones that do not reach the picked card. */
  const reaching = (list: { eff: RelicEffect; v: number }[], card: KitCard | null, part?: CardEffect) =>
    list.filter((b) => qualifies(b.eff, card, e.egoType, part).ok).reduce((s, b) => s + b.v, 0);
  // A bonus that reaches none of the rows shown is noted with why (a bonus for Extra Attacks counts on the Extra Attack row, so it is not noted).
  for (const b of [...damageBonuses, ...critBonuses]) {
    const q = qualifies(b.eff, dmgCard, e.egoType);
    const onExtraRow = !!b.eff.cards?.extraOnly && !!extraPart;
    const onOtherRow = [extraPart, dotPart].some((p) => p && qualifies(b.eff, p.card, e.egoType).ok);
    if (!q.ok && !onExtraRow) notCounted.push(`${statName(b.eff.kind)} +${b.eff.value}%${dmgCard ? ` on ${cardName(k.kit, dmgCard)}` : ''}: ${q.why}`);
    if ((q.ok && dmgCard) || onExtraRow || onOtherRow) counted.push(b.eff);
    else if (!dmgCard && !extraPart && !dotPart) unshown.push(`${statName(b.eff.kind)}: ${noDamageWhy(k)}`);
    else blocked.push({ what: statName(b.eff.kind), why: q.why ?? 'only for certain cards' });
  }
  const elem = 1 + e.elemental / 100;
  /** The Damage Amount already in the build besides the piece (the sets' and, for the generic build, other Damage Amount) for a part (2026-12-12). */
  const otherDa = (p: { extra?: boolean; dot?: boolean }): number => (e.pool ?? 0) + (p.extra ? e.poolExtra ?? 0 : 0) + (p.dot ? e.poolDot ?? 0 : 0);
  const enemy = e.enemyRate ?? 1;
  const math: string[] = [];
  const damageAmountAdjustments: string[] = [];
  const critMultOf = (cd: number) => (noCrit ? 1 : e.critModel === 'displayedIsTotalMultiplier' ? cd / 100 : 1 + cd / 100);
  const scale = (defBased: boolean) => damageScaleTerm(defBased, atk, def, e.defBased);
  const rows: ColumnEstimate['rows'] = {};
  let x: number | null = null;
  const card = dmgCard;
  let perX = 0;
  if (k.card && isX(k.card)) {
    x = k.ap + xAdd;
    for (const p of k.card.effects) if (p.kind === 'damageAmountPerX' && !p.status) perX += p.value * x;
    if (xAdd) marks.normal = marks.crit = marks.weakness = marks.weaknessCrit = true;
  }
  /**
   * The picked card's hit (5.0.128): every damage part counts, its own Extra Attack / DoT parts too (Veronica's Ballista, Hilde's Homing
   * Arrow, Olga's End of the Line), each with its own bonus (Extra Attack DMG / DoT DMG) and the Damage Amount that reaches that part.
   * DoT parts follow the DoT row: no weakness and no critical. extraDa adds Damage Amount to every part (Morale in the status row).
   */
  const cardRows = (c: KitCard, extraDa: number, mark: boolean, extraHits = 0) => {
    const xv = x ?? 0;
    let plain = 0;
    let crit = 0;
    let dot = 0;
    const critShown: number[] = [];
    // Extra hits (5.0.131) go to the card's first hit that is not damage over time.
    const addHits = extraHits + hitBonuses.filter((b) => qualifies(b, c, e.egoType).ok).reduce((s, b) => s + b.value, 0);
    const first = damageParts(c).find((p) => !p.dot);
    if (mark && addHits - extraHits) marks.normal = marks.crit = marks.weakness = marks.weaknessCrit = true;
    // 5.0.132: the card's own "+N% Damage Amount" on itself adds to Damage Amount (the same group); "for each ..." changes in the fight.
    const selfEffs = c.effects.filter((x) => x.kind === 'damageAmountSelf' && !x.status);
    const selfDa = selfEffs.filter((x) => x.valueType === 'VALUE_COMMON').reduce((s, x) => s + x.value, 0);
    if (mark) for (const x of selfEffs.filter((y) => y.valueType !== 'VALUE_COMMON')) math.push(`Card bonus excluded: +${x.value}% Damage Amount per ${dependsOn(x.valueType)} changes during the fight`);
    const parts = damageParts(c);
    for (const [index, p] of parts.entries()) {
      const pieceDa = reaching(damageBonuses, c, p);
      const da = pieceDa + perX + extraDa + selfDa;
      const cdBonus = reaching(critBonuses, c, p);
      if (mark && da - perX - extraDa - selfDa) marks.normal = marks.crit = marks.weakness = marks.weaknessCrit = true;
      if (mark && cdBonus) marks.crit = marks.weaknessCrit = true;
      const own = p.extra ? 1 + e.extraDmg / 100 : p.dot ? 1 + e.dotDmg / 100 : 1;
      const other = otherDa(p);
      // X-cost: "% x X" parts and "X + N hits" parts (Fei's Soulfire Dance: 100% x (X+1) hits).
      const hits = (p.hitsX !== undefined ? xv + p.hitsX : p.hits ?? 1) + (p === first ? addHits : 0);
      const hit = (p.value / 100) * (p.perX ? xv : 1) * hits * scale(!!p.def) * e.atkCoefficient * elem * (1 + (da + other) / 100) * own * enemy;
      // 5.0.132 (the owner: users can see the damage formula): the Hit worked out with this column's own numbers.
      if (mark) {
        const kind = p.dot ? 'Damage over time' : p.extra ? 'Extra Attack' : 'Card damage';
        const part = parts.length > 1 ? `${kind} (part ${index + 1})` : kind;
        const scaleText = p.def ? `${e.defBased.defCoefficient} × ${fmtN(def)} Defense + ${e.defBased.atkCoefficient} × ${fmtN(atk)} Attack` : `${fmtN(atk)} Attack`;
        math.push(`${part}: ${p.value}%${p.perX ? ` per AP spent` : ''}, ${hits} hit${hits === 1 ? '' : 's'}${parts.length > 1 ? `, ~${fmtN(hit)} damage` : ''}`);
        math.push(`Scaling: ${scaleText} (base factor ×${e.atkCoefficient})`);
        if (e.elemental) math.push(`Element bonus: ${withSign(e.elemental)}%`);
        const existing = da - pieceDa + other;
        if (existing && pieceDa) {
          const adjustment = `already ${withSign(existing)}%, so this adds ×${((100 + existing + pieceDa) / (100 + existing)).toFixed(2)}`;
          damageAmountAdjustments.push(parts.length > 1 ? `${part}: ${adjustment}` : adjustment);
          math.push(`Other Damage Amount: ${adjustment}`);
        } else if (existing) {
          math.push(`Other Damage Amount: ${withSign(existing)}%`);
        }
        if (pieceDa) math.push(`Damage Amount from the piece: ${withSign(pieceDa)}%`);
        if (own !== 1) math.push(`${p.extra ? 'Extra Attack' : 'Damage over time'} bonus: ${withSign(p.extra ? e.extraDmg : e.dotDmg)}%`);
        if (enemy !== 1) math.push(`Enemy defense: ×${enemy}`);
      }
      if (p.dot) { dot += hit; continue; }
      plain += hit;
      crit += hit * critMultOf(critDmg + cdBonus);
      critShown.push(critMultOf(critDmg + cdBonus));
    }
    // Review 5.0.132: one factor when every part crits alike, else each part's own.
    if (mark && critShown.length) {
      const same = critShown.every((v) => v === critShown[0]);
      if (!noCrit) math.push(`Critical hit multiplier: ${same ? `×${round2(critShown[0])}` : critShown.map((value) => `×${round2(value)}`).join(', ')} for damage that can crit`);
      math.push(`Weakness hit multiplier: ×${e.weaknessMultiplier}`);
    }
    return { normal: plain + dot, crit: crit + dot, weakness: plain * e.weaknessMultiplier + dot, weaknessCrit: crit * e.weaknessMultiplier + dot };
  };
  if (card && damageParts(card).length) Object.assign(rows, cardRows(card, 0, true));
  for (const b of hitBonuses) {
    const q = qualifies(b, card, e.egoType);
    if (card && q.ok) counted.push(b);
    else if (!card) unshown.push(`Extra hit: ${noDamageWhy(k)}`);
    else blocked.push({ what: 'Extra hit', why: q.why ?? 'only for certain cards' });
  }
  if (extraPart) {
    const part = { kind: 'damage', value: extraPart.value, valueType: 'VALUE_COMMON', extra: true, def: extraPart.def } as CardEffect;
    const da = reaching(damageBonuses, extraPart.card, part);
    const cdBonus = reaching(critBonuses, extraPart.card, part);
    if (da) marks.extra = marks.extraCrit = true;
    if (cdBonus) marks.extraCrit = true;
    rows.extra = (extraPart.value / 100) * scale(extraPart.def) * e.atkCoefficient * elem * (1 + (da + otherDa({ extra: true })) / 100) * (1 + e.extraDmg / 100) * enemy;
    // 5.0.129: Extra Attacks crit (the game's tooltip: "Damage affected by Critical Chance and Extra Damage").
    rows.extraCrit = rows.extra * critMultOf(critDmg + cdBonus);
  }
  if (dotPart) {
    const da = reaching(damageBonuses, dotPart.card, { kind: 'damage', value: dotPart.value, valueType: 'VALUE_COMMON', dot: true, def: dotPart.def } as CardEffect);
    if (da) marks.dot = true;
    rows.dot = (dotPart.value / 100) * scale(dotPart.def) * e.atkCoefficient * elem * (1 + (da + otherDa({ dot: true })) / 100) * (1 + e.dotDmg / 100) * enemy;
  }
  // Shield and Heal of the kit's best shield / heal card: 0.3 x (base DEF + 0.5 x extra DEF) x card % x (1 + Shield Gain / Heal Amount).
  const defValue = e.shieldCoefficient * (e.baseDef + e.additionalDefEfficiency * Math.max(0, def - e.baseDef));
  if (sh) rows.shield = defValue * (sh.value / 100) * (1 + shieldGain / 100);
  if (he) rows.heal = defValue * (he.value / 100) * (1 + healAmount / 100);

  for (const { eff, check } of pendingProcs) {
    const label = PROC_LABEL[eff.kind];
    // 5.0.131: DMG-Based Recovery heals a share of the damage dealt (the picked card's Hit); a chance of an extra hit shows the Hit with it.
    if (eff.kind === 'leech') {
      const hit = rows.normal;
      procs.push({ label, status: 'triggers', value: hit !== undefined ? (hit * eff.value) / 100 : null, detail: `${eff.value}% of the damage dealt${hit !== undefined && card ? ` (the Hit of ${cardName(k.kit, card)})` : `; ${noDamageWhy(k)}`}.` });
      continue;
    }
    if (eff.kind === 'hitAdd') {
      const q = qualifies(eff, card, e.egoType);
      const more = card && q.ok ? cardRows(card, 0, false, eff.value).normal : null;
      const when = eff.chance ? `${eff.chance}% chance` : 'Once, on the first Attack Card';
      procs.push({ label, status: 'triggers', value: more, detail: `${when}: the Hit with ${eff.value} more hit${eff.value > 1 ? 's' : ''}${more === null ? ` (${card ? q.why : noDamageWhy(k)})` : ''}.` });
      // Counted only when it gives a number (review 5.0.131: a Skill card picked showed Applies "counts").
      if (more !== null) counted.push(eff);
      else if (card && !q.ok) blocked.push({ what: 'Extra hit', why: q.why ?? 'only for certain cards' });
      else unshown.push(`Extra hit: ${noDamageWhy(k)}`);
      continue;
    }
    // Who can trigger it: the wearer's own card ("Happy Ending heals"), or, for a condition any ally meets, a note when the wearer cannot.
    // Name the heal card the amount is computed from when there is one (Nia: Soul Riff, not the first healing card found).
    const healer = check.by ? (he ? cardName(k.kit, he.card) : check.by) : undefined;
    const who = check.team ? (healer ? `; ${healer} heals, and any ally's heal also triggers it` : `; ${k.name} doesn't innately heal, so this relic needs a healer in the team`) : check.by ? `; ${check.by} can trigger it` : '';
    if (eff.valueType === 'VALUE_TRIGGERED_PCT' && eff.kind === 'procDamage' && /heal_cure/.test(eff.condition ?? '')) {
      const amount = he && check.by ? rows.heal! * (eff.value / 100) : null;
      procs.push({ label, status: 'triggers', value: amount, detail: `${eff.value}% of the amount healed${who}${amount === null && check.by ? ' (the amount depends on the fight)' : ''}.` });
    } else {
      // A value that changes in the fight (cards in hand, targets) is named, never shown as a flat number (review 5.0.127).
      const varies = eff.valueType !== 'VALUE_COMMON' && eff.valueType !== 'VALUE_TRIGGERED_PCT' ? ` for each of ${dependsOn(eff.valueType)}` : eff.valueType === 'VALUE_TRIGGERED_PCT' ? ' of the triggering amount' : '';
      const what = eff.kind === 'procRecover' ? `${eff.value}% of max HP${varies}` : `${eff.value}% ${label}${varies}`;
      // 5.0.129: a plain number gets an amount for this build. Fixed Damage / Shield / Heal "ignore persistent effects" (the game's
      // tooltip), so no Damage Amount, element, critical or Shield Gain: Fixed Damage = card % x the game's damage scale (0.36 x Attack, or
      // the Defense-Based term), Fixed Shield / Heal = card % x 0.3 x (base DEF + 0.5 x extra DEF), Recover = % of max HP.
      const fixedDef = eff.attrs.includes('DMG_ATTR_BASE_ON_DEF');
      const amount =
        eff.valueType !== 'VALUE_COMMON'
          ? null
          : eff.kind === 'procDamage'
            ? (eff.value / 100) * scale(fixedDef) * e.atkCoefficient
            : eff.kind === 'procShield' || eff.kind === 'procHeal'
              ? (eff.value / 100) * defValue
              : eff.kind === 'procRecover' && e.hp
                ? (eff.value / 100) * (e.hp + (stat5?.stat === 'health' ? stat5.value : 0)) * hpMult
                : null;
      procs.push({ label, status: 'triggers', value: amount, detail: `${what}${who}.` });
    }
  }

  for (const { eff } of pendingStatuses) {
    const info = eff.status ? statusInfo(eff.status) : undefined;
    const name = info?.name ?? 'Status';
    const stacks = eff.value;
    // A stack count that changes in the fight is named, never shown as a flat number (review 5.0.129: Bloom: Stele of Heresy).
    const varies = eff.valueType !== 'VALUE_COMMON' ? dependsOn(eff.valueType) : undefined;
    const cell = { name, stacks, varies, frequency: eff.frequency, status: 'counts' as const, text: info?.text ?? '', gameText: info?.gameText };
    // Said first, so the numbers never read as certain or as all of them at once.
    const pick =
      (eff.chance ? `${eff.chance}% chance. ` : '') +
      (eff.random ? `One of ${eff.randomFrom?.length ? eff.randomFrom.join(', ') : 'several statuses'} at random. ` : '');
    // Who makes it work when the status needs an ally's action (Punishment: "When Shield is gained by allies").
    const shieldCard = sh ? cardName(k.kit, sh.card) : null;
    const team = info && /shield is gained by allies/i.test(info.text) ? (shieldCard ? `; ${shieldCard} gives Shield, and any ally's Shield also works` : `; ${k.name} doesn't innately give Shield, so this relic needs a Shield card in the team`) : '';
    const push = (value: number | null, detail: string) => {
      statuses.push({ ...cell, value, detail: `${pick}${detail}${team}.` });
      // The Applies row counts a status only when it changes a number; others say "not in these numbers" (review 5.0.129).
      if (value !== null) counted.push(eff);
      else unshown.push(`${name}: ${detail.charAt(0).toLowerCase()}${detail.slice(1)}`);
    };
    if (!info) { push(null, 'The game data has no description for it'); continue; }
    if (info.boosts) {
      // A status that raises another status per stack (Wings of Light: 3 Counter Surge x 30% Counterattack) is shown as that boost.
      pendingBoosts.push({ ...eff, kind: 'statusBoost', status: info.boosts.status, value: info.boosts.value, stacks, boostName: name });
      continue;
    }
    if (varies) { push(null, `Stacks for each of ${varies}, so no flat number`); continue; }
    if (info.parts.length) {
      // Its own damage, like Fixed Damage procs: Fixed parts without Damage Amount / element; Extra Attack / DoT parts with the element
      // and their own bonus. Shown without a critical hit.
      const amountOf = (p: (typeof info.parts)[number]) => (p.value / 100) * scale(p.def) * e.atkCoefficient * (p.fixed ? 1 : elem * (1 + (p.extra ? e.extraDmg : p.dot ? e.dotDmg : 0) / 100) * enemy);
      const kindOf = (p: (typeof info.parts)[number]) => (p.fixed ? (p.dot ? 'Fixed damage over time' : 'Fixed Damage') : p.def ? 'Defense-Based Damage' : p.extra ? 'Extra Attack' : p.dot ? 'damage over time' : 'damage');
      if (info.parts.every((p) => p.dot)) {
        // Agony: N stacks x the damage per stack at the end of the turn.
        const a = amountOf(info.parts[0]);
        push(a * stacks, `${kindOf(info.parts[0])} at the end of the turn (${stacks} x ${fmtN(a)})`);
      } else if (info.parts.length === 1) {
        // "Up to N times" only when the status uses one stack per trigger ("decrease Punishment by 1"); Thorns does not.
        const perStack = new RegExp(`decrease ${name} by 1`, 'i').test(info.text);
        push(amountOf(info.parts[0]), `${kindOf(info.parts[0])} each time it triggers${stacks > 1 && perStack ? `, up to ${stacks} times` : ''}`);
      } else {
        // Counterattack: the amounts in the order the game's text names them (150% when hit, 300% when fully blocked).
        const at = (p: (typeof info.parts)[number]) => { const i = info.text.indexOf(`${p.value}%`); return i < 0 ? Infinity : i; };
        const ordered = [...info.parts].sort((a, b) => at(a) - at(b));
        push(amountOf(ordered[0]), `${ordered.map((p) => fmtN(amountOf(p))).join(' or ')} ${kindOf(ordered[0])}, in the order of the game's text`);
      }
    } else if (info.damageTaken && rows.normal !== undefined) {
      push(rows.normal * (1 + info.damageTaken / 100), `Hit while the enemy has ${name} (+${info.damageTaken}% damage taken, ${stacks} hit${stacks === 1 ? '' : 's'})`);
    } else if (info.damageAmountPerStack && card && damageParts(card).length) {
      const da = info.damageAmountPerStack * stacks;
      push(cardRows(card, da, false).normal, `Hit with ${stacks} ${name} (+${da}% Damage Amount)`);
    } else {
      push(null, `No damage change${info.damageTaken ? ` (+${info.damageTaken}% damage taken; ${noDamageWhy(k)})` : ''}`);
    }
  }
  // 5.0.131: a piece that raises a status's own damage (Victor's Laurel: Counterattack +40%; Wings of Light: 3 Counter Surge x 30%).
  for (const eff of pendingBoosts) {
    const info = eff.status ? statusInfo(eff.status) : undefined;
    const name = info?.name ?? 'Status';
    const total = eff.value * (eff.stacks ?? 1);
    const at = (p: { value: number }) => { const i = info?.text.indexOf(`${p.value}%`) ?? -1; return i < 0 ? Infinity : i; };
    const parts = [...(info?.parts ?? [])].sort((a, b) => at(a) - at(b));
    const amounts = parts.map((p) => (p.value / 100) * scale(p.def) * e.atkCoefficient * (p.fixed ? 1 : elem * (1 + (p.extra ? e.extraDmg : p.dot ? e.dotDmg : 0) / 100) * enemy) * (1 + total / 100));
    const kind = parts[0] ? (parts[0].fixed ? 'Fixed Damage' : parts[0].def ? 'Defense-Based Damage' : parts[0].extra ? 'Extra Attack' : 'damage') : '';
    const how = eff.stacks ? ` (${eff.stacks} ${eff.boostName ?? ''} x ${eff.value}%)` : '';
    // Review 5.0.131: only when the character can have that status, from its own cards or from the piece (Chitin Shield's Counterattack).
    const lower = name.toLowerCase();
    const has = effects.some((x) => x.kind === 'status' && x.status === eff.status) || k.kit.some((c) => c.role !== 'epiphany' && c.text.toLowerCase().includes(lower));
    if (!has) {
      statuses.push({ name, title: `${name} +${total}%`, stacks: 1, status: 'no', value: null, text: info?.text ?? '', gameText: info?.gameText, detail: `${innately(k.name, `give ${name}`)}.` });
      blocked.push({ what: `${name} +${total}%`, why: innately(k.name, `give ${name}`) });
      continue;
    }
    statuses.push({
      name, title: `${name} +${total}%`, stacks: 1, status: 'counts', value: amounts[0] ?? null, text: info?.text ?? '', gameText: info?.gameText,
      detail: amounts.length ? `${amounts.map(fmtN).join(' or ')} ${kind} with the bonus${how}, when ${k.name} has ${name}.` : `+${total}% to ${name}${how}.`,
    });
    if (amounts.length) counted.push(eff);
    else unshown.push(`${name} +${total}%: no number for ${name}`);
  }
  return { rows, marks, x, procs, statuses, notCounted, approx, math: [...new Set(math)], damageAmountAdjustments: [...new Set(damageAmountAdjustments)], applies: appliesOf(item, counted, blocked, unshown, stackOf), applied: [...new Set([...counted, ...critChanceApplied])] };
}

function appliesOf(item: RelicItem | null, counted: RelicEffect[], blocked: { what: string; why: string }[], unshown: string[], stackOf: Map<RelicEffect, { count: number; max: number }> = new Map()): Applies {
  if (!item) return { status: 'none', text: '', detail: '' };
  const also = [...blocked.map((b) => `Not counted: ${b.what}. ${b.why}.`), ...unshown.map((u) => `Not in these numbers: ${u}`)];
  if (counted.length) {
    const whens = [...new Set(counted.map((eff) => whenOf(item, eff)).filter((w): w is string => !!w))];
    const always = counted.some((eff) => !whenOf(item, eff));
    // 5.0.141: a stacking effect never reads plain "Always": the row says how many stacks count.
    const stackLine = [...stackOf].find(([eff]) => counted.includes(eff));
    const word = stackLine ? stackWordOf(item) : '';
    const stackText = stackLine ? (stackLine[1].count >= stackLine[1].max ? `${stackLine[1].count} ${word ? `${word} ` : ''}stacks counted (max)` : `${stackLine[1].count} of ${stackLine[1].max} ${word ? `${word} ` : ''}stacks`) : '';
    const detail = [...whens.map((w) => `Counts: ${w}`), ...(always ? ['Counts: always'] : []), ...(stackText ? [`Stacks: ${stackText}`] : []), ...also].join('\n');
    const tail = stackText ? ` · ${stackText}` : '';
    if (whens.length && !always) return { status: 'when', text: whens[0] + (whens.length > 1 ? ` (+${whens.length - 1} more)` : '') + tail, detail };
    return { status: 'always', text: (whens.length ? `Always, and ${whens[0].charAt(0).toLowerCase()}${whens[0].slice(1)}` : 'Always') + tail, detail };
  }
  // One reason shared by every effect reads once (Famished One's Belly: Damage Amount and Recover both need an own Exhaust).
  if (blocked.length) {
    const whys = [...new Set(blocked.map((b) => b.why))];
    return { status: 'never', text: whys.length === 1 ? whys[0] : `${blocked[0].what}: ${blocked[0].why}`, detail: also.join('\n') };
  }
  if (unshown.length) return { status: 'none', text: unshown[0], detail: also.join('\n') };
  if (item.effects?.length) return { status: 'none', text: 'Not in these numbers', detail: '' };
  // 5.0.131: a piece whose text does something without a damage, Shield or Heal number (Draw, AP, cost, special cards) says so; a piece with
  // only a description keeps "Only its 5-star stat".
  const acts = item.lines.some((l) => !l.statsOnly && ((l.keywords?.length ?? 0) > 0 || /\d/.test(l.text)));
  return acts
    ? { status: 'none', text: 'No damage, Shield or Heal number', detail: `${item.lines.map(shownText).join('\n')}\nThese effects (draw, AP, cost, cards, Stress...) have no damage, Shield or Heal number to estimate; its 5-star stat counts.` }
    : { status: 'none', text: 'Only its 5-star stat', detail: "The piece's text is a description without an effect; only its 5-star stat counts." };
}

/** The stack talent's name ("Bind") for the Applies row. */
const stackWordOf = (item: RelicItem) => (item.stackTalents?.length ? talentName(item.stackTalents[0]) : '');

const dependsOn = (vt: string) =>
  /TARGET_AMOUNT/.test(vt) ? 'the number of targets' : /HAND_CARD/.test(vt) ? 'the cards in hand' : /CARD_AMOUNT/.test(vt) ? 'the number of cards' : /STACK|OVERLAY/.test(vt) ? 'stacks in the fight' : 'the fight';

const statName = (kind: string) =>
  ({ damageAmount: 'Damage Amount', shieldGain: 'Shield Gain', healAmount: 'Heal Amount', critDmg: 'Critical Damage', critRate: 'Critical Chance', atkPct: 'Attack', defPct: 'Defense', xAdd: 'X', hpPct: 'Max HP' })[kind] ?? kind;

/** Row labels. The card the damage rows use is named on the line above them (5.0.127 render check: the long labels wrapped). */
export function rowLabel(key: RowKey, k: KitInput): string {
  switch (key) {
    case 'normal': return 'Hit';
    case 'crit': return 'Critical hit';
    case 'weakness': return 'Weakness hit';
    case 'weaknessCrit': return 'Weakness + critical';
    case 'extra': { const b = bestDamagePart(k.kit, 'extra'); return `Extra Attack${b ? ` (${cardName(k.kit, b.card)})` : ''}`; }
    case 'extraCrit': return 'Extra Attack, critical';
    case 'dot': { const b = bestDamagePart(k.kit, 'dot'); return `Damage over time${b ? ` (${cardName(k.kit, b.card)})` : ''}`; }
    case 'shield': { const b = rowCardFor(k, 'shield'); return `Shield${b ? ` (${cardName(k.kit, b.card)}, ${b.value}%)` : ''}`; }
    case 'heal': { const b = rowCardFor(k, 'heal'); return `Heal${b ? ` (${cardName(k.kit, b.card)}, ${b.value}%)` : ''}`; }
  }
}

export const ROW_ORDER: RowKey[] = ['normal', 'crit', 'weakness', 'weaknessCrit', 'extra', 'extraCrit', 'dot', 'shield', 'heal'];

const withSign = (n: number) => `${n >= 0 ? '+' : ''}${round1(n)}`;
const fmtN = (n: number) => Math.round(n).toLocaleString();
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The card a Shield / Heal row uses (5.0.130): the picked card when it has its own Shield / Heal (Fairy's Protection picked shows its 100%
 * Shield), else the kit's best one.
 */
export function rowCardFor(k: KitInput, kind: 'shield' | 'heal'): { card: KitCard; value: number } | null {
  // Review 5.0.130: only a picked card without damage of its own, so the default (the main card) never moves anyone's Shield / Heal row
  // (Owen's Gale Strike, Tiphera's Creation and Destruction). An X-cost Shield (Khalipe's Absolute Protection) is % x X (AP spent).
  const own = k.card && !anyDamage(k.card)
    ? k.card.effects.filter((e) => e.kind === kind && !e.status && (e.valueType === 'VALUE_COMMON' || e.valueType === 'VALUE_X_COST_MULTIPLY'))
    : [];
  if (k.card && own.length) return { card: k.card, value: Math.max(...own.map((e) => (e.valueType === 'VALUE_X_COST_MULTIPLY' ? e.value * k.ap : e.value))) };
  return bestCardFor(k.kit, kind);
}

/** Why no damage row shows: the picked card's damage is Fixed (or changes in the fight), it deals none, or the kit has none. */
const noDamageWhy = (k: KitInput) =>
  k.card ? (anyDamage(k.card) ? `${cardName(k.kit, k.card)}'s damage is Fixed or changes in the fight, so these pieces do not change it` : `${cardName(k.kit, k.card)} deals no damage`) : `${k.name} has no damage card`;

/** Any damage of the card's own, Fixed or changing in the fight included (damageParts keeps only what scales with stats). */
const anyDamage = (c: KitCard) => c.effects.some((e) => e.kind === 'damage' && !e.status);
