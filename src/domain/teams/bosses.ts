import bossesJson from '@data/game/bosses.json';
import { relicData } from '../relics/relics';
import type { AttributeId } from '../types';

/**
 * The game's bosses (data/game/bosses.json, from scripts/data-extraction/import_bosses.py; research note
 * "CZN - Teams Boss Research 2026-11-23"). Display and input data only: nothing here scores a team.
 *
 * Weakness: the rip has no weakness column; the only per-boss attribute is the ego colour the game recommends for a boss FIGHT
 * (boss_mode_stage_component.recommend_link_ego_type_id). It is used here as the boss's weakness (an inference, said so in the UI),
 * and it can differ between fights of the same boss, so an entry is one boss in one season and mode. A boss with no fight data has
 * no weakness: nothing is ever guessed.
 */
export type BossMode = 'chaos' | 'sortie' | 'rift';

export interface BossMechanic {
  source: string;
  kind: 'penalty' | 'ranking';
  title: string;
  text: string;
}

export interface BossFight {
  id: string;
  model: string;
  monster: string;
  mode: BossMode | 'other';
  season: number | null;
  half: number | null;
  role: 'penalty' | 'ranking' | 'hunt' | 'sortie' | 'rift' | 'test';
  phase: number | null;
  stageKind: string;
  attributes: AttributeId[];
  factionEgo: AttributeId | null;
  hpPercent: number | null;
  mechanics: BossMechanic[];
  /** "second form" when the fight is a later form of the boss (Judas), folded into the base boss by the importer. */
  form?: string | null;
}

export interface BossDef {
  id: string;
  name: string | null;
  nameFrom: string | null;
  family: string | null;
  grade: string | null;
  picture: string | null;
  collectionIds: string[];
  hiddenUntilUnlocked: boolean;
  description: string | null;
  /** Later forms folded into this boss, with their own picture. */
  forms?: { id: string; label: string; picture: string | null }[];
}

export interface BossRecommendedTeam {
  id: string;
  phase: number;
  bossId: string;
  season: number;
  /** The game's own character ids (char_base ids, e.g. "1039"); see gameIdToCharacter. */
  members: string[];
  name: string;
  text: string;
}

export interface BossData {
  description: string;
  source: string;
  counts: Record<string, unknown>;
  bosses: BossDef[];
  encounters: BossFight[];
  penalties: unknown[];
  strategies: Record<string, { phase: number; title: string; text: string }[]>;
  recommendedTeams: BossRecommendedTeam[];
  notes: string[];
}

export const bossData = bossesJson as unknown as BossData;

/** One boss in one season and mode: what the picker lists. */
export interface BossEntry {
  id: string;
  bossId: string;
  /** English name, or "Boss <model id>" when the rip has none. */
  name: string;
  named: boolean;
  picture: string | null;
  mode: BossMode;
  season: number;
  /** 2 = second half of a Sortie season. */
  half: number | null;
  /** The game's recommended attributes for these fights, phase 1 first, no repeats. */
  attributes: AttributeId[];
  /** Attribute per phase, for the label "Instinct, then Justice". */
  phases: { phase: number | null; attribute: AttributeId; fightId: string }[];
  fights: BossFight[];
  /** Mechanic lines of these fights (deduplicated). */
  mechanics: BossMechanic[];
  /** Mechanic lines of the same boss in OTHER fights (shown for Sortie, which has none of its own): a different season may differ. */
  relatedMechanics: { label: string; lines: BossMechanic[] }[];
  /** The game's own recommended teams for this fight (Season 5 Herald of Judgment only). */
  recommendedTeams: BossRecommendedTeam[];
  /** Boss lore text from the Chaos collection. */
  description: string | null;
  /** "second form" when these fights are a later form of the boss. */
  form: string | null;
}

/** Labels as the game shows them (the owner's screens, 2026-11-22). "sortie" rows = Full-Scale Offensive: an inference from the 3-boss layout. */
export const MODE_LABEL: Record<BossMode, string> = { chaos: 'Chaos', sortie: 'Full-Scale Offensive', rift: 'The Great Rift' };
const MODE_ORDER: Record<BossMode, number> = { chaos: 0, sortie: 1, rift: 2 };

/** The newest season (disaster_s05 -> 5), from the same data the Relics page uses. */
export function liveSeasonNumber(): number {
  const m = /(\d+)$/.exec(relicData.meta.liveSeason);
  return m ? Number(m[1]) : 0;
}

export function seasonName(season: number): string | null {
  return relicData.meta.seasonNames[`ds${String(season).padStart(2, '0')}`] ?? null;
}

