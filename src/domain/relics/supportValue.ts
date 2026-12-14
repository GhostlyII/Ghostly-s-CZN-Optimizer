import type { RelicEffect, RelicItem } from './relics';
import { characterPlay } from './characterPlay';
import { chosenEpiphanyCards, kitAbilities, kitOf } from './kit';
import { statLineGain } from './kitGain';
import { relicLineState } from './relicCombat';
import { checkCondition, KIT_CONDITIONS, TIMING_IDS, type KitContext } from './relicConditions';
import { usualPartners } from './partners';
import type { TopUsage } from './topUsage';

/**
 * Support pieces (the owner, 2026-12-10): a support's relic should make the TEAM stronger, in this order: team damage first (valued on the damage
 * dealers the support is usually teamed with), then AP / card draw for the team, then team survival, then the wearer's own Shield / Heal (that part
 * is the kit's Shield / Heal estimate, not here). Ordering only: the numbers are never shown as a promise. Consistency over potential: a condition,
 * a chance, a limit to some cards or a frequency cap all lower the size, so an always-on buff outranks a larger conditional one.
 */
export interface SupportValues {
  /**
   * What the piece's team Attack / Damage / Crit lines add to the usual partners' damage, in percent (average of the partners), at the EXPECTED
   * size: a condition the support's own base cards or chosen epiphanies meet (or no condition) = the highest size (full stacks); a condition
   * teammates or the fight must meet = the midpoint of lowest and highest; a condition the kit can never meet = 0. Ranks the support's pieces.
   */
  teamDamage: number;
  /** The same at the lowest size (1 stack, no condition met) and the highest (every condition met, full stacks). 0 when the kit can never trigger it. */
  teamDamageLow: number;
  teamDamageHigh: number;
  /** The piece's own team buff in percent per stat (lowest, expected, highest): the numbers the reason shows. Empty when it can never trigger. */
  ranges: { word: string; lowest: number; expected: number; highest: number }[];
  /** A line that gives the team AP or cards. */
  enabler: number;
  /** Team Shield / Heal / Defense / HP: a rough size, ranks after damage and AP. */
  teamSurvival: number;
  /** The wearer's own Shield Gain / Heal Amount / Shield / Heal effects (a rough size), ranked after the kit's Shield / Heal estimate. */
  own: number;
  /** The damage dealers the team damage was valued on, or null when the support has no usual partners (a typical damage dealer then). */
  partners: string[] | null;
  /** True when the partners come from the game's own teams. */
  fromGame?: boolean;
  /** True when every partner comes from the game's own teams. */
  allFromGame?: boolean;
  /** Which teams the partners were counted from (the secondary line next to the reason). */
  source?: string;
  /** The words for the pick's reason, set when teamDamage is above 0. */
  reason?: string;
  /** Why a team-damage effect of the piece can never trigger for this support ("Nia's own cards never gain AP"). */
  never?: string;
}

/** The old fixed size of a point of each stat, used only when a support has no usual partners to value the damage on. */
const KIND_WEIGHT: Partial<Record<RelicEffect['kind'], number>> = { atkPct: 1, damageAmount: 1, critDmg: 0.5, critRate: 0.6 };
const SURVIVAL_WEIGHT: Partial<Record<RelicEffect['kind'], number>> = { shieldGain: 0.5, healAmount: 0.5, defPct: 0.3, hpPct: 0.3, procShield: 0.25, procHeal: 0.25, procRecover: 0.25 };
const DAMAGE_KINDS = new Set<RelicEffect['kind']>(['atkPct', 'damageAmount', 'critDmg', 'critRate']);
const KIND_NAME: Partial<Record<RelicEffect['kind'], string>> = { atkPct: 'Attack', damageAmount: 'Damage', critDmg: 'Crit DMG', critRate: 'Crit Chance' };

/** Does the effect reach only some cards (a type, talent, attribute, rarity, cost, Basic or Extra Attack limit)? */
const limitedCards = (e: RelicEffect) => !!e.cards && !!(e.cards.types.length || e.cards.talents.length || e.cards.egoTypes.length || e.cards.rarity.length || e.cards.extraOnly || e.cards.basicOnly);

/** How dependable one effect is: lowered by a chance or a frequency cap (the trigger itself is judged by the lowest / expected / highest sizes). */
function reliability(e: RelicEffect, trigger: number): number {
  let r = trigger;
  if (e.chance) r *= Math.min(1, e.chance / 100);
  if (e.frequency) r *= 0.7;
  return r;
}

/** The most stacks the piece reaches (never more than 6 stacks' worth); 1 for a piece without stacks. */
const maxStacks = (e: RelicEffect, textMax: number | null) => {
  const max = textMax ?? e.maxStacks;
  return max ? Math.max(1, Math.min(max, 6)) : 1;
};

