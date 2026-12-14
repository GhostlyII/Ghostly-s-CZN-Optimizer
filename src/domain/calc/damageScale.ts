/**
 * The stat a card's damage scales on (5.0.127, shared by the optimizer and the Relics compare estimate so the two can never disagree).
 * Defense-Based Damage: the game's tooltip `card_defdamage` "Damage applied as 210% of Defense and 30% of Attack" (formulas.json defBased).
 * Every other card: Attack.
 */
export function damageScaleTerm(defBased: boolean, atk: number, def: number, k: { atkCoefficient: number; defCoefficient: number }): number {
  return defBased ? k.atkCoefficient * atk + k.defCoefficient * def : atk;
}
