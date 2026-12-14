/**
 * Display helpers for the Dashboard, the Characters list and the Fragment Analysis (page suggestions, Phase 1 remainder, 2026-11-23).
 * Everything here only reads and words existing numbers: nothing changes a score, grade, search result or saved build.
 */
import type { AccountDocument } from '../../persistence/schema';
import type { GameData } from '../gameData';
import { ATTRIBUTE_IDS, type Fragment } from '../types';
import { guideLeads, recency } from '../teams/recommend';
import { computeBuildStats } from './stats';
import { characterSetup } from './accountRanks';
import { checkConstraints } from './objectives';
import { enabledConstraints, type StatLayer } from '../optimizer/prepare';
import type { BuildRank } from './buildRank';
import { nextStep } from './gradeGoals';
import type { PieceAssessment } from './assessment';

/** DB1: one short line for a Best-built card, for example "5 more useful rolls to SSS". Reuses the Goals page's next step. */
export function shortNextStep(r: BuildRank): string {
  if (r.pieces === 0) return 'Equip pieces first';
  const n = nextStep(r);
  if (!n) return 'Fully built';
  if (n.goals.length && n.gap <= 0) return `Meet the stat goals to reach ${n.step.label}`;
  const rolls = `${n.rolls} more useful roll${n.rolls === 1 ? '' : 's'} to ${n.step.label}`;
  return n.goals.length ? `Meet the stat goals, then ${rolls}` : rolls;
}

export interface WorthBuildingRow {
  /** The suggested character; null for a "No <Attribute> DPS owned" row when unowned characters are not included. */
  id: string | null;
  attribute: string | null;
  kind: 'dps' | 'support';
  /** One line: why this is suggested, e.g. "No Void DPS at A yet" or "No Void DPS owned". */
  reason: string;
  /** Recommended teams (gd.teams) the character appears in. */
  teams: number;
}

const GOOD_TIERS = new Set<string>(['a', 's', 'ss', 'sss', 'wtf', 'zero']);

/** Recommended teams (gd.teams) that list this character. */
export function teamAppearances(gd: GameData, characterId: string): number {
  let n = 0;
  for (const t of gd.teams) if (t.members.includes(characterId)) n++;
  return n;
}

/** A character with a damage role: a main damage dealer, or one the guides' role columns list as Sub DPS. */
export function hasDpsRole(gd: GameData, characterId: string): boolean {
  return gd.damageDealers.includes(characterId) || !!gd.supportRoles[characterId]?.includes('subdps');
}

/**
 * C2 "Worth building": for each attribute in game order, if none of your characters of that attribute with a DPS role (Main or Sub DPS)
 * has a build grade of A or higher, suggest the best DPS of that attribute: most guide teams led, then most recommended teams, then the
 * newer character. An attribute with no owned DPS gets a "No <Attribute> DPS owned" row (naming the best DPS to pull when
 * `includeUnowned` is on). Supports follow the attribute rows, ranked by recommended teams (those already at A or higher are
 * skipped), up to `limit` rows in all. `owned` is who you have; `includeUnowned` lets suggestions come from everyone.
 */
export function worthBuilding(gd: GameData, ranks: Map<string, BuildRank>, owned: ReadonlySet<string>, limit = 5, includeUnowned = false): WorthBuildingRow[] {
  const atA = (id: string) => {
    const r = ranks.get(id);
    return !!r && r.pieces > 0 && GOOD_TIERS.has(r.rank);
  };
  const best = (ids: string[], by: (id: string) => [number, number, number]) =>
    [...ids].sort((a, b) => {
      const x = by(a);
      const y = by(b);
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] || a.localeCompare(b);
    });
  const nameOf = (attr: string) => gd.attributes.find((x) => x.id === attr)?.name ?? attr;
  const dpsKey = (id: string): [number, number, number] => [guideLeads(gd, id), teamAppearances(gd, id), recency(gd, id)];
  const rows: WorthBuildingRow[] = [];
  for (const attr of ATTRIBUTE_IDS) {
    const all = gd.characters.filter((c) => c.attribute === attr && hasDpsRole(gd, c.id)).map((c) => c.id);
    const mine = all.filter((id) => owned.has(id));
    if (mine.some(atA)) continue;
    if (mine.length === 0) {
      const pick = includeUnowned ? best(all, dpsKey)[0] ?? null : null;
      rows.push({ id: pick, attribute: attr, kind: 'dps', reason: `No ${nameOf(attr)} DPS owned`, teams: pick ? teamAppearances(gd, pick) : 0 });
      continue;
    }
    const pick = best(includeUnowned ? all : mine, dpsKey)[0];
    rows.push({ id: pick, attribute: attr, kind: 'dps', reason: `No ${nameOf(attr)} DPS at A yet`, teams: teamAppearances(gd, pick) });
  }
  const supports = gd.characters
    .filter((c) => !gd.damageDealers.includes(c.id) && (includeUnowned || owned.has(c.id)) && !atA(c.id) && teamAppearances(gd, c.id) > 0)
    .map((c) => c.id);
  for (const id of best(supports, (id) => [teamAppearances(gd, id), recency(gd, id), 0])) {
    const n = teamAppearances(gd, id);
    rows.push({ id, attribute: gd.characterById[id]?.attribute ?? null, kind: 'support', reason: `In ${n} recommended team${n === 1 ? '' : 's'}`, teams: n });
  }
  return rows.slice(0, limit);
}

