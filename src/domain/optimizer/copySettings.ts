import type { GameData } from '../gameData';
import { ATTRIBUTE_IDS, SLOT_IDS, type AttributeId, type FinalStatId } from '../types';
import { PRESET_VERSION, type OptimizerConfig } from './prepare';

/**
 * "Copy settings to..." (Q22, the owner: refuse with a list). Settings are copied whole or not at all: when anything
 * cannot apply to the target character, nothing is applied and `blockers` says what did not fit. Nothing is dropped
 * on the way, so required sets and stat goals are never relaxed behind the player's back.
 *
 * Does not fit: a goal on another attribute's damage stat, a main-stat choice for another attribute, a set that is
 * not in the game data, and a fragment pinned to a slot (that pin names a piece of the source character).
 * The copied settings are saved under the target's current build type (`targetProfileId`, null = custom settings): the
 * Optimizer would otherwise swap a deliberately chosen build type's defaults back in when it loads them (said in `notes`).
 * Another attribute's damage weight is not a blocker: the weight moves to the target's own attribute (said in `notes`).
 */
export interface CopyPlan {
  /** The target's new settings; null when something did not fit. */
  config: OptimizerConfig | null;
  /** What did not fit, one plain line each. Empty when the copy can go ahead. */
  blockers: string[];
  /** What is carried over differently (shown before the copy, never blocks it). */
  notes: string[];
}

const label = (gd: GameData, stat: FinalStatId | string) => {
  const names: Record<string, string> = { passionDmg: 'Passion DMG%', orderDmg: 'Order DMG%', justiceDmg: 'Justice DMG%', voidDmg: 'Void DMG%', instinctDmg: 'Instinct DMG%' };
  return names[stat] ?? gd.statById[stat as keyof typeof gd.statById]?.label ?? stat;
};

const elementStat = (a: AttributeId) => `${a}Dmg`;
const foreignElementStats = (own: AttributeId) => ATTRIBUTE_IDS.filter((a) => a !== own).map(elementStat);

export function planCopySettings(gd: GameData, source: OptimizerConfig, sourceId: string, targetId: string, targetProfileId: string | null = null): CopyPlan {
  const blockers: string[] = [];
  const notes: string[] = [];
  const from = gd.characterById[sourceId];
  const to = gd.characterById[targetId];
  if (!to) return { config: null, blockers: ['The target character is not in the game data.'], notes };
  if (sourceId === targetId) return { config: null, blockers: ['The target is the same character.'], notes };
  const foreign = new Set(foreignElementStats(to.attribute));
  const own = elementStat(to.attribute);

  // Stat goals: one on another attribute's damage can never apply to the target.
  for (const c of source.constraints) {
    if (c.enabled && foreign.has(c.stat)) blockers.push(`Stat goal ${label(gd, c.stat)}${c.min !== undefined ? ` ≥ ${c.min}` : ''}${c.max !== undefined ? ` ≤ ${c.max}` : ''} is for another attribute; ${to.name} is ${to.attribute}.`);
  }
  // Required sets and the allowed-sets list must exist in the game data.
  if (source.setRequirement.mode === 'options') {
    for (const o of source.setRequirement.options) {
      for (const s of o.sets) if (!gd.setById[s.setId]) blockers.push(`Required set "${s.setId}" (option ${o.label}) is not in the game data.`);
    }
  }
  for (const id of source.pool.allowedSets ?? []) if (!gd.setById[id]) blockers.push(`Allowed set "${id}" is not in the game data.`);
  // Main-stat choices for another attribute's damage.
  for (const slot of ['ideal', 'desire', 'imagination'] as const) {
    for (const st of source.pool.mainStats[slot] ?? []) {
      const attr = gd.statById[st]?.attribute;
      if (attr && attr !== to.attribute) blockers.push(`Main stat ${gd.statById[st].label} for slot ${gd.slotById[slot].numeral} is for another attribute; ${to.name} is ${to.attribute}.`);
    }
  }
  // Pinned fragments are pieces of the source character.
  const pins = SLOT_IDS.filter((s) => source.pool.slotLocks[s]);
  if (pins.length) blockers.push(`Piece pinned in slot ${pins.map((s) => gd.slotById[s].numeral).join(', ')} ("Keep current piece") belongs to ${from?.name ?? 'the other character'}; unpin ${pins.length === 1 ? 'it' : 'them'} first.`);
  if (blockers.length) return { config: null, blockers: [...new Set(blockers)], notes };

  // Weights: another attribute's damage weight moves to the target's own attribute.
  const weights = { ...source.objective.weights };
  if (from && from.attribute !== to.attribute) {
    const fromStat = elementStat(from.attribute) as FinalStatId;
    const w = weights[fromStat];
    if (w !== undefined) {
      delete weights[fromStat];
      if (w > 0) {
        weights[own as FinalStatId] = w;
        notes.push(`The ${label(gd, fromStat)} weight (${w}) becomes the ${label(gd, own)} weight.`);
      }
    }
  }
  notes.push(targetProfileId === null ? `${to.name} gets custom settings (no build type).` : `${to.name} stays on its current build type, now with ${from?.name ?? 'the other character'}'s settings under it (Defaults on its page puts the build type's own back).`);
  const config: OptimizerConfig = {
    ...source,
    presetVersion: PRESET_VERSION,
    profileId: targetProfileId,
    objective: { ...source.objective, weights, damageMix: { ...source.objective.damageMix }, uptimes: { ...source.objective.uptimes }, ...(source.objective.relicLines ? { relicLines: JSON.parse(JSON.stringify(source.objective.relicLines)) } : {}) },
    constraints: source.constraints.map((c) => ({ ...c })),
    setRequirement: JSON.parse(JSON.stringify(source.setRequirement)),
    pool: { ...source.pool, mainStats: JSON.parse(JSON.stringify(source.pool.mainStats)), slotLocks: {}, protectedCharacters: source.pool.protectedCharacters.filter((id) => id !== targetId) },
  };
  return { config, blockers, notes };
}

/** One line on what a character's Optimizer settings are now, for "this will replace ..." (names the old settings). */
export function settingsSummary(gd: GameData, cfg: OptimizerConfig, profileName: string | null, saved: boolean): string {
  const goals = cfg.constraints.filter((c) => c.enabled).length;
  const sets = cfg.setRequirement.mode === 'any' ? 'any sets' : `${cfg.setRequirement.options.length} set option${cfg.setRequirement.options.length === 1 ? '' : 's'} required`;
  const objective = { damage: 'Damage', weighted: 'Weighted stats', shield: 'Shield / Heal', hp: 'Max HP' }[cfg.objective.kind];
  return `${saved ? '' : 'the recommended defaults (nothing saved yet): '}${profileName ?? 'custom settings'}, ${objective}, ${sets}, ${goals} stat goal${goals === 1 ? '' : 's'} on, top ${cfg.topN}, ${cfg.timeLimitSec}s`;
}
