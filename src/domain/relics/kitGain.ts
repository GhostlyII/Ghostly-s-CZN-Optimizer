import formulasJson from '@data/game/formulas.json';
import { estimateColumn, qualifies, type ColumnEstimate, type KitInput, type ProcCell, type EstimateInput, type RowKey } from './damageEstimate';
import { cardLabel, damageCards, damageParts, isX, kitAbilities, kitOf, mainCard, PEAK_AP, withEpiphany, type KitCard } from './kit';
import { basicLineIdle, limitedEffects, limitWords, noCardsText } from './cardLimits';
import { damagingFocusCards, saveDataFocus } from './saveDataFocus';
import { checkCondition } from './relicConditions';
import { relicLineState, type RelicLineCfg } from './relicCombat';
import { statusInfo } from './relicKeywords';
import type { RelicEffect, RelicItem, RelicSlot } from './relics';

/**
 * The kit-aware gain of one piece for one character, for the Relic advisor (5.0.127, the owner: "Suggested relics rank with the same math as the
 * compare panel"). Without a build it uses one fixed reference build and the base card; 5.0.138 adds the character's own build (the same
 * In combat finals the character page uses) when pieces are equipped. Only the relative change is used (to order pieces), never shown as a
 * damage number.
 *
 * 5.0.138: the gain of a damage card is the average hit (Hit and Critical hit mixed by Crit Chance, capped at 100%), so Crit Chance and Crit
 * DMG count; an effect with a card limit (cost, type, talent, Basic, Extra Attack) counts only on cards that meet it. For a damage dealer the
 * gain is the piece's EFFECT gain only: the flat 5-star main stat is in the baseline too (it is the same for every piece of a rarity).
 */
const f = formulasJson as unknown as {
  damage: { atkCoefficient: number; defBased: { atkCoefficient: number; defCoefficient: number }; critModel: string; elementalAdvantage: number };
  shieldHeal: { coefficient: number; additionalDefEfficiency: number };
};

/** A level-60-like reference build: the relative change of a piece barely depends on the exact numbers. */
export const REFERENCE_INPUT: EstimateInput = {
  atk: 900,
  def: 600,
  baseDef: 450,
  critRate: 30,
  critDmg: 150,
  elemental: 0,
  extraDmg: 0,
  dotDmg: 0,
  atkCoefficient: f.damage.atkCoefficient,
  defBased: f.damage.defBased,
  weaknessMultiplier: f.damage.elementalAdvantage,
  critModel: f.damage.critModel as EstimateInput['critModel'],
  shieldCoefficient: f.shieldHeal.coefficient,
  additionalDefEfficiency: f.shieldHeal.additionalDefEfficiency,
  egoType: '',
};

/**
 * 2026-12-12 (the owner): the generic build of a DAMAGE DEALER (a character with no build of its own) is a typical strong build: 50% Crit Chance and 200% Crit DMG
 * (the displayed total multiplier: 200 = x2.0 on a crit). Supports keep the reference build above (their picks use team value).
 */
export const GENERIC_DAMAGE_CRIT = { critRate: 50, critDmg: 200 } as const;

/**
 * 2026-12-12 (the owner): the Damage Amount pool of the generic build, in percent: what a typical build already has in the shared pool before any relic
 * (the sets' Damage Amount at their uptimes + other Damage Amount the Optimizer models, relic Damage Amount). Element DMG and Extra DMG are
 * NOT in it: they are separate multipliers, as in the Optimizer. It is the median over the bundled sample inventory's optimized builds of the damage dealers:
 * 27 characters, 400 max-level sample fragments (seed 20261212). Both medians are 0 (no set Damage Amount worn, no relic Damage Amount in the sample), so the value is 0;
 * tests/domain/genericPool2612.test.ts re-derives it. A pool above 0 is added to the piece's Damage Amount in one factor, diluting each piece's gain.
 */
export const GENERIC_DMG_POOL = 0;

/** The character's own numbers the advisor uses instead of the reference build (the In combat finals). `pool*`: Damage Amount from the worn sets (percent), see setDamagePool. */
export type AdvisorBuildInput = Pick<EstimateInput, 'atk' | 'def' | 'baseDef' | 'critRate' | 'critDmg' | 'elemental' | 'extraDmg' | 'dotDmg'> & Partial<Pick<EstimateInput, 'pool' | 'poolExtra' | 'poolDot'>> & { hp?: number };

/** The generic build's Crit Chance for a character: 50 for a damage dealer, the reference 30 for a support. */
export const genericCritRate = (support: boolean): number => (support ? REFERENCE_INPUT.critRate : GENERIC_DAMAGE_CRIT.critRate);

/**
 * The character's own build per relic slot: the stats of the equipped fragments with the Save Data relic of THAT slot left out, because the
 * piece being judged takes its place (the Relics compare panel does the same). A missing slot = the reference build.
 */
export type AdvisorBuilds = Partial<Record<RelicSlot, AdvisorBuildInput>>;

