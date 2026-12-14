import { TEAM_SIZE } from './modes';

/**
 * Plans for Full-Scale Offensive and The Great Rift (the owner, 2026-11-27, Q33): one row of slots per boss or section.
 * They are saved in the account data (Settings.modePlans). Until 5.0.121 they lived only in browser storage under
 * LEGACY_PLAN_KEY; that value is still read as a fallback and copied into the account once.
 */
export type Plan = (string | null)[][];
export type ModePlans = Record<string, Plan>;

export const LEGACY_PLAN_KEY = 'czno.teamsPlan.v1';

export const emptyPlan = (teams: number): Plan => Array.from({ length: teams }, () => Array<string | null>(TEAM_SIZE).fill(null));

/** Plan keys the planner writes: "fso:<season>:<half>" and "rift:live". Anything else in browser storage is ignored. */
const KEY_OK = /^(fso:[\w:-]+|rift:[\w:-]+)$/;

function cleanPlan(p: unknown): Plan | null {
  if (!Array.isArray(p) || p.length === 0 || p.length > 6) return null;
  const out: Plan = [];
  for (const row of p) {
    if (!Array.isArray(row) || row.length > 6) return null;
    out.push(row.map((x) => (typeof x === 'string' && x ? x : null)));
  }
  return out;
}

/** The old browser-storage plans, only the entries with the right shape (never throws). */
export function readLegacyPlans(storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): ModePlans {
  try {
    const v = JSON.parse(storage?.getItem(LEGACY_PLAN_KEY) ?? '{}') as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: ModePlans = {};
    for (const [k, p] of Object.entries(v)) {
      const plan = cleanPlan(p);
      if (plan && KEY_OK.test(k)) out[k] = plan;
    }
    return out;
  } catch {
    return {};
  }
}

/** What the planner shows: the account's plans, with old browser-storage plans filling any key the account does not have. */
export function effectivePlans(saved: ModePlans | undefined, legacy: ModePlans): ModePlans {
  return { ...legacy, ...(saved ?? {}) };
}

/** The plans to save once so the old browser-storage plan is not lost, or null when the account already has every key. */
export function legacyToMigrate(saved: ModePlans | undefined, legacy: ModePlans): ModePlans | null {
  const add = Object.keys(legacy).filter((k) => !(saved && k in saved));
  if (!add.length) return null;
  return { ...(saved ?? {}), ...Object.fromEntries(add.map((k) => [k, legacy[k]])) };
}

/** A saved plan of the right shape, or an empty one (older or broken data never breaks the page). */
export function validPlan(p: Plan | undefined, teams: number, known: (id: string) => boolean): Plan {
  const out = emptyPlan(teams);
  if (!Array.isArray(p)) return out;
  const used = new Set<string>();
  out.forEach((row, t) =>
    row.forEach((_, s) => {
      const id = p[t]?.[s];
      if (typeof id === 'string' && known(id) && !used.has(id)) {
        row[s] = id;
        used.add(id);
      }
    }),
  );
  return out;
}

export interface SlotRef {
  team: number;
  slot: number;
}

/** Dragging one placed character onto another slot of the same plan: the two swap (an empty target is a plain move). */
export function swapSlots(plan: Plan, a: SlotRef, b: SlotRef): Plan {
  const next = plan.map((r) => [...r]);
  if (next[a.team]?.[a.slot] === undefined || next[b.team]?.[b.slot] === undefined) return plan;
  const x = next[a.team][a.slot];
  next[a.team][a.slot] = next[b.team][b.slot];
  next[b.team][b.slot] = x;
  return next;
}

/**
 * Copies a team into one team of a plan. The target team is replaced; a character already in another team of the plan moves here
 * (nobody is ever in two teams). A team with more characters than a slot row holds is refused, never trimmed.
 */
export function copyTeamIntoPlan(plan: Plan, team: number, members: string[]): { ok: true; plan: Plan; moved: string[] } | { ok: false; error: string } {
  const ids = [...new Set(members)];
  if (ids.length > TEAM_SIZE) return { ok: false, error: `This team has ${ids.length} characters; a team here holds ${TEAM_SIZE}. Nothing was copied.` };
  if (!ids.length) return { ok: false, error: 'This team is empty. Nothing was copied.' };
  if (!plan[team]) return { ok: false, error: 'That team does not exist in this mode.' };
  const moved = plan.flatMap((row, t) => (t === team ? [] : row.filter((x): x is string => !!x && ids.includes(x))));
  const next = plan.map((row, t) => (t === team ? Array<string | null>(TEAM_SIZE).fill(null) : row.map((x) => (x && ids.includes(x) ? null : x))));
  ids.forEach((id, s) => (next[team][s] = id));
  return { ok: true, plan: next, moved };
}