/** DB8: rank change against an earlier snapshot, in whole percent points (null without an earlier value). */
export function rankDelta(now: number, before: number | undefined): number | null {
  if (before === undefined || !Number.isFinite(before)) return null;
  const d = Math.floor(now) - Math.floor(before);
  return d === 0 ? null : d;
}

/** CH12: "Needs attention" sort. Higher = more attention. Owned and without a build counts most; low level and promotion (below the game's level 60 / promotion 5) a little. */
export function attentionScore(x: { owned: boolean; pieces: number; level: number | null; promotion: number | null }): number {
  if (!x.owned) return 0;
  return (x.pieces === 0 ? 4 : x.pieces < 6 ? 2 : 0) + (x.level !== null && x.level < CHARACTER_MAX_LEVEL ? 1 : 0) + (x.promotion !== null && x.promotion < CHARACTER_MAX_PROMOTION ? 1 : 0);
}
/** The app's own defaults assume level 60 (Character page: "Defaults are the level-60 values"); promotion is 0-5 (types.ts). */
export const CHARACTER_MAX_LEVEL = 60;
export const CHARACTER_MAX_PROMOTION = 5;

/** CH10: what is low about a character's level or promotion, or null. */
export function levelWarning(level: number | null, promotion: number | null): string | null {
  const parts: string[] = [];
  if (level !== null && level < CHARACTER_MAX_LEVEL) parts.push(`level ${level} of ${CHARACTER_MAX_LEVEL}`);
  if (promotion !== null && promotion < CHARACTER_MAX_PROMOTION) parts.push(`promotion ${promotion} of ${CHARACTER_MAX_PROMOTION}`);
  return parts.length ? parts.join(' and ') : null;
}

const GOAL_LABEL: Record<string, string> = { atk: 'ATK', def: 'DEF', hp: 'HP', critRate: 'Crit Chance', critDmg: 'Crit DMG', egoRecovery: 'Ego Recovery', extraDmg: 'Extra DMG', dotDmg: 'DoT DMG' };

export interface GoalBar {
  stat: string;
  label: string;
  value: number;
  /** The goal: a minimum (at least) or a maximum (at most). */
  goal: number;
  kind: 'min' | 'max';
  ok: boolean;
  optional: boolean;
  /** 0-1 progress towards the goal (1 when met). */
  fill: number;
}

/** CH8: the worn pieces' stats against each enabled stat goal of the character's build (same numbers the build rank checks). */
export function goalBars(gd: GameData, account: AccountDocument, characterId: string, layer: StatLayer = 'combat'): GoalBar[] {
  const worn = account.inventory.filter((f) => f.equippedBy === characterId);
  if (!worn.length) return [];
  const { cfg, p } = characterSetup(gd, account, characterId);
  const constraints = enabledConstraints(cfg, layer);
  if (!constraints.length) return [];
  const st = computeBuildStats(gd, p, worn);
  const check = checkConstraints(st.finals, constraints, st.screenFinals);
  return check.details.map((d) => {
    const goal = (d.min ?? d.max) as number;
    const kind: 'min' | 'max' = d.min !== undefined ? 'min' : 'max';
    const fill = d.ok ? 1 : kind === 'min' ? (goal > 0 ? Math.max(0, Math.min(1, d.value / goal)) : 0) : Math.max(0, Math.min(1, goal / Math.max(d.value, 1e-9)));
    return { stat: d.stat, label: GOAL_LABEL[d.stat] ?? d.stat, value: Math.round(d.value * 10) / 10, goal, kind, ok: d.ok, optional: !!d.optional, fill };
  });
}