/** A short stable key for a build ("ref" for the reference build), for the advisor's cache. */
export function buildKey(b: AdvisorBuildInput | null | undefined): string {
  if (!b) return 'ref';
  const text = [b.atk, b.def, b.baseDef, b.critRate, b.critDmg, b.elemental, b.extraDmg, b.dotDmg, b.hp ?? 0, b.pool ?? 0, b.poolExtra ?? 0, b.poolDot ?? 0].map((n) => Math.round(n * 10)).join(',');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export interface KitGain {
  /** Relative change of the kit's main row (main card hit, else Shield, else Heal) against no relic, in percent. */
  gain: number;
  row: RowKey | null;
  card: KitCard | null;
  /** Every effect of the piece needs something the kit's own cards never do. */
  neverTriggers: string | null;
  /** 5.0.138: which build the numbers come from. */
  source: 'build' | 'reference';
  /** 1.5: the parts that are not always on, one sentence each (a rhythm counted at its share; situational parts shown, not ranked). */
  notes: string[];
  /** Phase 1b: a damage dealer's gain is the average over the damaging cards the game's Save Data builds around; `best` is the strongest of them. */
  focus?: { count: number; average: number; best: { gain: number; card: KitCard; /** The best card's own peak and peak damage (its baseHit is the gain's baseline). */ peak?: number; peakDamage?: number }; name: string };
  /** Phase 1b: the piece only reaches a card the game's Save Data does not build around (the first such card). */
  offFocus?: KitCard | null;
  /** `offFocus` is a starting Basic Attack card the piece's "Basic Attack Cards" lines reach, and the kit never makes another Basic card (the owner 2026-12-05). */
  offFocusBasic?: boolean;
  /** The piece's card limit is met only by an epiphany version of a card the player has not chosen (the first such version); its gain is 0. */
  epiphanyOnly?: KitCard | null;
  /** 1.6: a support's estimate is on this Save Data focus card (it shields or heals). */
  supportFocus?: KitCard | null;
  /**
   * 5.0.139 (1.4): the gain on the same card(s) with ALL non-always parts counted as met (weakness and situational parts; a rhythm stays at its
   * share), averaged over the focus cards like `gain`. `conditions` = the game's words for those parts, deduplicated. Absent when no part
   * that is left out of `gain` changes the row.
   */
  /** The part of `gain` from always-on effects only (no counted rhythm or Weakness part); wording only. */
  alwaysGain?: number;
  ifMet?: { gain: number; conditions: string[]; /** A stacking part is counted at this many stacks (its maximum): the text says so (" at 10 stacks"). */ stacks?: number };
  /** 5.0.139 (1.2): the kit card that reaches the piece's trigger ("Gastronomicon: a 2-Cost Attack Card"), from relicConditions. */
  reachedBy?: string;
  /** 5.0.139 (1.3): a part of the piece is a count trigger on Attack Cards ("every 4 Attack Cards"). */
  attackRhythm?: boolean;
  /**
   * 5.0.139 (F4): the estimate's own procs for the named card (Fixed Damage amounts come from here, never from a second formula) and that card's plain Hit.
   * `fixedDamage` finds the amount of one Fixed Damage effect by its percent.
   */
  procs?: ProcCell[];
  hit?: number;
  /** 2026-12-12: the average hit of the compared card WITHOUT the piece (Hit and Critical hit mixed by Crit Chance), for "about +N damage on a ~M hit". */
  baseHit?: number;
  /** 2026-12-12 (item 11): the gain with the piece at its peak: every condition met, every stack at its maximum, every trigger limit reached (percent of the average hit). */
  peak?: number;
  /** 2026-12-12 (item 11): the same peak as damage (the average hit with the piece minus without), so pieces compare in absolute terms. */
  peakDamage?: number;
  /** 2026-12-12 (item 9): the inputs the numbers were measured with, for "Show the math". */
  /** Round 3b: the effects the estimate really applied on the shown card (per card / part and condition); the math inputs and stacks come from these, not from the authored effects. */
  applied?: RelicEffect[];
  damageAmountAdjustments?: string[];
  inputs?: { critRate: number; critDmg: number; ap: number; stacks: number | null; card: string | null };
}

/** F4: the amount the estimate computed for a plain "{value}% Fixed Damage" effect, and the share of one Hit it is; null when there is no plain number. */
export function fixedDamage(g: KitGain, value: number): { amount: number; percent: number } | null {
  const p = (g.procs ?? []).find((x) => x.label === 'Fixed Damage' && x.status === 'triggers' && x.value !== null && x.detail.startsWith(`${value}% Fixed Damage`));
  if (!p || p.value === null || !g.hit) return null;
  return { amount: Math.round(p.value), percent: Math.round((p.value / g.hit) * 100) };
}

/** " at 10 stacks" for an "if met" number that counts a stacking part at its maximum, else ''. One function for the pop-over and the advisor texts. */
export const ifStacksText = (m: { stacks?: number } | undefined): string => (m?.stacks ? ` at ${m.stacks} stacks` : '');

/** A sentence ends with one full stop. */
const withStop = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);

/** The attribute names the advisor's texts use. */
export const ATTRIBUTE_NAME: Record<string, string> = { justice: 'Justice', passion: 'Passion', order: 'Order', instinct: 'Instinct', void: 'Void' };
/** A Weakness Attack only happens against enemies weak to the attacker's attribute: the condition says so (never "hits enemy weaknesses"). */
export const weakCondition = (attribute: string): string => `against enemies weak to ${ATTRIBUTE_NAME[attribute] ?? attribute}`;

const EGO: Record<string, string> = { passion: 'RED', order: 'GREEN', justice: 'BLUE', instinct: 'ORANGE', void: 'PURPLE' };
/** Effects that change the wearer's damage. */
const DAMAGE_KINDS = new Set<RelicEffect['kind']>(['damageAmount', 'critDmg', 'critRate', 'hitAdd']);
const GAIN_KINDS = new Set<RelicEffect['kind']>(['damageAmount', 'critDmg', 'critRate', 'hitAdd', 'atkPct']);

/** The generic build (no build of its own): the reference build; a damage dealer's has 50 / 200 crit and the typical Damage Amount pool. */
const GENERIC_DAMAGER: Partial<EstimateInput> = { ...GENERIC_DAMAGE_CRIT, pool: GENERIC_DMG_POOL };
const inputFor = (attribute: string, build: AdvisorBuildInput | null | undefined, support = false): EstimateInput => ({ ...REFERENCE_INPUT, ...(build ? {} : support ? {} : GENERIC_DAMAGER), ...(build ?? {}), egoType: EGO[attribute] ?? '' });

/** The average hit: Hit and Critical hit mixed by Crit Chance (capped at 100%). Without a critical row it is the plain Hit. */
export function averageHit(col: ColumnEstimate, critRate: number): number | undefined {
  const n = col.rows.normal;
  if (n === undefined) return undefined;
  const c = col.rows.crit ?? n;
  const p = Math.min(1, Math.max(0, critRate / 100));
  return n * (1 - p) + c * p;
}

/**
 * Crit Chance the piece adds on this card: only effects whose condition can be met and whose card limit the card meets. 5.0.141: an effect with a
 * stack maximum adds value x its stacks (`stacks`), as the estimate does.
 */
export function critRateBonus(effects: RelicEffect[], card: KitCard | null, egoType: string, ctx: Parameters<typeof checkCondition>[1], stacks?: KitInput['stacks']): number {
  let sum = 0;
  for (const e of effects) {
    if (e.kind !== 'critRate' || (e.valueType !== 'VALUE_COMMON' && !e.perEnemy)) continue;
    if (!checkCondition(e.condition, ctx).met) continue;
    if (e.cards && !qualifies(e, card, egoType).ok) continue;
    sum += e.value * (e.maxStacks ? stacks?.(e)?.count ?? 1 : 1);
  }
  return sum;
}

/**
 * 5.0.141: the stack counter of one effect of a piece for a character (relicLineState: the player's counter, else the default rule), as the
 * estimate and the advisor read it. `atMax` counts the maximum (the "if met" number of a piece whose default is 0 stacks).
 */
export function stacksProvider(item: RelicItem, characterId: string, cfg?: RelicLineCfg, atMax?: () => boolean): NonNullable<KitInput['stacks']> {
  return (e) => {
    const i = item.effects?.indexOf(e) ?? -1;
    if (i < 0) return null;
    const s = relicLineState(characterId, item, i, cfg);
    return s && s.maxStacks ? { count: atMax?.() ? s.maxStacks : s.stacks, max: s.maxStacks } : null;
  };
}

/** The baseline columns (a piece with no effects, or no piece) per character, card, slot / rarity and build: they never change for the same inputs. */
const baselines = new Map<string, ColumnEstimate>();

