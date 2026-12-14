import type { GameData } from '../gameData';
import { resolveSetId } from '../gameData';
import type { RarityId, SlotId, StatId } from '../types';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]/g, '');

/** Lenient stat-name resolution for imports, OCR and CSV. Returns the flat variant for bare "ATK" etc. */
export function resolveStat(gd: GameData, raw: string): StatId | null {
  const k = norm(String(raw));
  if (!k) return null;
  for (const s of gd.stats) if (norm(s.id) === k || norm(s.label) === k || norm(s.longLabel) === k) return s.id;
  const table: Record<string, StatId> = {
    atk: 'atkFlat',
    attack: 'atkFlat',
    flatatk: 'atkFlat',
    'atk%': 'atkPct',
    'attack%': 'atkPct',
    atkpercent: 'atkPct',
    def: 'defFlat',
    defense: 'defFlat',
    defence: 'defFlat',
    flatdef: 'defFlat',
    'def%': 'defPct',
    'defense%': 'defPct',
    hp: 'hpFlat',
    health: 'hpFlat',
    flathp: 'hpFlat',
    flathealth: 'hpFlat',
    maxhp: 'hpFlat',
    'hp%': 'hpPct',
    'health%': 'hpPct',
    'maxhp%': 'hpPct',
    critrate: 'critRate',
    'critrate%': 'critRate',
    critchance: 'critRate',
    'critchance%': 'critRate',
    criticalchance: 'critRate',
    'criticalchance%': 'critRate',
    cr: 'critRate',
    critdmg: 'critDmg',
    'critdmg%': 'critDmg',
    critdamage: 'critDmg',
    'critdamage%': 'critDmg',
    criticaldamage: 'critDmg',
    'criticaldamage%': 'critDmg',
    cd: 'critDmg',
    egorecovery: 'egoRecovery',
    egoregen: 'egoRecovery',
    ego: 'egoRecovery',
    extradmg: 'extraDmg',
    'extradmg%': 'extraDmg',
    extradamage: 'extraDmg',
    'extradamage%': 'extraDmg',
    extraattackdamage: 'extraDmg',
    'extraattackdamage%': 'extraDmg',
    dot: 'dotDmg',
    'dot%': 'dotDmg',
    dotdmg: 'dotDmg',
    'dotdmg%': 'dotDmg',
    damageovertime: 'dotDmg',
    'damageovertime%': 'dotDmg',
  };
  if (table[k]) return table[k];
  for (const el of ['passion', 'order', 'justice', 'void', 'instinct']) {
    if ([el, `${el}%`, `${el}dmg`, `${el}dmg%`, `${el}damage`, `${el}damage%`].includes(k)) return `${el}Dmg` as StatId;
  }
  return null;
}

/** Fix a resolved stat for the slot it appears on (e.g. "ATK" as an Ideal main stat means ATK%). */
export function adaptStatToSlot(gd: GameData, stat: StatId, slot: SlotId, asMain: boolean): StatId {
  if (!asMain) return stat;
  const allowed = gd.slotById[slot].mainStats;
  if (allowed.includes(stat)) return stat;
  const pct = stat.replace('Flat', 'Pct') as StatId;
  if (allowed.includes(pct)) return pct;
  const flat = stat.replace('Pct', 'Flat') as StatId;
  if (allowed.includes(flat)) return flat;
  return stat;
}

export function resolveSlot(gd: GameData, raw: string | number): SlotId | null {
  const k = norm(String(raw));
  for (const s of gd.slots) {
    if (norm(s.id) === k || norm(s.name) === k || norm(s.numeral) === k) return s.id;
  }
  const byNumber = ['1', '2', '3', '4', '5', '6'].indexOf(k);
  if (byNumber >= 0) return gd.slots[byNumber].id;
  return null;
}

export function resolveRarity(gd: GameData, raw: string | number): RarityId | null {
  const k = norm(String(raw));
  for (const r of gd.rarities) if (norm(r.id) === k || norm(r.name) === k || norm(r.color) === k) return r.id;
  if (k === 'gold' || k === 'orange' || k === 'legend') return 'legendary';
  if (k === 'blue') return 'rare';
  if (k === 'green') return 'uncommon';
  return null;
}

export function resolveSet(gd: GameData, raw: string): string | null {
  return resolveSetId(gd, String(raw));
}

export function resolveCharacter(gd: GameData, raw: string | null | undefined): string | null {
  if (!raw) return null;
  const k = norm(String(raw));
  for (const c of gd.characters) if (norm(c.id) === k || norm(c.name) === k) return c.id;
  if (k === 'babybell' || k === 'mirabell') return 'maribell';
  if (k === 'serenial') return 'sereniel';
  if (k === 'adhd' || k === 'adel') return 'adelheid';
  return null;
}
