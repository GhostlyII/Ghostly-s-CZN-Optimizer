import type { GameData } from '../gameData';
import type { BuildProfile, StatId } from '../types';
import { DEFENSE_SHIELD_GOAL, gameFocusOf } from '../gameFocus';
import { activePlayStyle, shownPlayStyles, styledProfile, withPlayStyle } from '../playStyles';
import { averageRoll, statValueModel } from './buildRank';
import { defaultObjectiveConfig } from './objectives';
import { prepareCharacter } from './stats';

/**
 * The game decides WHAT (sets, main stats, valid sub-stats); the app's math decides HOW MUCH (game round, the owner 2026-12-05).
 * After the game data is built, this puts the game build's sub-stats in the order of what one average roll of each is worth to that
 * character (the same stat-value model the grades use, on the standard build, for the build's own goal), so the sub-stat order, the
 * "top two" rule and the stat weights follow the math instead of the game's unordered list.
 *
 * Done once per load, here and not lazily in each reader: every reader (goalSubstats, weightsFromProfile, recommendedSubstats) then sees
 * the same ordered list on the profile.
 */

/** Stats within this share of a tier's first stat share its tier (same weight). */
export const TIE_SHARE = 0.05;

export interface MathAddition { characterId: string; stat: StatId; value: number; lowestGameValue: number; /** The play style it was computed for, or null (a character without styles). */ style: string | null }

/** Order stats by value per average roll (largest first) into tiers: near-ties share a tier, a clear gap starts the next ('>'), worthless stats come last ('>>'). */
export function tiersByValue(valued: { stat: StatId; value: number }[]): { stats: StatId[]; rel: '>' | '>>' | null }[] {
  const sorted = [...valued].sort((a, b) => b.value - a.value);
  const tiers: { stats: StatId[]; rel: '>' | '>>' | null; top: number }[] = [];
  for (const v of sorted) {
    const last = tiers[tiers.length - 1];
    const worthless = !(v.value > 0);
    if (last && (worthless ? !(last.top > 0) : last.top > 0 && v.value >= last.top * (1 - TIE_SHARE))) last.stats.push(v.stat);
    else tiers.push({ stats: [v.stat], rel: tiers.length ? (worthless ? '>>' : '>') : null, top: v.value });
  }
  return tiers.map(({ stats, rel }) => ({ stats, rel }));
}

/** True when the kit has a shield or heal to value (the goal "Best next roll" shows for supports). */
export function kitHasShieldOrHeal(gd: GameData, characterId: string): boolean {
  const kit = gd.kits[characterId];
  const roles = gd.supportRoles[characterId] ?? [];
  return !!kit?.gives.some((t) => t === 'shield' || t === 'heal') || roles.some((r) => r === 'shield' || r === 'heal');
}

export function applyGameBuildMath(gd: GameData): MathAddition[] {
  const added: MathAddition[] = [];
  const pool = new Set(gd.substatPool);
  for (const profile of gd.profiles as BuildProfile[]) {
    if (profile.custom || profile.source !== 'game-files') continue;
    const cid = profile.characterId;
    const ch = gd.characterById[cid];
    if (!ch) continue;
    const focus = gd.characterFocus?.[cid];
    if (focus) profile.damageMix = { extraAttack: focus.extraAttack, dot: focus.dot, estimate: !!focus.estimate, why: "From the game's Save Data focus (character-focus.json)." };
    // The goal follows the game's focus (C9): offense = Damage; support = Shield / Heal where the kit has one (else weighted); defense = Damage,
    // except Adelheid and Maribell (Shield). A play style may set its own goal (see playStyles.ts).
    const gf = gameFocusOf(cid);
    if (gf === 'support') profile.defaultObjective = kitHasShieldOrHeal(gd, cid) ? 'shield' : 'weighted';
    else if (gf === 'defense') profile.defaultObjective = DEFENSE_SHIELD_GOAL.has(cid) ? 'shield' : 'damage';
    else if (gf === 'offense') profile.defaultObjective = 'damage';
    else if (profile.role === 'support' && kitHasShieldOrHeal(gd, cid)) profile.defaultObjective = 'shield';
    profile.supportGoal = kitHasShieldOrHeal(gd, cid) ? 'shield' : 'weighted';
    const baseline = profile.substats;
    const listed = (baseline?.tiers ?? []).flatMap((t) => t.stats);
    if (!listed.length) continue;
    // One ordering per play style (their mixes and goals differ); the profile's own list is the default style's. Without styles, just one.
    const order = (g: GameData, prof: BuildProfile, style: string | null): NonNullable<BuildProfile['substats']> | null => {
      try {
        const prepared = prepareCharacter(g, cid, undefined);
        const cfg = defaultObjectiveConfig(g, prof, ch.attribute, prof.defaultObjective === 'shield' || prof.defaultObjective === 'hp' ? 'profile' : 'weighted');
        const model = statValueModel(g, prepared, cfg, prof);
        const worth = (st: StatId) => (model.perUnit[st] ?? 0) * averageRoll(g, st);
        const valued = listed.map((stat) => ({ stat, value: worth(stat) }));
        // A stat outside the game's list counts only when it proves at least the value of the game's least useful listed stat that is worth anything
        // for this character's play style (never Ego Recovery: not modelled). Nothing listed is worth anything: any stat that is.
        const positive = valued.filter((v) => v.stat !== 'egoRecovery' && v.value > 0).map((v) => v.value);
        const lowest = positive.length ? Math.min(...positive) : 0;
        for (const stat of pool) {
          if (listed.includes(stat) || stat === 'egoRecovery') continue;
          const v = worth(stat);
          if (v > 0 && v >= lowest) {
            valued.push({ stat, value: v });
            added.push({ characterId: cid, stat, value: v, lowestGameValue: lowest, style });
          }
        }
        const tiers = tiersByValue(valued);
        return { raw: tiers.map((t) => t.stats.join(' = ')).join(' > '), tiers };
      } catch {
        // A hand-built data set without what the model needs (tests): the game's own list stays as it is.
        return null;
      }
    };
    const styles = shownPlayStyles(cid);
    if (styles.length) {
      const byStyle: Record<string, NonNullable<BuildProfile['substats']>> = {};
      for (const st of styles) {
        // The style's goal and role, as styledProfile gives them (a Support style orders for Support: Shield / Heal where the kit has one, else Stat order).
        const sub = order(withPlayStyle(gd, cid, st.id), { ...styledProfile({ ...profile, substats: baseline, substatsByStyle: undefined }, cid, st.id) }, st.id);
        if (sub) byStyle[st.id] = sub;
      }
      if (Object.keys(byStyle).length) {
        profile.substatsByStyle = byStyle;
        const def = activePlayStyle(cid);
        if (def && byStyle[def.id]) profile.substats = byStyle[def.id];
      }
    } else {
      const sub = order(gd, profile, null);
      if (sub) profile.substats = sub;
    }
  }
  return added;
}
