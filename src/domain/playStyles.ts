import { z } from 'zod';
import type { GameData } from './gameData';
import type { CharacterFocus } from './types';

/**
 * Play styles (game round C7, the owner 2026-12-05): a character with more than one real damage route (Hilde: Fracture, Grand Arrow, repeated Extra
 * Attacks) picks one; its mix replaces the character-focus mix for the built-in builds, and the math does the rest. The data is the optional file
 * data/game/play-styles.json; without it there is no dropdown. Only `confirmed` styles are shown. The default is the file's `default`; the player's
 * own choice is saved per character (CharacterState.playStyle), so an unchosen character follows a new default automatically.
 */
const zStyle = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  summary: z.string().default(''),
  focusCards: z.array(z.string()).default([]),
  mix: z.object({ extraAttack: z.number().min(0).max(1), dot: z.number().min(0).max(1).optional(), agony: z.number().min(0).max(1).default(0), fracture: z.number().min(0).max(1).default(0) }),
  egoNotes: z.union([z.string(), z.array(z.string())]).optional(),
  evidence: z.union([z.string(), z.array(z.string())]).optional(),
  /**
   * Optional (C9, C11): the goal this style plays for - 'shield' (Shield / Heal), 'damage', or 'support' (a Support build: the Shield / Heal goal when the kit has
   * one, else the Stat order goal). Sets the role and default objective of the built-in builds.
   */
  goal: z.enum(['damage', 'shield', 'support']).optional(),
  /** Optional: how the Relics advice judges the character on this style (else a fixed table for Magna and Maribell, else the build's own role). */
  relicRole: z.enum(['damage', 'support']).optional(),
  confirmed: z.boolean().default(false),
});
export const zPlayStylesFile = z.object({ characters: z.record(z.string(), z.object({ default: z.string(), styles: z.array(zStyle) })) });
export type PlayStylesFile = z.infer<typeof zPlayStylesFile>;
export type PlayStyle = z.infer<typeof zStyle>;

