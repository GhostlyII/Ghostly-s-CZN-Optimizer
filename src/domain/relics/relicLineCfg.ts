/**
 * 5.0.141: the player's relic-line settings (what relicCombat.ts reads), kept in this tiny module so the optimizer worker can import the types and
 * `relicCfgOf` without pulling the relic resolver, the kit data and the damage estimate into its bundle. The resolver itself is relicCombat.ts.
 */

/** What the player set for one line (saved per character in the optimizer settings). */
export interface RelicLineSetting {
  on?: boolean;
  stacks?: number;
}

/** The part of the optimizer settings the relic lines read. */
export interface RelicLineCfg {
  /** Keyed `${relicId}#${effectIndex}`; a missing entry is the default (computed in relicCombat.ts). */
  relicLines?: Record<string, RelicLineSetting>;
  /** "Fully buffed": every condition met (every tick on, every stack counter at its maximum). */
  fullyBuffed?: boolean;
  /** The epiphany the player chose per base card (account data, CharacterState.epiphanies): a card limit is checked against that version. Set by prepareCharacter. */
  epiphanies?: Record<string, number>;
}

export const relicLineKey = (relicId: string, effectIndex: number) => `${relicId}#${effectIndex}`;

/** The relic settings out of an objective (saved or default); undefined when the player set nothing. */
export function relicCfgOf(o: RelicLineCfg | null | undefined): RelicLineCfg | undefined {
  return o && (o.relicLines || o.fullyBuffed) ? { relicLines: o.relicLines, fullyBuffed: o.fullyBuffed } : undefined;
}