/**
 * `support`: a support build is judged on its Shield / Heal row, never on its own damage (the owner's rule for supports). The trigger check counts every
 * epiphany the kit has, so the advisor only calls a piece "never triggers" when no version of the kit can do it (review 5.0.127).
 * `build` (5.0.138): the character's own stats for this piece's slot; null = the generic build.
 * `saved`: the epiphany the player chose per base card (account data); a card limit is checked against the chosen version.
 */
export function kitGain(item: RelicItem, characterId: string, name: string, attribute: string, support = false, build: AdvisorBuildInput | null = null, countWeakness = false, saved?: Record<string, number>): KitGain {
  const kit = kitOf(characterId);
  const source: KitGain['source'] = build ? 'build' : 'reference';
  if (!kit.length) return { gain: 0, row: null, card: null, neverTriggers: null, source, notes: [] };
  const input = inputFor(attribute, build, support);
  // the owner 2026-12-05 (basicLineIdle): a Basic-only damage line is left out for a kit whose only Basic attacks are its starting ones; only the stats count.
  const idleBasic = support ? [] : (item.effects ?? []).filter((e) => DAMAGE_KINDS.has(e.kind) && basicLineIdle(item, e, kit));
  const effects = (item.effects ?? []).filter((e) => !idleBasic.includes(e));
  const eff = (c: KitCard): KitCard => (saved?.[c.id] ? withEpiphany(kit, c, saved[c.id]) : c);
  const main = mainCard(kit);
  const epiphanies = kit.filter((c) => c.role === 'epiphany');
  // 5.0.141: a stacking effect counts value x its stacks (the character's default: the maximum when its kit makes the stacking card, else 0).
  let stacksAtMax = false;
  const stacks = stacksProvider(item, characterId, undefined, () => stacksAtMax);
  const kitFor = (card: KitCard | null): KitInput => ({ name, kit, card, abilities: kitAbilities(kit, [...(card ? [card] : []), ...epiphanies]), ap: PEAK_AP, enemies: 1, stacks });
  const ctx = { name, abilities: kitFor(main).abilities, kit };
  const bKey = buildKey(build);

  let wantRow: RowKey | null = null;
  /** The estimate on one card: the row, the percent and the column. A damage dealer's baseline is the piece without its effects. */
  const run = (card: KitCard | null, effs: RelicEffect[] = effects) => {
    const k = kitFor(card);
    const key = `${characterId}|${card?.id ?? '-'}|${support ? 'none' : `${item.slot}${item.rarity}`}|${bKey}`;
    let none = baselines.get(key);
    if (!none) {
      none = estimateColumn(support ? null : { ...item, effects: [] }, input, k);
      if (baselines.size > 20000) baselines.clear();
      baselines.set(key, none);
    }
    const col = estimateColumn(effs === item.effects ? item : { ...item, effects: effs }, input, k);
    // 1.6 (the owner 2026-11-30): a damage dealer's gain is damage only (no Shield / Heal fallback); a support's is its Shield / Heal row.
    // A support focus card measures its OWN row (a heal card the Heal row), never the kit's best Shield / Heal card.
    const order: RowKey[] = wantRow ? [wantRow] : support ? ['shield', 'heal'] : ['normal'];
    const row: RowKey | null = order.find((r) => none!.rows[r] !== undefined) ?? null;
    let gain = 0;
    let base: number | undefined;
    if (row === 'normal') {
      const before = averageHit(none, input.critRate)!;
      base = before;
      const after = averageHit(col, input.critRate + critRateBonus(effs, card, input.egoType, ctx, stacks))!;
      gain = before ? ((after - before) / before) * 100 : 0;
    } else if (row && none.rows[row]) gain = ((col.rows[row]! - none.rows[row]!) / none.rows[row]!) * 100;
    return { row, gain, col, base };
  };

  // 5.0.138: effects limited to some cards. When the main card meets none of the limits and the piece has nothing for every card, the estimate
  // uses the best damage card of the kit that does (and the text names it); an X-cost card never meets a fixed cost limit.
  // Only the limits of cost, Basic and Extra Attack are checked here; card type / talent / attribute limits are judged by the advisor's R1 / R2
  // (and by the estimate itself). A support's numbers are Shield / Heal, so it keeps the old check.
  const limitedDamage = support ? [] : limitedEffects(item).filter((e) => DAMAGE_KINDS.has(e.kind) && !idleBasic.includes(e));
  const hasOpenGain = effects.some((e) => !e.cards && GAIN_KINDS.has(e.kind));
  // Phase 1b: a damage dealer is judged on the cards the game's Save Data builds around (each card's own ranked estimate, averaged).
  const focusCards = support ? [] : damagingFocusCards(characterId).map(eff).filter((c) => damageParts(c).length > 0);
  const focusThemes = saveDataFocus(characterId).themes;
  const weaknessCounts = countWeakness || focusThemes.includes('Weakness Attack');
  // A stacking effect with stacks counted is always on at that count; at 0 stacks it stays situational (5.0.141).
  const parts = effects.map((e): EffectPart => (e.maxStacks && (stacks(e)?.count ?? 0) > 0 ? { part: 'always' } : classifyEffect(item, e)));
  /** One card's ranked value: always-on parts plus a known rhythm at its share (1.5); weakness parts only when counted; the rest only named. */
  const ranked = (card: KitCard | null, full = run(card)) => {
    let gain = full.gain;
    // 5.0.139 (1.4): the same sums with every part counted as met; one function, so the if-met number is the ranked number plus what was left out.
    let ifGain = full.gain;
    const ifConds: string[] = [];
    const notes: string[] = [];
    let ifStacks = 0;
    let alwaysGain = full.gain;
    if (parts.some((p) => p.part !== 'always')) {
      const always = effects.filter((_, i) => parts[i].part === 'always');
      const base = run(card, always);
      gain = base.gain;
      alwaysGain = base.gain;
      ifGain = base.gain;
      effects.forEach((e, i) => {
        const p = parts[i];
        if (p.part === 'always') return;
        // A situational stacking part ("if met") shows what it gives at its maximum stacks, and says the count (the owner, 5.0.141 review B). Rhythm and
        // Weakness parts that stack keep the player's counter: the ranked gain never counts stacks nobody has.
        const atMax = p.part === 'situational' && !!e.maxStacks;
        stacksAtMax = atMax;
        const delta = run(card, [...always, e]).gain - base.gain;
        stacksAtMax = false;
        if (atMax && delta > 0.0005) ifStacks = Math.max(ifStacks, stacks(e)?.max ?? e.maxStacks!);
        if (p.part === 'rhythm') ifGain += delta / (p.n + 1);
        else {
          ifGain += delta;
          // Only a part the ranking leaves out is a condition of the "if met" number.
          const counted = p.part === 'weakness' && weaknessCounts;
          if (!counted && delta > 0.0005) ifConds.push(p.part === 'weakness' ? weakCondition(attribute) : p.when);
        }
        if (p.part === 'rhythm') {
          gain += delta / (p.n + 1);
          notes.push(p.turns
            ? `Counted on ${p.turns} turns, or one turn in two.`
            : `Counted on one in every ${p.n + 1} ${cardWord(e)} plays.`);
        } else if (p.part === 'weakness') {
          if (weaknessCounts) { gain += delta; notes.push(countWeakness ? `Counted because Count Weakness Attacks is on.` : `Counted because ${name}'s Save Data cards focus on Weakness Attacks.`); }
          else notes.push(`${NOT_IN_ESTIMATE}${effectLabel(e)} depends on ${weakDepends(attribute)}.`);
        } else notes.push(`${NOT_IN_ESTIMATE}${effectLabel(e)} depends on ${dependsOn(p.when, lineOf(item, e)?.text ?? '', e)}.`);
      });
    }
    // 2026-12-12 (item 11): the peak, for comparisons: every part met, every stack at its maximum, as damage and as a percent.
    stacksAtMax = true;
    const pk = run(card, effects);
    stacksAtMax = false;
    const peak = pk.gain;
    const peakDamage = pk.base ? (pk.base * pk.gain) / 100 : 0;
    return { ...full, gain, notes: [...new Set(notes)], ifGain, ifConds, ifStacks, alwaysGain, peak, peakDamage };
  };
  let card: KitCard | null = main ? eff(main) : null;
  let first: ReturnType<typeof run> | undefined;
  let focus: KitGain['focus'];
  let offFocus: KitCard | null = null;
  let focusNotes: string[] = [];
  let each: { card: KitCard; r: ReturnType<typeof ranked> }[] = [];
  if (focusCards.length) {
    each = focusCards.map((c) => ({ card: c, r: ranked(c) })).filter((x) => x.r.row === 'normal');
    if (each.length) {
      const best = each.reduce((a, b) => (b.r.gain > a.r.gain ? b : a));
      focus = { count: each.length, average: each.reduce((s, x) => s + x.r.gain, 0) / each.length, best: { gain: best.r.gain, card: best.card, peak: best.r.peak, peakDamage: best.r.peakDamage }, name };
      card = best.card;
      first = best.r;
      focusNotes = best.r.notes;
      // The piece reaches only cards the game's Save Data does not build around (a cost limit no focus card meets, but another card does).
      if (limitedDamage.length && !hasOpenGain && !focusCards.some((c) => limitedDamage.some((e) => qualifies(e, c, input.egoType).ok))) {
        offFocus = damageCards(kit).map(eff).find((c) => limitedDamage.some((e) => qualifies(e, c, input.egoType).ok)) ?? null;
      }
    }
  }
  // 1.6: a support is estimated on the first Save Data focus card that shields or heals (the card the game builds its play around), else the current card.
  let supportFocus: KitCard | null = null;
  if (support) {
    for (const c0 of saveDataFocus(characterId).cards) {
      const c = eff(c0);
      // Only a card that ITSELF shields or heals (no status, no damage of its own): the Shield / Heal row falls back to the kit's best card otherwise.
      if (c.effects.some((e) => e.kind === 'damage' && !e.status)) continue;
      const own = (k: 'shield' | 'heal') => c.effects.some((e) => e.kind === k && !e.status && (e.valueType === 'VALUE_COMMON' || e.valueType === 'VALUE_X_COST_MULTIPLY'));
      const want: RowKey | null = own('shield') ? 'shield' : own('heal') ? 'heal' : null;
      if (!want) continue;
      wantRow = want;
      const r = run(c);
      if (r.row) { supportFocus = c; card = c; first = r; break; }
      wantRow = null;
    }
  }
  if (!first) {
    first = run(card);
    if (limitedDamage.length && !hasOpenGain && !limitedDamage.some((e) => qualifies(e, card, input.egoType).ok)) {
      let best: { card: KitCard; r: ReturnType<typeof run> } | null = null;
      for (const c0 of damageCards(kit)) {
        const c = eff(c0);
        if (c.id === card?.id || !limitedDamage.some((e) => qualifies(e, c, input.egoType).ok)) continue;
        const r = run(c);
        if (r.row === 'normal' && (!best || r.gain > best.r.gain)) best = { card: c, r };
      }
      if (best) { card = best.card; first = best.r; }
    }
  }

  // 5.0.129: a status that can never trigger counts like a proc that cannot (review: Flame of Purification for a kit without Exhaust).
  const col = first.col;
  const blocked = [
    ...col.notCounted.filter((t) => t.includes('does not trigger')),
    ...col.procs.filter((p) => p.status === 'no').map((p) => p.detail),
    ...col.statuses.filter((s) => s.status === 'no').map((s) => s.detail),
  ];
  // 5.0.138: an effect whose card limit no card of the kit meets never triggers (RFS-17 without a 0-cost Attack card). A card the player has not
  // chosen an epiphany for can still have an epiphany version that meets it: that is "only with the epiphany", never "no such card".
  // Round 5b: the focus cards too, so a Save Data Extra Attack stand-in (Selena's Mark hit) counts as a card the limit can reach.
  const baseCards = [...kit.filter((c) => c.role !== 'epiphany').map(eff), ...focusCards];
  const unreached = limitedDamage.filter((e) => checkCondition(e.condition, ctx).met && !baseCards.some((c) => qualifies(e, c, input.egoType).ok));
  const viaEpiphany = unreached.map((e) => epiphanies.find((c) => qualifies(e, c, input.egoType).ok)).find((c): c is KitCard => !!c) ?? null;
  const unreachable = unreached.filter((e) => !epiphanies.some((c) => qualifies(e, c, input.egoType).ok));
  const neverTriggers =
    effects.length > 0 && blocked.length + unreachable.length >= effects.length
      ? withStop((col.procs.find((p) => p.status === 'no')?.detail ?? blocked[0] ?? noCardsText(name, unreachable[0].cards!)).replace(/^.*? does not trigger: /, ''))
      : null;
  const epiphanyOnly = !hasOpenGain && viaEpiphany ? viaEpiphany : null;
  // 5.0.138 (1.5): the ranking value counts what is always on, plus a known rhythm at its share; everything else is shown, not ranked.
  // 5.0.139: the card of the kit that reaches the piece's trigger, and whether a part is a count trigger on Attack Cards.
  const reachedBy = effects.map((e) => checkCondition(e.condition, ctx)).find((k) => k.by && !k.generic)?.by;
  const attackRhythm = effects.some((e, i) => parts[i].part === 'rhythm' && !(parts[i] as { turns?: string }).turns && cardWord(e) === 'Attack Card');
  const stackMax = Math.max(0, ...col.applied.map((e) => stacks(e)?.max ?? 0));
  const extras = { reachedBy, attackRhythm, procs: col.procs, applied: col.applied, damageAmountAdjustments: col.damageAmountAdjustments, hit: col.rows.normal, inputs: { critRate: input.critRate, critDmg: input.critDmg, ap: PEAK_AP, stacks: stackMax || null, card: null as string | null } };
  // The left-out Basic lines were the piece's only damage: it "only helps" the starting Basic attack (the advisor's partial fit, its own words).
  const basicOnlyCard = idleBasic.length && !effects.some((e) => GAIN_KINDS.has(e.kind)) ? kit.map(eff).find((c) => c.basic && c.category === 'CARD_ATK' && damageParts(c).length > 0) ?? null : null;
  const basicPart = basicOnlyCard ? { offFocus: basicOnlyCard, offFocusBasic: true } : {};
  if (!focus) {
    const r = ranked(card, first);
    const ifMet = r.ifConds.length ? { gain: r.ifGain, conditions: [...new Set(r.ifConds)], ...(r.ifStacks ? { stacks: r.ifStacks } : {}) } : undefined;
    return { gain: r.gain, alwaysGain: r.alwaysGain, row: r.row, card, neverTriggers, source, notes: r.notes, epiphanyOnly, supportFocus, ifMet, ...extras, inputs: { ...extras.inputs, card: card ? cardLabel(card) : null }, ...(r.row === 'normal' ? { baseHit: r.base, peak: r.peak, peakDamage: r.peakDamage } : {}), ...basicPart };
  }
  const withIf = each.filter((x) => x.r.ifConds.length > 0);
  const ifStacks = Math.max(0, ...withIf.map((x) => x.r.ifStacks));
  const ifMet = withIf.length ? { gain: each.reduce((s, x) => s + x.r.ifGain, 0) / each.length, conditions: [...new Set(withIf.flatMap((x) => x.r.ifConds))], ...(ifStacks ? { stacks: ifStacks } : {}) } : undefined;
  return { gain: focus.average, alwaysGain: each.reduce((s, x) => s + x.r.alwaysGain, 0) / each.length, row: first.row, card, neverTriggers, source, notes: focusNotes, focus, offFocus, epiphanyOnly, ifMet, ...extras, inputs: { ...extras.inputs, card: card ? cardLabel(card) : null }, baseHit: first.base, peak: each.reduce((s, x) => s + x.r.peak, 0) / each.length, peakDamage: each.reduce((s, x) => s + x.r.peakDamage, 0) / each.length, ...basicPart };
}

