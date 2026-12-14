import teamBuffsJson from '@data/game/team-buffs.json';
import type { AttributeId } from '../types';

/**
 * Team stat buffs read from the game's own Ego Manifestation and Potential texts (data/game/team-buffs.json).
 * Display only: scores, grades and the optimizer never count them. "team" entries give other combatants a screen
 * stat; "listOnly" entries are a character's own conditional stat effects, listed so the ledger can name them.
 */
export type TeamBuffStat = 'critRate' | 'critDmg' | 'atkPct';

export interface TeamBuff {
  id: string;
  characterId: string;
  source: { kind: 'ego' | 'potential'; rank: string };
  stat: TeamBuffStat;
  value: number;
  /** allies = every other combatant; attribute = combatants of `attribute`; self = the giver only. */
  to: 'allies' | 'attribute' | 'self';
  attribute?: AttributeId;
  counted: 'team' | 'listOnly';
  condition: string;
  /** A verbatim part of the game's text (checked against game-tables.json by tests). */
  quote: string;
}

export interface TeamBuffFile {
  version: number;
  rip: string;
  effects: TeamBuff[];
  damageOnly: { characterId: string; source: string; quote: string }[];
}

export const TEAM_BUFF_FILE = teamBuffsJson as unknown as TeamBuffFile;
export const TEAM_BUFFS: readonly TeamBuff[] = TEAM_BUFF_FILE.effects;

/** What the roster knows about a possible giver (a subset of CharacterState). */
export interface GiverState {
  owned: boolean;
  /** Ego Manifestation level, E0 to E6. */
  ego: number;
  /** Potential levels by rank; rank 7 at 0 means the node is switched off. */
  potentialLevels: Record<string, number>;
}

export type TeamBuffStatus =
  | { kind: 'available' }
  | { kind: 'notOwned' }
  | { kind: 'needsEgo'; need: number; have: number }
  | { kind: 'potentialOff' }
  | { kind: 'wrongAttribute' }
  | { kind: 'self' };

/** The Ego level a buff needs ("E6" -> 6), or null for a Potential. */
export function egoNeeded(b: TeamBuff): number | null {
  if (b.source.kind !== 'ego') return null;
  const n = Number(/^E(\d)$/.exec(b.source.rank)?.[1]);
  return Number.isInteger(n) ? n : null;
}

/** Whether `buff` can help `receiver`, and if not, why. A giver's own effects are never "available" to itself as a team buff. */
export function teamBuffStatus(buff: TeamBuff, receiver: { characterId: string; attribute: AttributeId }, giver: GiverState | undefined): TeamBuffStatus {
  if (buff.counted === 'listOnly' || buff.to === 'self') return { kind: 'self' };
  if (buff.characterId === receiver.characterId) return { kind: 'self' };
  if (buff.to === 'attribute' && buff.attribute !== receiver.attribute) return { kind: 'wrongAttribute' };
  if (!giver || !giver.owned) return { kind: 'notOwned' };
  const need = egoNeeded(buff);
  if (need !== null && giver.ego < need) return { kind: 'needsEgo', need, have: giver.ego };
  if (buff.source.kind === 'potential' && giver.potentialLevels[buff.source.rank] === 0) return { kind: 'potentialOff' };
  return { kind: 'available' };
}

export interface TeamBuffOption {
  buff: TeamBuff;
  status: TeamBuffStatus;
}

/** Every team buff that could reach `receiver` (other attributes and the receiver's own effects left out), with its unlock status. */
export function teamBuffOptions(receiver: { characterId: string; attribute: AttributeId }, roster: Record<string, GiverState | undefined>): TeamBuffOption[] {
  return TEAM_BUFFS.filter((b) => b.counted === 'team')
    .map((buff) => ({ buff, status: teamBuffStatus(buff, receiver, roster[buff.characterId]) }))
    .filter((o) => o.status.kind !== 'wrongAttribute' && o.status.kind !== 'self');
}

/** "Needs E2 (you have E0)", "Not in your collection", ... */
export function teamBuffStatusText(s: TeamBuffStatus): string {
  switch (s.kind) {
    case 'available':
      return 'Available with your current Ego and Potential levels';
    case 'notOwned':
      return 'Not in your collection';
    case 'needsEgo':
      return `Needs Ego E${s.need} (you have E${s.have})`;
    case 'potentialOff':
      return 'Needs Potential 7 switched on';
    case 'wrongAttribute':
      return "Only for another attribute's combatants";
    case 'self':
      return "The character's own effect";
  }
}

export function teamBuffSourceText(b: TeamBuff): string {
  return b.source.kind === 'ego' ? `Ego ${b.source.rank}` : `Potential ${b.source.rank}`;
}

/** The Crit Chance / Crit DMG added by the selected, available team buffs (what the ledger's "with selected team buffs" line uses). */
export function selectedTeamTotals(options: readonly TeamBuffOption[], selected: ReadonlySet<string>): { critRate: number; critDmg: number; used: TeamBuffOption[] } {
  const used = options.filter((o) => o.status.kind === 'available' && selected.has(o.buff.id) && (o.buff.stat === 'critRate' || o.buff.stat === 'critDmg'));
  const sum = (stat: 'critRate' | 'critDmg') => used.filter((o) => o.buff.stat === stat).reduce((t, o) => t + o.buff.value, 0);
  return { critRate: sum('critRate'), critDmg: sum('critDmg'), used };
}

export const TEAM_BUFF_STAT_LABEL: Record<TeamBuffStat, string> = { critRate: 'Crit Chance', critDmg: 'Crit DMG', atkPct: 'Attack' };