/** The Chaos world a season is played in ("Celestial Bulwark" for season 5), from the game tables. */
export function chaosWorldName(season: number): string | null {
  const id = relicData.meta.seasonWorlds?.[`disaster_s${String(season).padStart(2, '0')}`];
  return (id && relicData.meta.chaosNames?.[id]) || null;
}

/** The option text of a Chaos world choice, the same on Teams and Relics: "Celestial Bulwark (season 5, current)". */
export function chaosWorldOptionLabel(season: number, live: number = liveSeasonNumber()): string {
  const name = chaosWorldName(season);
  return name ? `${name} (season ${season}${season === live ? ', current' : ''})` : `Season ${season}${season === live ? ' (current)' : ''}`;
}

/** The season number a Chaos world id belongs to ("chaos_05" -> 5), or null when the data does not say. */
export function seasonOfChaosWorld(worldId: string): number | null {
  for (const [key, id] of Object.entries(relicData.meta.seasonWorlds ?? {})) {
    if (id === worldId) {
      const m = /(\d+)$/.exec(key);
      return m ? Number(m[1]) : null;
    }
  }
  return null;
}

/** The option text for a Chaos world id: with its season when it has one, else just the name. */
export function chaosWorldIdLabel(worldId: string): string {
  const season = seasonOfChaosWorld(worldId);
  return season === null ? (relicData.meta.chaosNames?.[worldId] ?? worldId) : chaosWorldOptionLabel(season);
}

/** "Chaos: Celestial Bulwark" for a Chaos fight (the world, not the season number); Full-Scale Offensive and Great Rift keep their season. */
export function entryLabel(e: Pick<BossEntry, 'mode' | 'season' | 'half'>): string {
  const world = e.mode === 'chaos' ? chaosWorldName(e.season) : null;
  if (world) return `Chaos: ${world}`;
  return `${MODE_LABEL[e.mode]} season ${e.season}${e.half === 2 ? ', second half' : ''}`;
}

const sameLine = (a: BossMechanic, b: BossMechanic) => a.title === b.title && a.text === b.text;
const addLines = (into: BossMechanic[], lines: BossMechanic[]) => {
  for (const l of lines) if (!into.some((x) => sameLine(x, l))) into.push(l);
};

/**
 * Every (boss, season, mode) with a season fight, newest season first with the live season on top; within a season Chaos, Sortie,
 * Great Rift; within those by the game's fight order. Test and story fights have no season and are left out.
 */
export function bossEntries(data: BossData = bossData, live: number = liveSeasonNumber()): BossEntry[] {
  const defs = new Map(data.bosses.map((b) => [b.id, b]));
  const byKey = new Map<string, BossFight[]>();
  for (const f of data.encounters) {
    if (f.mode === 'other' || f.season === null) continue;
    const key = `${f.mode}:${f.season}:${f.half ?? 1}:${f.model}`;
    byKey.set(key, [...(byKey.get(key) ?? []), f]);
  }
  const entries: BossEntry[] = [];
  for (const [key, fights] of byKey) {
    const first = fights[0];
    const def = defs.get(first.model);
    const sorted = [...fights].sort((a, b) => (a.phase ?? 0) - (b.phase ?? 0) || Number(a.id) - Number(b.id));
    // Fights with a known phase (the ranking and Rift pages) give the phases; the endless variants of the same boss repeat them.
    const phased = sorted.some((f) => f.phase !== null) ? sorted.filter((f) => f.phase !== null) : sorted;
    const phases = phased
      .flatMap((f) => f.attributes.map((attribute) => ({ phase: f.phase, attribute, fightId: f.id })))
      .filter((p, i, all) => all.findIndex((q) => q.phase === p.phase && q.attribute === p.attribute) === i);
    const attributes = [...new Set(sorted.flatMap((f) => f.attributes))];
    const mechanics: BossMechanic[] = [];
    for (const f of sorted) addLines(mechanics, f.mechanics);
    const related: BossEntry['relatedMechanics'] = [];
    if (!mechanics.length) {
      // Same boss, other fights (newest first): shown labelled as another season's lines.
      const others = data.encounters.filter((f) => f.model === first.model && f.mechanics.length && f.season !== null).sort((a, b) => (b.season ?? 0) - (a.season ?? 0) || Number(a.id) - Number(b.id));
      const seen = new Set<string>();
      for (const f of others) {
        const label = entryLabel({ mode: f.mode as BossMode, season: f.season!, half: f.half });
        if (seen.has(label)) continue;
        seen.add(label);
        const lines: BossMechanic[] = [];
        for (const g of others.filter((o) => entryLabel({ mode: o.mode as BossMode, season: o.season!, half: o.half }) === label)) addLines(lines, g.mechanics);
        related.push({ label, lines });
      }
    }
    entries.push({
      id: key,
      bossId: first.model,
      name: def?.name ?? `Boss ${first.model}`,
      named: !!def?.name,
      picture: (first.form && def?.forms?.find((x) => x.label === first.form)?.picture) || (def?.picture ?? null),
      form: first.form ?? null,
      mode: first.mode as BossMode,
      season: first.season!,
      half: first.half,
      attributes,
      phases,
      fights: sorted,
      mechanics,
      relatedMechanics: related,
      recommendedTeams: data.recommendedTeams.filter((t) => t.bossId === first.model && t.season === first.season && first.mode === 'chaos'),
      description: def?.description ?? null,
    });
  }
  const rank = (e: BossEntry) => (e.season === live ? 1000 : 0) + e.season;
  return entries.sort((a, b) => rank(b) - rank(a) || MODE_ORDER[a.mode] - MODE_ORDER[b.mode] || (a.half ?? 1) - (b.half ?? 1) || Number(a.fights[0].id) - Number(b.fights[0].id));
}