/** "Only with the Epiphany 2 version of Shadow Dagger (cost 0)." The words the advisor and the estimate share for an epiphany-only piece. */
export function epiphanyOnlyText(kit: KitCard[], ep: KitCard): string {
  const base = ep.of ? kit.find((c) => c.id === ep.of) : undefined;
  return `Only with the ${ep.name ?? `Epiphany ${ep.epiphany}`} version of ${base ? cardLabel(base) : 'a card'} (cost ${ep.cost}).`;
}

/** Enemy-dependent text: a weakness, or something on the enemy (not the kit). The advisor's R5 uses the same test. */
export const enemyDependent = (text: string) => /Weakness Attack|enemy with|enemies that have|enemies with/i.test(text);

type EffectPart = { part: 'always' } | { part: 'rhythm'; n: number; turns?: 'odd' | 'even' } | { part: 'weakness' } | { part: 'situational'; when: string; enemy: boolean };

/** The line of the piece that states the effect (found by its number, like the Applies row does), or the only line. */
const KIND_WORDS: Partial<Record<RelicEffect['kind'], RegExp>> = { procRecover: /recover|heal/i, procHeal: /heal|recover/i, procShield: /shield/i, procDamage: /damage/i, hpPct: /max hp/i, atkPct: /attack/i, defPct: /defense/i, critDmg: /crit/i, critRate: /crit/i, damageAmount: /damage/i };
function lineOf(item: RelicItem, e: RelicEffect) {
  const v = String(Math.abs(e.value)).replace('.', '\\.');
  const hits = item.lines.filter((l) => new RegExp(`(^|[^\\d.])${v}\\s*%`).test(l.text));
  // 2026-12-12: several lines can carry the same number ("+8% Max HP" and "recover 8% Max HP"): the one that names the effect's own kind.
  const own = hits.length > 1 ? hits.find((l) => KIND_WORDS[e.kind]?.test(l.text)) : undefined;
  return own ?? hits[0] ?? (item.lines.length === 1 ? item.lines[0] : undefined);
}

