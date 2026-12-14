import type { ConditionalState, ConstraintResult, EvaluatorFormulas, ObjectiveConfig, StatConstraint } from '../calc/objectives';
import type { FinalStats, PreparedCharacter } from '../calc/stats';
import type { SetDef, SlotId, StatId } from '../types';

/** Variable-main-stat slots first: they discriminate builds the most, so bounds tighten early. */
export const SEARCH_ORDER: SlotId[] = ['ideal', 'desire', 'imagination', 'shock', 'suppression', 'denial'];

export interface CandidateItem {
  id: string;
  slot: SlotId;
  setId: string;
  mainStat: StatId;
  /** Stat vector in STAT_IDS order (main stat + sub-stats). */
  vec: number[];
}

/** One acceptable set combination: the named sets, plus `flexPairs` 2-piece set effects from any set. */
export interface SetOptionRequirement {
  label: string;
  sets: { setId: string; pieces: number }[];
  /** Further 2-piece set effects of any set ("+ any 2pc"). */
  flexPairs?: number;
}

/**
 * 'options': every build must meet one of the options (see setRules.ts). Unless allowBroken is true,
 * every piece must also count toward a set effect (no broken / rainbow pieces).
 */
/**
 * 'any': no set is required. `noBroken: true` (the Optimizer sets it when the player picks Any sets, 2026-11-22: Owen's 4/1/1 build) still keeps every piece
 * counting toward a set effect (4+2 or 2+2+2); without it any combination is allowed, broken pieces included (older saved settings).
 */
export type SetRequirement = { mode: 'any'; noBroken?: boolean } | { mode: 'options'; options: SetOptionRequirement[]; allowBroken?: boolean };

export interface SearchRequest {
  requestId: string;
  prepared: PreparedCharacter;
  formulas: EvaluatorFormulas;
  objective: ObjectiveConfig;
  sets: SetDef[];
  candidates: CandidateItem[];
  /** Slots that may be left empty (used when the player owns no eligible fragment for that slot). */
  emptySlotsAllowed: SlotId[];
  constraints: StatConstraint[];
  /** When true, constraints become penalties ("show the closest builds") instead of hard filters. */
  softConstraints: boolean;
  setRequirement: SetRequirement;
  topN: number;
  /** 0 = off. Otherwise each result must differ from every better result in at least this many slots. */
  diversityMinDiff: number;
  limits: { timeMs: number; maxNodes: number };
  useDominance: boolean;
  /** 0 = no cap. A cap keeps only the best N pieces per slot by a heuristic; results are then NOT proven optimal. */
  maxCandidatesPerSlot: number;
}

export interface BuildResult {
  itemIds: Partial<Record<SlotId, string>>;
  score: number;
  finals: FinalStats;
  sets: { setId: string; count: number; multiplicity: number }[];
  constraints: ConstraintResult;
  conditional: ConditionalState;
}

export type SearchStatus = 'complete' | 'time-limit' | 'node-limit' | 'cancelled' | 'infeasible';

export interface SearchReport {
  requestId: string;
  status: SearchStatus;
  /** True only when the search finished with exact pruning: results are the true top-N under the model. */
  proven: boolean;
  results: BuildResult[];
  nodes: number;
  leaves: number;
  prunedByBound: number;
  prunedByFeasibility: number;
  elapsedMs: number;
  candidates: Record<SlotId, { input: number; afterFilters: number }>;
  combinations: number;
  notes: string[];
  /** Fragments left out because enough others are at least as good in every stat that matters (cannot change the top results). */
  skippedBySlot?: Partial<Record<SlotId, number>>;
  /** Slots with no eligible fragment (left empty in every result). */
  emptySlots?: SlotId[];
}

export interface SearchProgress {
  requestId: string;
  fraction: number;
  nodes: number;
  elapsedMs: number;
  bestScore: number | null;
  /** This search's N-th best score once it has N results (used to share pruning between threads). */
  cutoff?: number | null;
  found: number;
}