export interface BossFilter {
  mode?: BossMode | null;
  season?: number | null;
  text?: string;
}

export function filterBossEntries(entries: BossEntry[], f: BossFilter): BossEntry[] {
  const q = (f.text ?? '').trim().toLowerCase();
  return entries.filter((e) => (!f.mode || e.mode === f.mode) && (!f.season || e.season === f.season) && (!q || e.name.toLowerCase().includes(q)));
}

/** Seasons present in the entries, newest first (live first). */
export function bossSeasons(entries: BossEntry[]): number[] {
  return [...new Set(entries.map((e) => e.season))].sort((a, b) => b - a);
}

/** "Instinct, then Justice" style summary of an entry's phases (attribute names come from the caller). */
export function phaseSummary(e: BossEntry, name: (a: AttributeId) => string): string {
  if (!e.phases.length) return 'No weakness in the game files';
  if (e.attributes.length === 1) return name(e.attributes[0]);
  return e.phases.map((p) => `${name(p.attribute)}${p.phase ? ` (phase ${p.phase})` : ''}`).join(', ');
}

/** The game's char_base id (e.g. 1039, 30115) to an app character id; null when the app does not have that character. */
export function gameIdToCharacter(gameId: string, characters: Record<string, { gameId?: number | null }>): string | null {
  for (const [id, a] of Object.entries(characters)) if (String(a.gameId) === String(gameId)) return id;
  return null;
}

/** A team saved for a boss entry (Settings.bossTeams). */
export interface SavedBossTeam {
  id: string;
  members: string[];
  savedAt: string;
  /** Optional preset name the player gave the team (Q33). */
  name?: string;
}

export const MAX_SAVED_PER_BOSS = 6;
const teamKey = (members: string[]) => [...members].sort().join('+');

/** Saves a team for a boss entry: the same members are not saved twice, the newest stay when over the limit. */
export function saveBossTeam(all: Record<string, SavedBossTeam[]> | undefined, entryId: string, members: string[], now: string, name?: string): Record<string, SavedBossTeam[]> {
  const list = all?.[entryId] ?? [];
  // The same members are not saved twice; saving them again makes that saved team the newest (the one that fills empty slots).
  const same = list.find((t) => teamKey(t.members) === teamKey(members));
  if (same) return { ...(all ?? {}), [entryId]: [{ ...same, savedAt: now }, ...list.filter((t) => t !== same)] };
  const cleanName = name?.trim().slice(0, 60);
  const next = [{ id: `${entryId}#${now}`, members: [...members], savedAt: now, ...(cleanName ? { name: cleanName } : {}) }, ...list].slice(0, MAX_SAVED_PER_BOSS);
  return { ...(all ?? {}), [entryId]: next };
}

export function removeBossTeam(all: Record<string, SavedBossTeam[]> | undefined, entryId: string, teamId: string): Record<string, SavedBossTeam[]> {
  const rest = { ...(all ?? {}) };
  const list = (rest[entryId] ?? []).filter((t) => t.id !== teamId);
  if (list.length) rest[entryId] = list;
  else delete rest[entryId];
  return rest;
}

/** Names (or, with an empty name, un-names) a saved team; the members and order are unchanged. */
export function renameBossTeam(all: Record<string, SavedBossTeam[]> | undefined, entryId: string, teamId: string, name: string): Record<string, SavedBossTeam[]> {
  const list = all?.[entryId];
  if (!list?.some((t) => t.id === teamId)) return all ?? {};
  const clean = name.trim().slice(0, 60);
  return { ...(all ?? {}), [entryId]: list.map((t) => (t.id !== teamId ? t : (({ name: _n, ...rest }) => (clean ? { ...rest, name: clean } : rest))(t))) };
}