const PREPOSITION = /^(when|whenever|if|on|in|at|after|before|each|while|during|upon|for|against|to)\b/i;
/** Words that make a line conditional: a moment, a count, a state of the enemy, a chance. A plain "+N% Damage Amount" has none. */
const COND_TEXT = /^(on|in)\b|\b(when|whenever|if|at the (start|end)|for \d+ turns?|for (each|every)|per\b|each time|first\b|second\b|third\b|onward|after\b|before\b|while|during|every\b|once\b|\d+% chance|aftershock|against (targets?|enemy|enemies)|targets? (in|holding|that|with)|enemies (with|that)|\d+ times?|times per|up to|only)\b/i;

/**
 * Condition ids verified to be always on: the piece's text states the effect with no condition at all, so the id is the game's internal timing,
 * not something the player can see. A new id is NOT on this list: it is situational until someone checks its text.
 * - cdp_draw_after_01: Amorphous Cube ("+25% Damage Amount"), Emblem of an Exceptional Entity ("+30% Damage Amount") and The Golden Rule
 *   ("+20% Damage Amount, +20% Shield Gain Amount") say nothing more; the id is the refresh after the turn's draw.
 */
const ALWAYS_ON_IDS = new Set(['cdp_draw_after_01']);

/** The words that state the condition, from the line itself (the game's capitals kept): the clauses before the one that holds the number. */
function conditionPhrase(text: string, value: number): string {
  const clauses = text.split(',').map((s) => s.trim());
  const at = clauses.findIndex((c) => c.includes(String(Math.abs(value))));
  if (at > 0) return clauses.slice(0, at).join(', ');
  const m = COND_TEXT.exec(text);
  if (!m) return '';
  const phrase = text.slice(m.index).split(/[,|]/)[0].trim().replace(/\s+by \d+%$/i, '');
  return /^targets?\b/i.test(phrase) ? `to ${phrase}` : phrase;
}

/**
 * 1.5: is the effect always on, a known rhythm ("when Attack Cards are activated N times, the next card ..." = 1 card in N+1), a Weakness-Attack
 * effect, or situational (a condition id or a condition in the text, a frequency, a stack or an enemy count; the value is shown but its uptime is
 * unknown)? Situational is the default: only a plain line (and, with an id, only a verified id) counts as always on.
 */
