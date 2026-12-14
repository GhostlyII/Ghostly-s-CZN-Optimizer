import type { GameData } from '../gameData';
import type { AttributeId } from '../types';
import { bossEntries, type BossEntry } from './bosses';
import { disjointRow, mainDps, memberRoles, teamOptions, type MemberRole, type TeamOption, type TeamQuery, type Weakness } from './recommend';

/**
 * Teams by game mode (the owner, 2026-11-22). Labels as the game shows them. Display and input only: nothing here scores a piece or a build.
 *
 * Full-Scale Offensive = the boss tables' "Sortie" rows (Korean developer text 총력전). INFERENCE, from the layout: the game's
 * Full-Scale Offensive screen shows 3 bosses with one team each, and the owner's screen of 2026-11-22 (Suppressed Servant, Aavarck,
 * Woman Within the Fog) is exactly the tables' Season 5 second-half set.
 *
 * Every boss mode: each team is locked to its boss or section, and a character can be in only one team (the owner, 2026-11-22).
 */
export type TeamsMode = 'chaos' | 'fso' | 'rift';
export const TEAMS_MODE_LABEL: Record<TeamsMode, string> = { chaos: 'Chaos', fso: 'Full-Scale Offensive', rift: 'The Great Rift' };
/** Slots per team in every mode (the game's teams have 3 combatants). */
export const TEAM_SIZE = 3;

export interface FsoGroup {
  key: string;
  season: number;
  half: number | null;
  label: string;
  bosses: BossEntry[];
}

/** The live Full-Scale Offensive, as seen on the owner's game screen on 2026-11-22 (41 days left then). */
export const FSO_LIVE = { season: 5, half: 2, seenOn: '2026-11-22' };

/** Full-Scale Offensive rotations from the boss tables, newest first; each has the bosses fought side by side. */
export function fsoGroups(entries: BossEntry[] = bossEntries()): FsoGroup[] {
  const map = new Map<string, FsoGroup>();
  for (const e of entries) {
    if (e.mode !== 'sortie') continue;
    const key = `${e.season}:${e.half ?? 1}`;
    const g = map.get(key) ?? { key, season: e.season, half: e.half, label: `Season ${e.season}${e.half === 2 ? ', second half' : e.half === 1 ? ', first half' : ''}`, bosses: [] };
    g.bosses.push(e);
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.season - a.season || (b.half ?? 1) - (a.half ?? 1));
}

export function liveFsoGroup(groups: FsoGroup[] = fsoGroups()): FsoGroup | null {
  return groups.find((g) => g.season === FSO_LIVE.season && (g.half ?? 1) === FSO_LIVE.half) ?? groups[0] ?? null;
}

export interface RiftAmplify {
  attribute: AttributeId;
  percent: number;
}

/** The live Great Rift boss, typed in from the owner's game screens of 2026-11-22 (Merit Battle). Nothing here comes from the tables. */
export const RIFT_LIVE = {
  seenOn: '2026-11-22',
  bossName: 'Herald of Judgment',
  /** The boss's face and the game's own recommended teams come from the tables' entry of the same boss. */
  bossModel: '3000532',
  amplify: [
    { attribute: 'instinct', percent: 50 },
    { attribute: 'justice', percent: 30 },
  ] as RiftAmplify[],
  rules: [
    'Increase Damage Amount of Instinct Combatants by 50%.',
    'Increase Damage Amount of Justice Combatants by 30%.',
    'When a Bind card is stacked, increase Damage Amount of cards by 1% (max 30 stacks).',
    'When a card with a Cost increased above its base Cost is activated, 3 Safeguard to the Boss Monster (excluding Status Ailment Cards).',
    'Combat Score is based on the Damage Amount; past a certain threshold of damage the score you receive is gradually reduced.',
  ],
  turns: { vanguard: 10, rearguard: 5, carryOverMax: 3 },
  tips: ['Instinct combatants gain the most (+50%), then Justice (+30%).', 'Avoid raising card costs: each such card gives the boss 3 Safeguard.', 'Bind cards stacked raise card damage, up to +30%.'],
};