/** The wearer's own Shield / Heal and the team survival lines count stacks at about half their maximum (they build up over the fight). */
const stackFactor = (e: RelicEffect, textMax: number | null) => Math.max(1, maxStacks(e, textMax) / 2);

/** The word an effect is written under in a line's text. */
const STAT_WORD: Partial<Record<RelicEffect['kind'], RegExp>> = {
  atkPct: /\bAttack\b/i, defPct: /\bDefense\b/i, hpPct: /\bHP\b/i, critDmg: /\bCrit/i, critRate: /\bCrit/i, damageAmount: /\bDamage\b/i,
  shieldGain: /\bShield\b/i, healAmount: /\bHeal/i, procShield: /\bShield\b/i, procHeal: /\bHeal/i, procRecover: /\bRecover|\bHeal/i,
};

/**
 * An effect counts for the team only when a TEAM line of the piece says it reaches allies (the game's current wording, `gameText`, decides when it
 * differs). The text decides, not the line's `kinds` or the data's `scopeHint`, which are not reliable here: "+18% Attack // On Ravage, decrease
 * Stress of allies" gives the wearer Attack (its team line is the Stress one), "... +3% Attack to allies" carries only the `energy` kind, and
 * "increase Damage, Shield Gain, and Heal Amounts of this unit by 20%" is marked team although it is the wearer's own.
 */
function forTeam(item: RelicItem, e: RelicEffect): boolean {
  const word = STAT_WORD[e.kind];
  if (!word) return false;
  return item.lines.some((l) => l.scope === 'team' && /\ball(y|ies)\b/i.test(l.text) && !/\b(?:of|to) this unit\b(?!,)/i.test(l.gameText ?? l.text) && word.test(l.text));
}

/** A team line that gives allies AP or cards ("gain 1 AP", "draw 1 card"); a line that only triggers on AP or a draw does not. */
const ENABLER_LINE = /\bgain \d+ AP\b|\bdraw \d+ cards?\b/i;

const join = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);
const pct = (n: number) => String(Math.round(n * 10) / 10);
const SOURCE_WORDS = { game: "the game's recommended teams", ranking: "teams it is often played with", community: 'community team lists' } as const;

/**
 * What a piece gives the team, in the order a support's piece is judged: team damage, AP / draw, team survival. All zero for a piece with no such effect.
 * `support.epiphanies` is the epiphany the player chose per base card: only those (and the base cards) count when a condition is checked. `usage` is for tests.
 */