function classifyEffect(item: RelicItem, e: RelicEffect): EffectPart {
  const line = lineOf(item, e);
  const text = line?.text ?? '';
  const weak = /Weakness Attack/i.test(text);
  if (e.condition) {
    const m = /^cd_use_(\d+)_/.exec(e.condition);
    if (m && /\bnext\b/i.test(text)) return { part: 'rhythm', n: Number(m[1]) };
    // 2.6b: "On odd turns" / "On even turns" (Verdant Day / Night): every other turn, so 1 in 2. Assumed: the fight's turns alternate evenly.
    if (e.condition === 'cdp_odd_draw_after' || e.condition === 'cdp_even_draw_after') return { part: 'rhythm', n: 1, turns: e.condition === 'cdp_odd_draw_after' ? 'odd' : 'even' };
  }
  if (weak) return { part: 'weakness' };
  const textCondition = COND_TEXT.test(text) || !!line?.condition || !!line?.frequency || enemyDependent(text);
  const idOk = !e.condition || ALWAYS_ON_IDS.has(e.condition);
  if (idOk && !textCondition && !e.perEnemy && !e.maxStacks && !e.chance && !e.once) return { part: 'always' };
  let phrase = conditionPhrase(text, e.value) || (line?.condition ?? '').trim();
  // 5.0.139: a line that only has a frequency ("(1 time per turn)") reads "once per turn", never a cut-off clause.
  const freq = /^(\d+)\s+(?:times?\s+)?per\s+(\w+)/i.exec((e.frequency ?? line?.frequency ?? '').trim()) ?? /^(\d+)\s+times?\s+per\s+(\w+)/i.exec(phrase.replace(/\)$/, ''));
  const freqText = freq ? (Number(freq[1]) === 1 ? `once per ${freq[2]}` : `${freq[1]} times per ${freq[2]}`) : '';
  if (freqText && (!phrase || /^\d+\s+(?:times?|per)\b/i.test(phrase))) phrase = freqText;
  const when = phrase ? (PREPOSITION.test(phrase) || phrase === freqText ? phrase.charAt(0).toLowerCase() + phrase.slice(1) : `when ${phrase}`) : 'in some situations';
  return { part: 'situational', when, enemy: /\b(against|targets?|enem)/i.test(phrase) || enemyDependent(text) };
}

/** 2026-12-12 (the owner): the prefix of a note about an effect the number leaves out; the advisor and the pop-over match on it. */
export const NOT_IN_ESTIMATE = 'Excluded from the estimate: ';
const EFFECT_NAME: Partial<Record<RelicEffect['kind'], string>> = { damageAmount: 'Damage Amount', critDmg: 'Crit DMG', critRate: 'Crit Chance', atkPct: 'Attack', defPct: 'Defense', hpPct: 'Max HP', shieldGain: 'Shield Gain', healAmount: 'Heal Amount' };
/** "the +15% Damage Amount": what an effect adds, for the "Not in the estimate" notes. */
export function effectLabel(e: RelicEffect): string {
  if (e.kind === 'hitAdd') return `the +${num(e.value)} extra hit${e.value === 1 ? '' : 's'}`;
  if (e.kind === 'xAdd') return `the X+${num(e.value)} on X-cost cards`;
  const name = EFFECT_NAME[e.kind];
  if (name) return `the ${e.value >= 0 ? '+' : ''}${num(e.value)}% ${name}`;
  if (e.kind === 'procRecover') return `the ${num(e.value)}% Max HP recovery`;
  if (e.kind === 'procHeal') return `the ${num(e.value)}% Heal`;
  if (e.kind === 'procShield') return `the ${num(e.value)}% Shield`;
  if (e.kind === 'procDamage') return `the ${num(e.value)}% Fixed Damage`;
  if (e.kind === 'status') return `the ${e.status ? statusInfo(e.status)?.name ?? e.status : 'status'} it applies`;
  return 'this effect';
}
/** "enemies weak to Passion": the condition of a Weakness effect, after "depends on". */
export const weakDepends = (attribute: string): string => `enemies weak to ${ATTRIBUTE_NAME[attribute] ?? attribute}`;
/** What follows "depends on": the effect's own condition words ("this condition: when a card is Discarded"); never a vague phrase. */
export function dependsOn(when: string, lineText: string, e: RelicEffect): string {
  if (when && when !== 'in some situations') return `this condition: ${when}`;
  const line = lineText.replace(/\s+/g, ' ').trim();
  // A line with no condition words of its own ("+8% Max HP"): the game data only gives the trigger an id.
  return line && COND_TEXT.test(line) ? `the condition the game writes as "${line}"` : "a trigger the game does not describe in words";
}

const cardWord = (e: RelicEffect) => `${(e.cards?.types ?? []).map((t) => ({ CARD_ATK: 'Attack', CARD_SKILL: 'Skill', CARD_POWER: 'Upgrade' })[t] ?? t).join('/') || 'Attack'} Card`;


/**
 * 5.0.138: what an always-on stat line is worth to a damage dealer: the change of the average hit on the main card when the stats are added to
 * the build. Null when the kit has no damage card to measure on (the caller then keeps the game's recommended-stat rule). The piece only lends
 * its slot and rarity; the line's own numbers are added to a copy of it with no effects.
 */
export function statLineGain(item: RelicItem, stats: { stat: string; value: number }[], characterId: string, name: string, attribute: string, build: AdvisorBuildInput | null = null, support = false): { gain: number; card: KitCard; count: number; bestGain: number } | null {
  const kit = kitOf(characterId);
  const main = mainCard(kit);
  // Phase 1b: the cards the game's Save Data builds around (averaged), else the main card.
  const focus = damagingFocusCards(characterId);
  const cards = focus.length ? focus : main && damageParts(main).length ? [main] : [];
  const input = inputFor(attribute, build, support);
  const kinds = new Set(['atkPct', 'defPct', 'critDmg', 'damageAmount']);
  const synthetic: RelicEffect[] = stats
    .filter((s) => kinds.has(s.stat))
    .map((s) => ({ kind: s.stat as RelicEffect['kind'], eff: s.stat, value: s.value, valueType: 'VALUE_COMMON', attrs: [], condition: null, target: 'TARGET_UNIT_OWNER' }));
  const critBonus = stats.filter((s) => s.stat === 'critRate').reduce((a, s) => a + s.value, 0);
  const gains: { gain: number; card: KitCard }[] = [];
  for (const card of cards) {
    const k = { name, kit, card, abilities: kitAbilities(kit, [card, ...kit.filter((c) => c.role === 'epiphany')]), ap: PEAK_AP, enemies: 1 };
    const base = averageHit(estimateColumn({ ...item, effects: [] }, input, k), input.critRate);
    const after = averageHit(estimateColumn({ ...item, effects: synthetic }, input, k), input.critRate + critBonus);
    if (base === undefined || after === undefined || !base) continue;
    gains.push({ gain: ((after - base) / base) * 100, card });
  }
  if (!gains.length) return null;
  const top = gains.reduce((a, b) => (b.gain > a.gain ? b : a));
  return { gain: gains.reduce((s, g) => s + g.gain, 0) / gains.length, card: top.card, count: gains.length, bestGain: top.gain };
}