// The file is optional: no file = no dropdown (import.meta.glob finds nothing instead of failing the build).
const found = import.meta.glob('../../data/game/play-styles.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const parsed = Object.values(found)[0] !== undefined ? zPlayStylesFile.safeParse(Object.values(found)[0]) : null;
let current: PlayStylesFile | null = parsed?.success ? parsed.data : null;

/** For tests: put the bundled file (or none) back after a fixture. */
export function resetPlayStylesForTests(): void {
  current = parsed?.success ? parsed.data : null;
}

/** For tests: replace (or clear, with null) the loaded file. */
export function setPlayStylesForTests(file: unknown | null): void {
  current = file === null ? null : zPlayStylesFile.parse(file);
}

/** The styles the player may pick for a character: confirmed ones only, and only when there is a real choice (two or more). */
export function shownPlayStyles(characterId: string): PlayStyle[] {
  const styles = current?.characters[characterId]?.styles.filter((s) => s.confirmed) ?? [];
  return styles.length >= 2 ? styles : [];
}

/** The style in force: the player's saved choice when it is still a shown style, else the file's default (when shown), else none. */
export function activePlayStyle(characterId: string, chosen?: string | null): PlayStyle | null {
  const shown = shownPlayStyles(characterId);
  if (!shown.length) return null;
  return shown.find((s) => s.id === chosen) ?? shown.find((s) => s.id === current?.characters[characterId]?.default) ?? shown[0];
}

/** The mix of a style as the optimizer's damage mix. */
export function styleMix(s: PlayStyle): { extraAttack: number; dot: number; agony: number } {
  return { extraAttack: s.mix.extraAttack, dot: s.mix.agony + s.mix.fracture, agony: s.mix.agony };
}

export type StyleGoal = 'damage' | 'shield' | 'support';

/** The default objective a style goal gives a built-in build: Support = the Shield / Heal goal where the kit has one (supportGoal, set when the data loads), else Stat order (weighted). */
export function styleGoalObjective(goal: StyleGoal, profile: { supportGoal?: 'shield' | 'weighted' }): 'damage' | 'shield' | 'weighted' {
  return goal === 'support' ? profile.supportGoal ?? 'weighted' : goal;
}

/**
 * The built-in build as the active play style plays it: the style's goal is its default objective and its sub-stat order (computed per style when the data
 * loads, gameBuildMath.ts) is its sub-stat list. A Support goal also makes it a Support build (role, so the preset reads "Recommended Support"); a Damage goal on a
 * Support build makes it a damage dealer (ATK-scaling when its sub-stats list ATK, else DEF). A custom build, or a character without a style, is returned as it is.
 */
export function styledProfile<P extends { custom?: boolean; role?: string; supportGoal?: 'shield' | 'weighted'; defaultObjective: string; substats: unknown; substatsByStyle?: Record<string, unknown> } | null>(profile: P, characterId: string, chosen?: string | null): P {
  const style = activePlayStyle(characterId, chosen);
  if (!profile || profile.custom || !style) return profile;
  let out = profile as NonNullable<P>;
  const subs = out.substatsByStyle?.[style.id];
  if (subs) out = { ...out, substats: subs };
  if (style.goal) {
    const objective = styleGoalObjective(style.goal, out);
    if (out.defaultObjective !== objective) out = { ...out, defaultObjective: objective };
    if (style.goal === 'support' && out.role !== 'support') out = { ...out, role: 'support' };
    else if (style.goal !== 'support' && out.role === 'support') {
      const tiers = (out.substats as { tiers?: { stats: string[] }[] } | null)?.tiers ?? [];
      out = { ...out, role: tiers.some((t) => t.stats.some((x) => x === 'atkPct' || x === 'atkFlat')) ? 'dps-atk' : 'dps-def' };
    }
  }
  return out as P;
}
export const withPlayStyleGoal = styledProfile;

/** The relic role a style asks for, when it has one: Magna's counterattack and Maribell's Shelter Strike are damage routes, Wolves' Dome and Vulnerable are support routes. */
const STYLE_RELIC_ROLE: Record<string, 'damage' | 'support'> = {
  'magna/counterattack': 'damage',
  'magna/vulnerable': 'support',
  'maribell/shelter-strike': 'damage',
  'maribell/wolves-dome': 'support',
};
/** The role a style's goal gives the relic advice when the style names no relicRole of its own: Support goal = support, Damage goal = damage. */
export function styleGoalRole(characterId: string, chosen?: string | null): 'damage' | 'support' | null {
  const g = activePlayStyle(characterId, chosen)?.goal;
  return g === 'support' ? 'support' : g === 'damage' ? 'damage' : null;
}
export function styleRelicRole(characterId: string, chosen?: string | null): 'damage' | 'support' | null {
  const s = activePlayStyle(characterId, chosen);
  return s ? s.relicRole ?? STYLE_RELIC_ROLE[`${characterId}/${s.id}`] ?? null : null;
}

/** The objective kind a style's goal asks for, given the kind now in the settings (the default Weighted goal stands for Damage on a damage build). */
export function kindForStyleGoal(goal: StyleGoal | undefined, current: 'damage' | 'weighted' | 'shield' | 'hp', supportGoal: 'shield' | 'weighted' = 'weighted'): 'damage' | 'weighted' | 'shield' | 'hp' {
  if (goal === 'shield') return 'shield';
  if (goal === 'support') return supportGoal;
  if (goal === 'damage') return current === 'shield' || current === 'hp' ? 'weighted' : current;
  return current;
}

/** The note for a play style: its summary and Ego notes. */
export function playStyleNote(s: PlayStyle): string {
  const ego = Array.isArray(s.egoNotes) ? s.egoNotes.join(' ') : s.egoNotes;
  return [`${s.label}: ${s.summary}`.trim(), ego].filter(Boolean).join(' ');
}

/** `gd` with this character's focus mix replaced by its play style's (set shares and the estimate note stay); the same `gd` when it has no style. */
export function withPlayStyle<G extends Pick<GameData, 'characterFocus'>>(gd: G, characterId: string, chosen?: string | null): G {
  const s = activePlayStyle(characterId, chosen);
  if (!s) return gd;
  const base: CharacterFocus = gd.characterFocus?.[characterId] ?? { extraAttack: 0, agony: 0, fracture: 0, dot: 0, setShares: {} };
  const focus: CharacterFocus = { ...base, extraAttack: s.mix.extraAttack, agony: s.mix.agony, fracture: s.mix.fracture, dot: s.mix.agony + s.mix.fracture, estimate: `${s.label}: ${s.summary}`.trim() };
  return { ...gd, characterFocus: { ...gd.characterFocus, [characterId]: focus } };
}