export function supportValues(item: RelicItem, support: { id: string; name: string; epiphanies?: Record<string, number> }, usage?: TopUsage): SupportValues {
  const effects = item.effects ?? [];
  const kit = kitOf(support.id);
  const ctx: KitContext = { name: support.name, abilities: kitAbilities(kit, chosenEpiphanyCards(kit, support.epiphanies)), kit };
  const usual = usualPartners(support.id, usage);
  const partners = (usual?.ids ?? []).map((id) => ({ id, name: characterPlay(id)?.name ?? id, attribute: characterPlay(id)?.attribute ?? '' }));
  // The text's own stack cap wins over the effect row's (Clover of the Forest: text "max 1 stack", effect row 10).
  const m = /\(max (\d+) stacks?\)/i.exec(item.lines.map((l) => l.gameText ?? l.text).join(' '));
  const textMax = m ? Number(m[1]) : null;

  let teamDamage = 0;
  let teamDamageLow = 0;
  let teamDamageHigh = 0;
  const ranges: SupportValues['ranges'] = [];
  let teamSurvival = 0;
  let own = 0;
  let never: string | undefined;
  effects.forEach((e, i) => {
    if (!forTeam(item, e)) {
      // The wearer's own Shield / Heal: counts from any line, at the old sizes.
      const w = e.kind === 'shieldGain' || e.kind === 'healAmount' || e.kind === 'procShield' || e.kind === 'procHeal' || e.kind === 'procRecover' ? SURVIVAL_WEIGHT[e.kind] : undefined;
      if (w !== undefined && !(e.condition && !checkCondition(e.condition, ctx).met)) {
        own += e.value * w * stackFactor(e, textMax) * reliability(e, e.condition ? 0.5 : 1) * (limitedCards(e) ? 0.5 : 1);
      }
      return;
    }
    const check = checkCondition(e.condition, ctx);
    if (DAMAGE_KINDS.has(e.kind)) {
      if (!check.met) {
        // The kit can never trigger it: lowest, expected and highest are all 0 for this support.
        never ??= check.reason;
        return;
      }
      // Lowest: no condition met (a buff with a condition then gives nothing; an always-on buff gives one stack). Highest: full stacks, every
      // condition met. So a teammate-or-fight condition counts at half its full size and an always-on buff keeps its edge (consistency over potential).
      // A timing-only condition (start of the turn) is no condition: nothing outside the kit has to happen.
      const cond = e.condition && !TIMING_IDS.has(e.condition) ? e.condition : undefined;
      const lowStat = cond ? 0 : e.value;
      const highStat = e.value * maxStacks(e, textMax);
      const sizeOf = (stat: number): number => {
        // No usual partners: the old fixed size (a card limit halves it).
        if (!partners.length) return stat * (KIND_WEIGHT[e.kind] ?? 0) * (limitedCards(e) ? 0.5 : 1);
        const gains = partners.map((p) => {
          const g = statLineGain(item, [{ stat: e.kind, value: stat }], p.id, p.name, p.attribute, null, true)?.gain ?? 0;
          // The share of the partner's focus cards the card limit reaches (1 without a limit).
          const share = e.cards ? relicLineState(p.id, item, i)?.share ?? 1 : 1;
          return g * share;
        });
        return gains.reduce((a, b) => a + b, 0) / partners.length;
      };
      const rel = reliability(e, 1);
      const low = sizeOf(lowStat) * rel;
      const high = sizeOf(highStat) * rel;
      // Expected: the support's own cards (or no condition) make it fire = the highest size; teammates or the fight must meet it = the midpoint.
      // A condition with no kit rule is the fight or an ally (assumed met, but not by the support's own cards); a team rule (any ally's heal) is the same.
      const byTeam = !!cond && (!KIT_CONDITIONS[cond] || !!check.team);
      if (high > 0) {
        teamDamage += byTeam ? (low + high) / 2 : high;
        teamDamageLow += low;
        teamDamageHigh += high;
        const word = KIND_NAME[e.kind];
        if (word) {
          const expStat = byTeam ? (lowStat + highStat) / 2 : highStat;
          const at = ranges.find((r) => r.word === word);
          if (at) {
            at.lowest += lowStat;
            at.expected += expStat;
            at.highest += highStat;
          } else {
            ranges.push({ word, lowest: lowStat, expected: expStat, highest: highStat });
          }
        }
      }
    } else {
      const w = SURVIVAL_WEIGHT[e.kind];
      if (w === undefined || !check.met) return;
      teamSurvival += e.value * w * stackFactor(e, textMax) * reliability(e, e.condition ? 0.5 : 1) * (limitedCards(e) ? 0.5 : 1);
    }
  });

  // AP / card draw for allies: a small positive value per line.
  let enabler = 0;
  for (const l of item.lines) {
    if (l.scope !== 'team' || !/\ball(y|ies)\b/i.test(l.text) || !ENABLER_LINE.test(l.gameText ?? l.text)) continue;
    enabler += (l.condition ? 0.6 : 1) * (l.frequency ? 0.7 : 1);
  }

  const round = (n: number) => Math.round(n * 10) / 10;
  const out: SupportValues = {
    teamDamage: round(teamDamage),
    teamDamageLow: round(teamDamageLow),
    teamDamageHigh: round(teamDamageHigh),
    ranges: ranges.map((r) => ({ word: r.word, lowest: round(r.lowest), expected: round(r.expected), highest: round(r.highest) })),
    enabler: round(enabler),
    teamSurvival: round(teamSurvival),
    own: round(own),
    partners: partners.length ? partners.map((p) => p.name) : null,
  };
  if (usual) {
    out.fromGame = usual.fromGame;
    out.allFromGame = usual.allFromGame;
    out.source = `Partners counted from ${join(usual.sources.map((k) => SOURCE_WORDS[k]))}.`;
  }
  if (never) out.never = never;
  if (out.teamDamage > 0) {
    // "Boosts allies' Attack (up to +18%). Works best with Selena, Heidemarie and Hilde, the characters Nia is most often teamed with."
    // A buff with a condition can give nothing when it is not met (lowest 0): "up to +18%" reads better than "+0–18%".
    // A fixed size is the relic's own number (shown right above in Effects), so it is not repeated; a range is the app's own counting and stays.
    const shown = out.ranges.map((r) => (r.lowest > 0 && r.highest <= r.lowest ? r.word : `${r.word} (${r.lowest <= 0 ? `up to +${pct(r.highest)}` : `+${pct(r.lowest)}–${pct(r.highest)}`}%)`));
    const what = shown.length ? `allies' ${join(shown)}` : "allies' damage";
    const who = out.partners
      ? ` Valued on ${join(out.partners)}, the ${out.partners.length > 1 ? 'characters' : 'character'} ${support.name} is most often teamed with.`
      : ` Valued on a typical damage dealer, since ${support.name} has no usual teammates yet.`;
    // A teammate or the fight has to meet the condition: the ranking counts the middle of the range.
    const middle = out.ranges.some((r) => r.expected > r.lowest && r.expected < r.highest) ? ' Counted at the middle of the range, because teammates or the fight must meet the condition.' : '';
    out.reason = `Boosts ${what}.${who}${middle}`;
  }
  return out;
}