/** 2026-12-12 (item 9): "about +7.5% damage per Flicker Blade (Unbound) hit", never a bare "+7.5%". `base` = the compared average hit: adds "(about +N damage on a ~M hit)". */
export const signedPct = (n: number): string => `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
export const hitAmount = (pct: number, base: number | undefined): string => (base && Number.isFinite(base) ? `about ${pct >= 0 ? '+' : '-'}${Math.round(Math.abs((base * pct) / 100)).toLocaleString('en-US')} damage on a ~${Math.round(base).toLocaleString('en-US')} hit` : '');

export const gainText = (g: KitGain) => {
  const extra = g.notes.join(' ');
  if (!g.row || Math.abs(g.gain) < 0.05) return extra || null;
  const card = g.card ? cardLabel(g.card) : null;
  const gain = signedPct(g.gain);
  const summary = g.focus && g.focus.count > 1
    ? `About ${gain} average damage across the Save Data cards.`
    : g.row === 'normal'
      ? `About ${gain} damage ${card ? `per ${card} hit` : 'per hit'}.`
      : `About ${gain} ${g.row === 'shield' ? 'Shield' : 'Heal'}${g.supportFocus ? ` from the Save Data card ${cardLabel(g.supportFocus)}` : ''}.`;
  return extra ? `${summary} ${extra}` : summary;
};

/** Which of the math inputs the effects the estimate APPLIED use (2026-12-12, the owner; round 3b: applied, not authored): a Damage Amount piece does not need Crit Chance, AP or stacks. */
export function usedInputs(effects: RelicEffect[], card: KitCard | null | undefined): { crit: boolean; damageAmount: boolean; ap: boolean; stacks: boolean } {
  return {
    crit: effects.some((e) => e.kind === 'critRate' || e.kind === 'critDmg'),
    damageAmount: effects.some((e) => e.kind === 'damageAmount'),
    ap: (!!card && isX(card)) || effects.some((e) => e.kind === 'xAdd'),
    stacks: effects.some((e) => !!e.maxStacks),
  };
}

/** "Show the math", inputs as "label: value" rows: only what the piece's effect uses, plus the card and the hit size every estimate rests on. */
export function mathInputRows(item: RelicItem, g: KitGain): { label: string; value: string }[] {
  const i = g.inputs;
  if (!i) return [{ label: 'Inputs', value: 'No card estimate available' }];
  const used = usedInputs(g.applied ?? item.effects ?? [], g.card);
  const rows: { label: string; value: string }[] = [{ label: 'Card', value: i.card ?? 'No damage card' }];
  if (used.crit) rows.push({ label: 'Crit Chance', value: `${i.critRate.toFixed(1)}%` }, { label: 'Crit DMG', value: `${i.critDmg.toFixed(0)}%` });
  if (used.damageAmount && g.damageAmountAdjustments?.length) {
    const hit = namedHit(g);
    const atPeak = hit.peak !== undefined && Math.abs(hit.peak - hit.gain) >= 0.05;
    rows.push({ label: atPeak ? 'Other Damage Amount when the bonus applies' : 'Other Damage Amount', value: g.damageAmountAdjustments.join(' / ') });
  }
  if (used.ap) rows.push({ label: 'Action Points spent', value: `${i.ap} for X-cost cards` });
  if (used.stacks && i.stacks) rows.push({ label: 'Stacks', value: String(i.stacks) });
  rows.push({ label: 'Measured on', value: g.source === 'build' ? "the character's current build" : 'a generic build' });
  return rows;
}

/**
 * Round 3b: the gain of the NAMED hit. With several Save Data cards `g.gain` is the average over them, but `baseHit` is the best card's hit, so the named hit uses the best
 * card's own gain (and peak) with its matching baseline; the average is worded separately ("average over your Save Data cards: +X%").
 */
export function namedHit(g: KitGain): { gain: number; peak?: number; peakDamage?: number } {
  const b = g.focus && g.focus.count > 1 ? g.focus.best : null;
  return b ? { gain: b.gain, peak: b.peak, peakDamage: b.peakDamage } : { gain: g.gain, peak: g.peak, peakDamage: g.peakDamage };
}
const averageText = (g: KitGain): string => (g.focus && g.focus.count > 1 ? `; average over your Save Data cards: ${signedPct(g.gain)}` : '');

export function relicResult(g: KitGain): string {
  if (!g.row || g.row !== 'normal') return g.row ? `about ${signedPct(g.gain)} ${g.row === 'shield' ? 'Shield' : 'Heal'}` : 'no number';
  const card = g.card ? ` per ${cardLabel(g.card)} hit` : '';
  const n = namedHit(g);
  const amount = hitAmount(n.gain, g.baseHit);
  const peak = n.peak !== undefined && Math.abs(n.peak - n.gain) >= 0.05 ? `; at its peak (conditions met, stacks at max) about ${signedPct(n.peak)}${n.peakDamage !== undefined && g.baseHit ? ` = about +${Math.round(n.peakDamage).toLocaleString('en-US')} damage` : ''}` : '';
  return `about ${signedPct(n.gain)} damage${card}${amount ? ` (${amount})` : ''}${peak}${averageText(g)}`;
}

/** Before and after use the same hit and the delta uses the displayed rounding. */
export function hitChange(before: number, after: number): string {
  const format = (n: number) => Math.round(n).toLocaleString('en-US');
  const delta = Math.round(after) - Math.round(before);
  return `~${format(before)} → ~${format(after)} (${delta >= 0 ? '+' : ''}${format(delta)})`;
}

export function relicHitChange(g: KitGain): string {
  return g.baseHit === undefined ? 'No hit estimate available' : hitChange(g.baseHit, g.baseHit * (1 + namedHit(g).gain / 100));
}

/**
 * 5.0.141: where a stacking piece starts to beat another piece in the Relics compare. Both are measured the same way the advisor ranks them:
 * the average hit of the compared card (Hit and Critical hit mixed by Crit Chance, the piece's own Crit Chance included), rounded as shown.
 * `from` is the smallest stack count (0..max) at which the stacking piece's average hit is higher; null = never within the maximum.
 */
export interface StackBreakEven {
  stacker: string;
  other: string;
  max: number;
  from: number | null;
  /** "Overloaded Power Engine beats Heart of the Jewel from 8 stacks". */
  text: string;
}

export function stackBreakEven(stacker: RelicItem, other: RelicItem, input: EstimateInput, kit: KitInput, characterId: string, cfg?: RelicLineCfg): StackBreakEven | null {
  // The same stacking line the counter shows (relicLineState decides which effects are stacking lines), not any effect with a stack maximum.
  const line = (stacker.effects ?? []).map((_, i) => relicLineState(characterId, stacker, i, cfg)).find((s) => !!s?.maxStacks);
  if (!line?.maxStacks || !kit.card) return null;
  const max = line.maxStacks;
  const ctx = { name: kit.name, abilities: kit.abilities, kit: kit.kit };
  const avg = (item: RelicItem, stacks: KitInput['stacks']): number | null => {
    const k: KitInput = { ...kit, stacks };
    const col = estimateColumn(item, input, k);
    const a = averageHit(col, input.critRate + critRateBonus(item.effects ?? [], kit.card, input.egoType, ctx, stacks));
    return a === undefined ? null : Math.round(a);
  };
  const target = avg(other, stacksProvider(other, characterId, cfg));
  if (target === null) return null;
  // Stacks that change nothing in the average hit (no stat the card uses): there is no break-even to name.
  const at = (n: number) => avg(stacker, (e) => (e.maxStacks ? { count: n, max: e.maxStacks } : null));
  if (at(0) === at(max)) return null;
  let from: number | null = null;
  for (let n = 0; n <= max; n++) {
    const a = at(n);
    if (a !== null && a > target) { from = n; break; }
  }
  const beats = `${stacker.name} beats ${other.name}`;
  // Plain English for the case where it does not beat it at any stack count.
  const text = from === null ? `${stacker.name} doesn't beat ${other.name} at any stack count (max ${max})` : from === 0 ? `${beats} at every stack count` : `${beats} from ${from} stack${from === 1 ? '' : 's'}`;
  return { stacker: stacker.name, other: other.name, max, from, text };
}

