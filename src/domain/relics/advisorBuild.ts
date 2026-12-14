import { withPartnerChoice } from '../calc/partners';
import { computeBuildStats, defaultCharacterState, elementStatFor, finalStatsFromVec, prepareCharacter, withoutRelicSlot } from '../calc/stats';
import { characterSetup } from '../calc/accountRanks';
import { relicCfgOf } from './relicCombat';
import type { GameData } from '../gameData';
import { equippedMap } from '../inventory/ops';
import type { AccountData } from '../types';
import { buildKey, type AdvisorBuilds } from './kitGain';
import { RELIC_SLOTS } from './relics';

type AdvisorAccount = Pick<AccountData, 'inventory' | 'characters' | 'settings' | 'partners'> & Partial<Pick<AccountData, 'optimizerConfigs' | 'customProfiles'>>;

const perAccount = new WeakMap<object, { gd: GameData; byCharacter: Map<string, AdvisorBuilds | null> }>();
/** The last build per character, so an unchanged build keeps the same object (a stable value for React and for the advisor's cache). */
const lastBuild = new Map<string, { key: string; builds: AdvisorBuilds }>();

/**
 * 5.0.138: the character's own build for the relic advisor: the In combat finals the character page uses, from the pieces equipped on the
 * character, one set of stats per relic slot. Each set leaves out the Save Data relic of that slot (the piece being judged takes its place, as the
 * Relics compare panel does), so a Save Data relic is never counted twice. Null when no piece is equipped (the advisor then uses its reference
 * build). Memoised per account revision (the account object changes with every edit) and per character; an unchanged build returns the same object.
 */
export function advisorBuildFor(gd: GameData, account: AdvisorAccount, characterId: string): AdvisorBuilds | null {
  let entry = perAccount.get(account);
  if (!entry || entry.gd !== gd) {
    entry = { gd, byCharacter: new Map() };
    perAccount.set(account, entry);
  }
  if (entry.byCharacter.has(characterId)) return entry.byCharacter.get(characterId)!;
  const result = compute(gd, account, characterId);
  entry.byCharacter.set(characterId, result);
  return result;
}

/**
 * 2026-12-12 (the owner): the Damage Amount the worn sets add to the damage pool, in percent, each effect at its default uptime (the uptime the Optimizer uses
 * for a bonus nobody changed), times the set's multiplicity. A bonus limited to another attribute's cards is left out. Split by what it lifts: all damage,
 * Extra Attacks only, DoT only. (Partner passives only add Crit, never Damage Amount, so nothing comes from the partner.)
 */
export function setDamagePool(active: { effects: readonly { kind: string; value?: number; defaultUptime?: number; appliesTo?: string; attribute?: string }[]; multiplicity: number }[], attribute: string): { pool: number; poolExtra: number; poolDot: number } {
  const out = { pool: 0, poolExtra: 0, poolDot: 0 };
  for (const a of active) {
    for (const e of a.effects) {
      if (e.kind !== 'damageAmount' || (e.attribute && e.attribute !== attribute)) continue;
      const v = (e.value ?? 0) * (e.defaultUptime ?? 1) * a.multiplicity;
      if (e.appliesTo === 'extraAttack') out.poolExtra += v;
      else if (e.appliesTo === 'dot') out.poolDot += v;
      else out.pool += v;
    }
  }
  return out;
}

function compute(gd: GameData, account: AdvisorAccount, characterId: string): AdvisorBuilds | null {
  const ch = gd.characterById[characterId];
  if (!ch) return null;
  const frags = Object.values(equippedMap(account.inventory, characterId));
  if (!frags.length) return null;
  const st = account.characters[characterId] ?? defaultCharacterState(gd, characterId);
  // 5.0.141 (review fix 5): the relic lines come from the SAME objective the search reads (characterSetup: saved settings after the preset rules), so the
  // advisor and the search never count different relic lines or Fully buffed. Accounts without optimizer settings use the defaults.
  const objective = account.optimizerConfigs
    ? characterSetup(gd, { characters: account.characters, customProfiles: account.customProfiles ?? [], optimizerConfigs: account.optimizerConfigs, settings: account.settings, partners: account.partners }, characterId).cfg.objective
    : undefined;
  const prepared = prepareCharacter(gd, characterId, withPartnerChoice(st, undefined), account.settings, account.partners, relicCfgOf(objective));
  const stats = computeBuildStats(gd, prepared, frags);
  const pools = setDamagePool(stats.sets.active, ch.attribute);
  const next: AdvisorBuilds = {};
  for (const slot of RELIC_SLOTS) {
    // Like the Relics compare panel: with Save Data relics counted, leave out the one in this slot.
    const f = prepared.relicVec || prepared.relicCombatVec ? finalStatsFromVec(withoutRelicSlot(prepared, st, slot), stats.gearVec) : stats.finals;
    next[slot] = {
      atk: f.atk,
      def: f.def,
      baseDef: prepared.base.def,
      critRate: f.critRate,
      critDmg: f.critDmg,
      elemental: f[elementStatFor(ch.attribute)] ?? 0,
      extraDmg: f.extraDmg ?? 0,
      dotDmg: f.dotDmg ?? 0,
      hp: f.hp,
      ...pools,
    };
  }
  const key = RELIC_SLOTS.map((s) => buildKey(next[s])).join('|');
  const previous = lastBuild.get(characterId);
  if (previous && previous.key === key) return previous.builds;
  lastBuild.set(characterId, { key, builds: next });
  return next;
}

const lastEpiphanies = new Map<string, { key: string; value: Record<string, number> | undefined }>();

/**
 * The epiphany the player chose per base card for this character (the Relics compare panel's choice, in account data), or undefined when
 * none. The same object comes back while nothing changes.
 */
export function advisorEpiphaniesFor(account: Pick<AccountData, 'characters'>, characterId: string): Record<string, number> | undefined {
  const saved = account.characters[characterId]?.epiphanies;
  const entries = Object.entries(saved ?? {}).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b));
  const key = entries.map(([id, n]) => `${id}:${n}`).join(',');
  const previous = lastEpiphanies.get(characterId);
  if (previous && previous.key === key) return previous.value;
  const value = entries.length ? Object.fromEntries(entries) : undefined;
  lastEpiphanies.set(characterId, { key, value });
  return value;
}
