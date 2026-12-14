import { create } from 'zustand';
import type { AccountPlan } from '../domain/optimizer/account';
import type { PoolResult } from '../domain/optimizer/prepare';
import type { SearchReport } from '../domain/optimizer/types';

export interface StoredRun {
  report: SearchReport;
  /** True when no build met the targets and these are the closest builds instead. */
  closest: boolean;
  pool: Pick<PoolResult, 'excluded' | 'perSlot' | 'emptySlots'>;
  ranAt: string;
  /** Partner the builds were scored with: undefined = the equipped one, null = none, else an owned partner instance id. */
  partnerInstanceId?: string | null;
  /** The settings this run used (to tell when the results are out of date). */
  cfgKey?: string;
  /** Why no build has the required set effects, one line per option (only when there were no results). */
  setExplain?: string[];
  /** The result count this run asked for (the stored copy keeps only the best LAST_RUN_RESULTS). Older saves have none. */
  topN?: number;
  /** True when this run was kept from an earlier session (browser storage), not run in this one. */
  restored?: boolean;
}

export interface TeamRun {
  characterIds: string[];
  plan: AccountPlan;
  builds: Record<string, { itemIds: Partial<Record<string, string>>; score: number; rank: number; best: number }>;
  ranAt: string;
  mode: 'exact' | 'greedy';
  /** Characters left without a build because none meets their own settings (sets, targets), with the reason. */
  notes?: string[];
}

/**
 * Last optimizer run per character, kept per account profile in browser storage (the owner 2026-11-20, item 9:
 * a convenience, not account data: never in exports or backups, lost with the browser data). Team runs stay
 * session-only. A kept run is shown as out of date whenever settings, account or game data changed since.
 */
export const LAST_RUNS_PREFIX = 'czno.lastRuns.v1.';
/** Results kept per character (the list shows the best first). */
export const LAST_RUN_RESULTS = 10;
/** Upper size of one profile's stored runs; the oldest runs are dropped beyond it. */
export const LAST_RUNS_MAX_CHARS = 1_500_000;

let storageKey: string | null = null;

function readStored(key: string): Record<string, StoredRun> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { runs?: Record<string, StoredRun> };
    const runs = parsed && typeof parsed === 'object' && parsed.runs && typeof parsed.runs === 'object' ? parsed.runs : {};
    const ok: Record<string, StoredRun> = {};
    for (const [id, r] of Object.entries(runs)) {
      if (r && typeof r === 'object' && r.report && Array.isArray(r.report.results) && typeof r.ranAt === 'string') ok[id] = { ...r, restored: true };
    }
    return ok;
  } catch {
    return {};
  }
}

/** Slim, size-capped copy for storage: best results only, newest runs kept first. */
export function storableRuns(runs: Record<string, StoredRun>, maxChars = LAST_RUNS_MAX_CHARS): Record<string, StoredRun> {
  const entries = Object.entries(runs)
    .map(([id, r]) => {
      const { restored: _r, ...rest } = r;
      return [id, { ...rest, report: { ...r.report, results: r.report.results.slice(0, LAST_RUN_RESULTS) } }] as [string, StoredRun];
    })
    .sort((a, b) => b[1].ranAt.localeCompare(a[1].ranAt));
  const out: Record<string, StoredRun> = {};
  let size = 0;
  for (const [id, r] of entries) {
    const n = JSON.stringify(r).length;
    if (size + n > maxChars) continue;
    out[id] = r;
    size += n;
  }
  return out;
}

function writeStored(runs: Record<string, StoredRun>): void {
  if (!storageKey) return;
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey, JSON.stringify({ runs: storableRuns(runs) }));
  } catch {
    // Full or blocked storage: the runs stay for this session only.
  }
}

interface ResultsStore {
  byCharacter: Record<string, StoredRun>;
  team: TeamRun | null;
  setRun(characterId: string, run: StoredRun): void;
  setTeam(run: TeamRun | null): void;
}

export const useResults = create<ResultsStore>((set, get) => ({
  byCharacter: {},
  team: null,
  setRun(characterId, run) {
    const byCharacter = { ...get().byCharacter, [characterId]: run };
    set({ byCharacter });
    writeStored(byCharacter);
  },
  setTeam(run) {
    set({ team: run });
  },
}));

/**
 * Starts keeping last runs for the open account profile and shows the kept ones. Runs made in this
 * session before this call win over kept ones. Call once at startup (the page reloads on a profile switch).
 */
export function initLastRuns(profileId: string): void {
  storageKey = LAST_RUNS_PREFIX + (profileId || 'default');
  const kept = readStored(storageKey);
  const session = useResults.getState().byCharacter;
  const byCharacter = { ...kept, ...session };
  useResults.setState({ byCharacter });
  if (Object.keys(session).length) writeStored(byCharacter);
}

/** Removes the kept runs of a deleted profile (browser storage only). */
export function forgetLastRuns(profileId: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LAST_RUNS_PREFIX + (profileId || 'default'));
  } catch {
    // ignore
  }
}

/** Test hook: stop keeping runs and clear the session store. */
export function resetLastRunsForTests(): void {
  storageKey = null;
  useResults.setState({ byCharacter: {}, team: null });
}