/** Does the reason already say this number, signed ("+18.0%") or plain ("about 40% more damage")? A whole number only: "0%" is not inside "20%". */
export function reasonSaysNumber(reason: string | undefined, n: number): boolean {
  if (!reason) return false;
  if (reason.includes(`${n > 0 ? '+' : ''}${n.toFixed(1)}%`)) return true;
  return new RegExp(`(^|[^\\d.])${num(n).replace(/\./g, '\\.')}%`).test(reason);
}

/** 5.0.141: the stat words of a relic's own numbers in plain reasons ("Max HP", not "Health"). */
const PLAIN_STAT: Record<string, string> = { atkPct: 'Attack', defPct: 'Defense', hpPct: 'Max HP', critRate: 'Crit Chance', critDmg: 'Crit DMG', damageAmount: 'Damage Amount' };
export const PLAIN_STAT_KINDS = new Set(Object.keys(PLAIN_STAT));
/** A percent as the texts print it without the sign: 40 for 40.0, 12.5 for 12.5. */
export const num = (n: number) => `${+n.toFixed(1)}`;

/**
 * Rule 2: ONE plain sentence for what a damage relic changes for the character, the number once. `when` is the condition ("against enemies weak to Passion"),
 * empty for an effect that is on in every fight; a card limit names the cards ("Diana's Attack Cards").
 */
export function damageSentence(item: RelicItem, name: string, pct: number, when = '', always = true, tail = '', card?: KitCard | null): string {
  // When a piece has several card-limited effects, name the limit of the one the measured card actually meets (else the first, as before).
  const limited = (item.effects ?? []).filter((e) => e.cards && ['damageAmount', 'critDmg', 'critRate', 'hitAdd', 'atkPct'].includes(e.kind));
  const limit = (card ? limited.find((e) => qualifies(e, card, '').ok) : undefined)?.cards ?? limited[0]?.cards;
  const subject = limit ? `${name}'s ${limitWords({ ...limit, egoTypes: [] }).replace(/\bcards\b/, 'Cards')}` : `${name}'s hits`;
  const lead = when ? `${when.charAt(0).toUpperCase()}${when.slice(1)}, ` : '';
  const body = `${lead}${subject} deal about ${num(pct)}% more damage${tail}${!when && always ? ' in every fight' : ''}.`;
  return body;
}

/** Does the card's damage scale with Defense (every scaling hit is Defense-Based)? Then the wearer is a DEF scaler, else an ATK scaler. */
export function scalingOf(card: KitCard | null | undefined): 'ATK' | 'DEF' {
  const parts = card ? damageParts(card).filter((p) => !p.extra && !p.dot) : [];
  return parts.length > 0 && parts.every((p) => p.def) ? 'DEF' : 'ATK';
}

export interface PlainReasonInput {
  name: string;
  /** The piece's own numbers ("+12% Attack"): value already includes stacks. */
  stats: { stat: string; value: number }[];
  /** The average gain on the named card in percent, or null when the stats add nothing to the damage. */
  gain: number | null;
  card: KitCard | null;
  /** How many Save Data cards the gain is averaged over (1 = the named card). */
  cardCount?: number;
  /** The best card's own gain (the named `card`): worded separately from the average `gain` when several cards are averaged. */
  bestGain?: number;
}

/**
 * 5.0.141 (the owner): the reason a stat piece fits or does not, in plain words: the wearer's scaling type, the piece's own number and what it does to
 * the average hit. One function for the Why line, the line verdicts and the no-fit text, so a number is the same everywhere.
 */
export function plainReason(i: PlainReasonInput): string {
  const stats = i.stats.map((s) => PLAIN_STAT[s.stat] ?? s.stat).join(' and ');
  if (i.gain === null) {
    const scale = scalingOf(i.card) === 'DEF' ? 'Defense' : 'Attack';
    return `${i.name}'s damage scales with ${scale}. This relic's ${stats} adds no damage.`;
  }
  const parts = i.card ? damageParts(i.card) : [];
  const dotOnly = parts.length > 0 && parts.every((p) => p.dot);
  const extraOnly = parts.length > 0 && parts.every((p) => p.extra);
  const many = (i.cardCount ?? 0) > 1;
  const gain = signedPct(i.gain);
  const where = many ? ' across the Save Data cards on average' : i.card ? ` per ${cardLabel(i.card)} hit` : '';
  const dotUnaffected = parts.some((p) => p.dot) && !dotOnly && i.stats.some((s) => s.stat === 'critRate' || s.stat === 'critDmg');
  if (i.card && (dotOnly || extraOnly) && (!many || i.bestGain !== undefined)) {
    const named = signedPct(i.bestGain ?? i.gain);
    const kind = dotOnly ? 'damage over time' : 'Extra Attack damage';
    return `${stats} adds about ${named} ${kind} to ${i.name}'s ${cardLabel(i.card)}.${many ? ` Average across the Save Data cards: ${gain}.` : ''}`;
  }
  return `${stats} adds about ${gain} damage${where}.${dotUnaffected ? ` ${i.name}'s damage over time stays the same.` : ''}`;
}