/** AS5: a short chip for one assessment reason sentence; the full sentence stays as the detail. */
export function reasonChip(text: string): string {
  const t = text.trim();
  const rules: [RegExp, string][] = [
    [/main stat is not in the builds of/i, 'Main stat not in builds'],
    [/none of its sub-stats is a goal/i, 'No goal sub-stat'],
    [/only 1 goal sub-stat/i, 'Only 1 goal sub-stat'],
    [/^No character's builds use/i, 'No build uses this set'],
    [/^No build guide covers/i, 'No guide for this set yet'],
    [/stays under the .* piece of/i, 'Worn piece is better'],
    [/is too low for .*not owned/i, 'Too low for unowned characters'],
    [/^Better now than/i, 'Better than the worn piece'],
    [/^Upgrading should beat/i, 'Worth upgrading'],
    [/^Could serve/i, 'For a character not owned yet'],
    [/^Only its best rolls would beat/i, 'Only its best rolls would help'],
    [/% chance that upgrading it fully beats .*: worth upgrading/i, 'Upgrade chance is good'],
    [/% chance that upgrading it fully beats .*: not worth upgrading/i, 'Upgrade chance is low'],
    [/^Locked/i, 'Locked'],
    [/^Worn by/i, 'Worn'],
    [/^In a saved build/i, 'In a saved build'],
    [/^You tagged it "keep"/i, 'Tagged keep'],
  ];
  for (const [re, label] of rules) if (re.test(t)) return label;
  const words = t.replace(/[.]+$/, '').split(/\s+/);
  return words.length > 4 ? `${words.slice(0, 4).join(' ')}…` : words.join(' ');
}

/** AS2: pieces that look the same (set, slot, level, rarity, main stat and every sub-stat value) are one row with a count. */
export function pieceKey(f: Fragment): string {
  const subs = f.substats.map((s) => `${s.stat}:${s.value}`).sort().join(',');
  // Locked, worn and "keep"-tagged pieces never merge with plain ones: their verdicts can differ.
  return [f.setId, f.slot, f.rarity, f.level, `${f.mainStat.stat}:${f.mainStat.value}`, subs, f.locked ? 'L' : '', f.equippedBy ?? '', f.tags.includes('keep') ? 'K' : ''].join('|');
}

export interface PieceRow {
  f: Fragment;
  a: PieceAssessment;
}
export interface PieceGroup {
  key: string;
  /** The first piece stands for the group. */
  rep: PieceRow;
  items: PieceRow[];
}

/** AS2: collapse identical pieces (rows keep their order; the first of each kind carries the group). */
export function collapseIdentical(rows: PieceRow[]): PieceGroup[] {
  const out: PieceGroup[] = [];
  const at = new Map<string, PieceGroup>();
  for (const r of rows) {
    const key = pieceKey(r.f);
    const g = at.get(key);
    if (g) g.items.push(r);
    else {
      const ng = { key, rep: r, items: [r] };
      at.set(key, ng);
      out.push(ng);
    }
  }
  return out;
}

/** AS11: the list as plain text (one piece per line) for copying or saving. */
export function pieceListText(gd: GameData, rows: PieceRow[]): string {
  const lines = rows.map(({ f }) => {
    const set = gd.setById[f.setId]?.name ?? f.setId;
    const slot = gd.slotById[f.slot]?.name ?? f.slot;
    const stat = (id: string) => (gd.statById as Record<string, { label: string } | undefined>)[id]?.label ?? id;
    return `${set} | ${slot} | +${f.level} | ${stat(f.mainStat.stat)} ${f.mainStat.value} | ${f.substats.map((s) => `${stat(s.stat)} ${s.value}`).join(', ')}`;
  });
  return ['Set | Slot | Level | Main stat | Sub-stats', ...lines].join('\n');
}

/** AS10: a date is older than `days` days (or missing). */
export function olderThanDays(iso: string | null | undefined, days: number, now = Date.now()): boolean {
  if (!iso) return true;
  const t = new Date(iso).getTime();
  return !Number.isFinite(t) || now - t > days * 86400000;
}
