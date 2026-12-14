import { bundledGameData, type GameData, type RawGameData } from './index';

/**
 * Game-data edits (the owner, 2026-10-23): single numbers the player corrects on the Game data page when the game
 * changes before the app's data does. They are saved with the account, applied on top of the shipped data
 * (and any override file) everywhere in the app, marked "Edited", and can be reset one by one.
 *
 * Keys:  character:<id>:atk|def|hp   level-60 base stat
 *        set:<id>:<effect index>      a set effect's value
 *        formula:baseCritRate|baseCritDmg|baseEgoRecovery
 */
export type GameDataEdits = Record<string, number>;

export const FORMULA_KEYS = ['baseCritRate', 'baseCritDmg', 'baseEgoRecovery'] as const;
type FormulaKey = (typeof FORMULA_KEYS)[number];
const CHAR_STATS = ['atk', 'def', 'hp'] as const;

export const editKey = {
  character: (id: string, stat: 'atk' | 'def' | 'hp') => `character:${id}:${stat}`,
  set: (id: string, effect: number) => `set:${id}:${effect}`,
  formula: (k: FormulaKey) => `formula:${k}`,
};

type Json = Record<string, unknown>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The shipped data with the edits applied; untouched files are shared, not copied. */
export function applyGameDataEdits(raw: RawGameData, edits: GameDataEdits | undefined | null): RawGameData {
  const keys = Object.keys(edits ?? {});
  if (!keys.length) return raw;
  const out = { ...raw } as RawGameData;
  const bundled = bundledGameData();
  const touched = new Set(keys.map((k) => k.split(':')[0]));
  if (touched.has('character')) out.characters = clone(raw.characters);
  if (touched.has('set')) out.sets = clone(raw.sets);
  if (touched.has('formula')) out.formulas = clone(raw.formulas);
  for (const [key, value] of Object.entries(edits!)) {
    if (!Number.isFinite(value)) continue;
    const [kind, id, part] = key.split(':');
    if (kind === 'character' && (CHAR_STATS as readonly string[]).includes(part)) {
      const c = ((out.characters as Json).characters as Json[]).find((x) => x.id === id);
      if (!c) continue;
      // Characters without published numbers use the game's own (game-tables.json): start from those.
      const shipped = bundled.characterById[id]?.baseStats;
      const base = (c.baseStats as Json | null) ?? (shipped ? { level: 60, atk: shipped.atk, def: shipped.def, hp: shipped.hp, sources: shipped.sources, confidence: shipped.confidence } : null);
      if (!base) continue;
      c.baseStats = { ...base, level: 60, [part]: value };
    } else if (kind === 'set') {
      const s = ((out.sets as Json).sets as Json[]).find((x) => x.id === id);
      const e = (s?.effects as Json[] | undefined)?.[Number(part)];
      if (e) e.value = value;
    } else if (kind === 'formula' && (FORMULA_KEYS as readonly string[]).includes(id)) {
      const f = (out.formulas as Json)[id] as Json | undefined;
      if (f) f.value = value;
    }
  }
  return out;
}

/** The value an edit replaces, in the data the app ships with (null when the key no longer exists). */
export function shippedValue(key: string, gd: GameData = bundledGameData()): number | null {
  const [kind, id, part] = key.split(':');
  if (kind === 'character') return (gd.characterById[id]?.baseStats?.[part as 'atk' | 'def' | 'hp'] as number | undefined) ?? null;
  if (kind === 'set') return gd.setById[id]?.effects[Number(part)]?.value ?? null;
  if (kind === 'formula' && (FORMULA_KEYS as readonly string[]).includes(id)) return gd.formulas[id as FormulaKey].value;
  return null;
}

/** A readable name for an edit, e.g. "Adelheid: ATK (level 60)". */
export function describeEdit(key: string, gd: GameData = bundledGameData()): string {
  const [kind, id, part] = key.split(':');
  if (kind === 'character') return `${gd.characterById[id]?.name ?? id}: ${part.toUpperCase()} (level 60)`;
  if (kind === 'set') {
    const s = gd.setById[id];
    const e = s?.effects[Number(part)];
    const what = !e ? `effect ${Number(part) + 1}` : e.kind === 'damageAmount' ? 'damage bonus %' : `${gd.statById[e.stat]?.label ?? e.stat}`;
    return `${s?.name ?? id}: ${what}`;
  }
  if (kind === 'formula') return { baseCritRate: 'Base Crit Chance', baseCritDmg: 'Base Crit DMG', baseEgoRecovery: 'Base Ego Recovery' }[id as FormulaKey] ?? id;
  return key;
}