export type RiftSection = 'vanguard' | 'rearguard';
export const RIFT_SECTION_LABEL: Record<RiftSection, string> = { vanguard: 'Vanguard', rearguard: 'Rearguard' };

/** Characters that appear in more than one team (the game does not allow it). */
export function repeatedMembers(teams: (string | null)[][]): string[] {
  const seen = new Map<string, number>();
  for (const t of teams) for (const id of new Set(t.filter((x): x is string => !!x))) seen.set(id, (seen.get(id) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
}

export interface BaseQuery extends Pick<TeamQuery, 'owned'> {
  /** 1-2 characters that must be in the suggested teams (each in one team: nobody is in two). */
  include?: string[];
  /** keep[c]: characters already in column c's team; its suggestion must contain them (a full team is left alone). */
  keep?: string[][];
}
const query = (q: BaseQuery, w: Weakness, need: string[] = []): TeamQuery => ({
  owned: need.length ? new Set([...q.owned, ...need]) : q.owned,
  value: () => 0,
  count: 1,
  noShared: true,
  weaknesses: [w],
  ...(need.length ? { include: need } : {}),
});

/**
 * One team per column with no character twice (the same search the Chaos teams use, without builds: the owner, 2026-11-22, a character
 * is viable whatever its pieces). `taken` are characters already placed by hand.
 *
 * With `include`, each included character goes into one team (nobody is in two): every way of giving them to columns is tried and the one
 * that places the most of them wins, then the most filled columns, then the best total. With `keep`, a column's team must contain the
 * characters already in it. Neither given = the plain search, unchanged.
 */
export function suggestColumns(gd: GameData, q: BaseQuery, weaknesses: Weakness[], taken: ReadonlySet<string> = new Set()): (TeamOption | null)[] {
  const keep = weaknesses.map((_, c) => q.keep?.[c] ?? []);
  const inc = [...new Set(q.include ?? [])].slice(0, 2);
  if (!inc.length && !keep.some((k) => k.length)) {
    const cols = weaknesses.map((w) => teamOptions(gd, query(q, w), w).filter((o) => o.members.length <= TEAM_SIZE));
    return disjointRow(cols, taken).row;
  }
  const keepAll = new Set(keep.flat());
  const pending = inc.filter((id) => !keepAll.has(id));
  const free = new Set([...taken].filter((id) => !keepAll.has(id)));
  const memo = new Map<string, TeamOption[]>();
  const optsFor = (c: number, extra: string[]): TeamOption[] => {
    if (keep[c].length >= TEAM_SIZE) return [];
    const need = [...keep[c], ...extra];
    const k = `${c}|${need.join()}`;
    const hit = memo.get(k);
    if (hit) return hit;
    const w = weaknesses[c];
    const out = teamOptions(gd, query(q, w, need), w).filter(
      (o) => o.members.length <= TEAM_SIZE && need.every((id) => o.members.includes(id)) && !o.members.some((m) => keepAll.has(m) && !keep[c].includes(m)),
    );
    memo.set(k, out);
    return out;
  };
  const found: { row: (TeamOption | null)[]; score: [number, number, number] }[] = [];
  const assign = (i: number, at: string[][]) => {
    if (i < pending.length) {
      for (let c = 0; c < weaknesses.length; c++) {
        if (keep[c].length >= TEAM_SIZE) continue;
        assign(i + 1, at.map((x, j) => (j === c ? [...x, pending[i]] : x)));
      }
      return;
    }
    const { row } = disjointRow(weaknesses.map((_, c) => optsFor(c, at[c])), free);
    const covered = pending.filter((id) => row.some((t) => t?.members.includes(id))).length;
    const score: [number, number, number] = [covered, row.filter(Boolean).length, row.reduce((s, t) => s + (t?.score ?? 0), 0)];
    const top = found[0];
    const better = !top || score[0] > top.score[0] || (score[0] === top.score[0] && (score[1] > top.score[1] || (score[1] === top.score[1] && score[2] > top.score[2])));
    if (better) found[0] = { row, score };
  };
  assign(0, weaknesses.map(() => []));
  return found[0]?.row ?? weaknesses.map(() => null);
}

/** Which `include` characters a suggested row does not contain anywhere (the screen says so instead of hiding it). */
export function missingIncluded(row: (TeamOption | null)[], include: readonly string[]): string[] {
  return include.filter((id) => !row.some((t) => t?.members.includes(id)));
}

/**
 * "Suggest new team" for one team of a planner: re-rolls its unlocked slots. The team keeps its locked characters; the others come from
 * the next best team that contains them, shares nobody with the other teams (`taken`) and differs from the team now shown. `cursor` is the
 * press count for this team; past the last option it starts again from the best (`wrapped`). null = no team is possible under these locks.
 */
export function nextTeamFor(
  gd: GameData,
  q: Pick<BaseQuery, 'owned' | 'include'>,
  w: Weakness,
  current: (string | null)[],
  locked: boolean[],
  taken: ReadonlySet<string>,
  cursor: number,
): { slots: (string | null)[]; wrapped: boolean; next: number } | null {
  const keep = current.filter((id, i): id is string => !!id && !!locked[i]);
  const present = (q.include ?? []).filter((id) => current.includes(id));
  const need = [...new Set([...keep, ...present])].slice(0, TEAM_SIZE);
  const nowKey = [...current.filter((x): x is string => !!x)].sort().join('+');
  const pool = teamOptions(gd, query(q, w, need), w).filter(
    (o) => o.members.length <= TEAM_SIZE && need.every((id) => o.members.includes(id)) && !o.members.some((m) => !need.includes(m) && taken.has(m)),
  );
  const keyOf = (o: TeamOption) => [...o.members].sort().join('+');
  if (!pool.length || (pool.length === 1 && keyOf(pool[0]) === nowKey)) return null;
  // The list stays the same between presses; the team already shown is skipped, so each press gives the next one.
  let at = cursor;
  if (keyOf(pool[at % pool.length]) === nowKey) at++;
  const pick = pool[at % pool.length];
  const slots = current.map((id, i) => (locked[i] && id ? id : null));
  const have = new Set(slots.filter(Boolean));
  const rest = pick.members.filter((m) => !have.has(m));
  slots.forEach((id, i) => {
    if (!id) slots[i] = rest.shift() ?? null;
  });
  // The note is for the press that returns to the best team, not for every press after it.
  return { slots, wrapped: cursor > 0 && cursor % pool.length === 0, next: at + 1 };
}

/** Full-Scale Offensive: one team per boss, each for that boss's recommended attribute (phase 1). */
export function suggestFso(gd: GameData, q: BaseQuery, bosses: BossEntry[], taken?: ReadonlySet<string>): (TeamOption | null)[] {
  return suggestColumns(gd, q, bosses.map((b) => (b.attributes[0] ?? 'all') as Weakness), taken);
}

/** The Great Rift: Vanguard for the larger amplify (Instinct), Rearguard for the next (Justice). */
export function suggestRift(gd: GameData, q: BaseQuery, taken?: ReadonlySet<string>): (TeamOption | null)[] {
  const order = [...RIFT_LIVE.amplify].sort((a, b) => b.percent - a.percent).map((a) => a.attribute as Weakness);
  return suggestColumns(gd, q, [order[0] ?? 'all', order[1] ?? order[0] ?? 'all'], taken);
}

/** Role tags for a hand-built team (the first damage dealer leads). */
export function slotRoles(gd: GameData, members: string[], w: Weakness): MemberRole[] {
  if (!members.length) return [];
  const main = mainDps(gd, members, w, () => 0) ?? members[0];
  return memberRoles(gd, members, main, [main]);
}
