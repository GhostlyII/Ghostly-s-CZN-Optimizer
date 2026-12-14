import { CheckCircle2, Copy, Save, TriangleAlert, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildRank, statValueModel } from '../../domain/calc/buildRank';
import { checkConstraints, conditionalFromSets } from '../../domain/calc/objectives';
import { rollWorth } from '../../domain/calc/scoreExplain';
import { ratePiece, type RatingContext } from '../../domain/calc/pieceRating';
import { buildDifference, equipClickLine, inOutText } from '../../domain/loadouts/buildDifference';
import { buildAsText } from '../../domain/loadouts/buildText';
import { enabledConstraints } from '../../domain/optimizer/prepare';
import type { ResultRow } from '../../domain/optimizer/resultRows';
import { SLOT_IDS, type FinalStatId, type Fragment, type SlotId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { FINAL_LABEL, fmtFinal, fmtScore } from '../format';
import { useActiveProfile, useBuild, useObjective, useOptimizerConfig } from '../hooks';
import { SlotGrid } from './BuildPanel';
import { EquipDialog, SaveLoadoutDialog } from './BuildDialogs';
import { Callout, MoreMenu, SetBadge } from './common';
import { GuidedEquipDialog } from './GuidedEquip';
import { ScoreHelp } from './ScoreHelp';
import { useStatView } from '../statView';
import '../styles/round1p0C.css';

/**
 * 5.0.137: the selected optimizer result, pinned on top of the results area. It is the old result card's open body:
 * Equip, Equip in game, More (Save, Compare, Copy), Details, the stale notice, what changes, and the six pieces with their grades.
 * Only this one result is run through useBuild; the grid rows come from resultRows().
 */
export function SelectedBuild(props: {
  row: ResultRow;
  characterId: string;
  outdated: boolean;
  closest: boolean;
  partnerOverride?: string | null;
  unit: string;
  currentScore: number;
  rating: RatingContext;
  onCompare(): void;
  /** Details of the selected build sit below the grid (BuildDetails); this button shows or hides them. */
  detailsOpen: boolean;
  onToggleDetails(): void;
}) {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const partners = useApp((s) => s.account.partners);
  const toast = useUi((s) => s.toast);
  const ch = gd.characterById[props.characterId];
  // The strip sticks to the top of the results column; its height goes into --pinned-h so anything scrolled to in that column
  // (the Details, see app.css .opt-details) stops below the strip instead of under it.
  const pinnedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = pinnedRef.current;
    const col = el?.closest<HTMLElement>('.opt-results-col');
    if (!el || !col) return;
    const set = () => col.style.setProperty('--pinned-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      col.style.removeProperty('--pinned-h');
    };
  }, []);
  const current = useBuild(props.characterId);
  const cfg = useOptimizerConfig(props.characterId);
  const statView = useStatView();
  const { row } = props;
  const byId = useMemo(() => new Map(inventory.map((f) => [f.id, f])), [inventory]);
  const pieces = useMemo(() => Object.fromEntries(SLOT_IDS.map((s) => [s, row.itemIds[s] ? byId.get(row.itemIds[s]!) ?? null : null])) as Partial<Record<SlotId, Fragment | null>>, [byId, row]);
  const stale = props.outdated || SLOT_IDS.some((s) => row.itemIds[s] && !byId.has(row.itemIds[s]!));
  const [equipOpen, setEquipOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  // Re-score through the shared calculator (the same numbers the grid row holds), for this one result only.
  const proposed = useBuild(props.characterId, pieces, props.partnerOverride);
  const cons = checkConstraints(proposed.stats.finals, enabledConstraints(cfg, statView), proposed.stats.screenFinals);
  const sets = proposed.stats.sets.active.filter((s) => s.multiplicity > 0).map((s) => ({ setId: s.setId, count: s.equipped }));
  const objective = useObjective(props.characterId);
  const profile = useActiveProfile(props.characterId);
  // C1: the grade of this result and its best next rolls, for the "How to raise this" card on the score.
  const help = useMemo(() => {
    if (!proposed.frags.length) return null;
    const model = statValueModel(gd, proposed.prepared, objective, profile);
    const rank = buildRank(gd, proposed.prepared, objective, profile, enabledConstraints(cfg, statView), proposed.frags, model);
    const cond = conditionalFromSets(proposed.stats.sets.active, objective);
    const rolls = rollWorth(gd, proposed.prepared, objective, proposed.stats.gearVec, cond)
      .filter((r) => r.delta > 0 && r.deltaPct > 0)
      .sort((a, b) => b.deltaPct - a.deltaPct)
      .slice(0, 3)
      .map((r) => ({ label: gd.statById[r.stat]?.label ?? r.stat, gain: `+${r.deltaPct.toFixed(2)}%` }));
    return { rank, rolls };
  }, [gd, proposed, objective, profile, cfg, statView]);
  const delta = proposed.score - props.currentScore;
  const taken = SLOT_IDS.filter((s) => pieces[s]?.equippedBy && pieces[s]!.equippedBy !== props.characterId);
  const same = SLOT_IDS.every((s) => (pieces[s]?.id ?? null) === (current.equipped[s]?.id ?? null));
  // Q30/Q32/Q38: one shared difference between what is worn and this result.
  const diff = useMemo(() => buildDifference(current.equipped, pieces), [current.equipped, pieces]);
  const inOut = inOutText(gd, diff);
  const changedCount = SLOT_IDS.filter((s) => (pieces[s]?.id ?? null) !== (current.equipped[s]?.id ?? null)).length;
  const deltaText = `${delta >= 0 ? '+' : '−'}${fmtScore(Math.abs(delta), props.unit)}${props.currentScore > 0 && props.unit !== 'weighted rolls' ? ` (${delta >= 0 ? '+' : '−'}${Math.abs((delta / props.currentScore) * 100).toFixed(1)}%)` : ''}`;
  const keyStats: FinalStatId[] = ['atk', 'critRate', 'critDmg', `${ch.attribute}Dmg` as FinalStatId, 'def', 'hp'];
  return (
    <div ref={pinnedRef} className={`result opt-pinned ${row.index === 0 && !props.closest ? 'best' : ''}`} data-testid="result-card">
      <div className="result-head opt-pinned-head">
        <div className="result-rank">{row.rank}</div>
        <div className="grow stack tight" style={{ gap: 4 }}>
          <div className="row wrap" style={{ gap: 10 }}>
            {help ? (
              <ScoreHelp rank={help.rank} rolls={help.rolls}>
                <b className="num" style={{ fontSize: 16 }} data-testid="result-score">
                  {fmtScore(proposed.score, props.unit)}
                </b>
              </ScoreHelp>
            ) : (
              <b className="num" style={{ fontSize: 16 }} data-testid="result-score">
                {fmtScore(proposed.score, props.unit)}
              </b>
            )}
            <span className="small muted" data-testid="result-score-unit">{props.unit}</span>
            {props.closest && !cons.ok && <span className="badge bad">misses stat goals</span>}
            <span className={`badge ${delta > 1e-9 ? 'ok' : delta < -1e-9 ? 'bad' : ''}`}>{same ? 'your current build' : `${deltaText} vs current build`}</span>
            {sets.map((s) => (
              <SetBadge key={s.setId} setId={s.setId} count={s.count} />
            ))}
            {cons.details.length > 0 && (
              <span className={`small ${cons.ok ? 'pos' : 'neg'}`}>
                {cons.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />} stat goals {cons.details.filter((d) => d.ok).length}/{cons.details.length}
              </span>
            )}
            {taken.length > 0 && (
              <span className="small warn-text">
                <TriangleAlert size={12} /> takes {taken.length} piece{taken.length > 1 ? 's' : ''} from others
              </span>
            )}
          </div>
          {!stale && cons.details.some((goal) => !goal.ok) && (
            <div className="small" data-testid="result-unmet-goals">
              {/* Required misses are warnings; optional (for S) misses are muted, an A build is not a failure. */}
              {[...cons.details.filter((goal) => !goal.ok && !goal.optional), ...cons.details.filter((goal) => !goal.ok && goal.optional)].map((goal, index) => (
                <div key={index} className={goal.optional ? 'muted' : 'warn-text'}>
                  {FINAL_LABEL[goal.stat]}{goal.optional && ' (for grade S)'}: {fmtFinal(goal.stat, goal.value)}
                  {goal.min != null && goal.value < goal.min && `, needs at least ${fmtFinal(goal.stat, goal.min)}`}
                  {goal.max != null && goal.value > goal.max && `, needs at most ${fmtFinal(goal.stat, goal.max)}`}
                  {' '}({goal.basis === 'screen' ? 'before combat' : 'in combat'})
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="row wrap opt-pinned-actions">
          <button className="btn primary sm" disabled={stale || same} onClick={() => setEquipOpen(true)} data-testid="result-equip" title={`Updates ${ch.name}'s build in this app only. Nothing is changed in the game.`}>
            Equip in app
          </button>
          <button className="btn sm" disabled={stale} onClick={() => setGuideOpen(true)} data-testid="result-guided" title="Step-by-step equipping in the game, checked by reading the screen">
            Guided equip in game…
          </button>
          {/* 5.0.135 -> 5.0.136 comfy round 2: Save, Compare and Copy moved into a More menu; Equip and Equip in game stay in the row. */}
          <MoreMenu testId="result-more">
            <button role="menuitem" className="menu-item" disabled={stale} onClick={() => setSaveOpen(true)} data-testid="result-save">
              <b><Save size={13} /> Save build</b>
              <span className="small muted">Keep this build in your saved builds</span>
            </button>
            <button role="menuitem" className="menu-item" disabled={stale} onClick={props.onCompare} data-testid="result-compare">
              <b>Compare in detail</b>
              <span className="small muted">Side by side with what is worn now</span>
            </button>
            <button
              role="menuitem"
              className="menu-item"
              data-testid="result-copy-text"
              title="Copy this build as plain text for Discord (pieces, stats and what changes; no ids)"
              onClick={async () => {
                const tried = props.partnerOverride;
                const inst = tried ? partners.find((p) => p.id === tried) : null;
                const text = buildAsText(gd, {
                  characterName: ch.name,
                  rank: row.rank,
                  scoreText: fmtScore(proposed.score, props.unit),
                  unit: props.unit,
                  deltaText: same ? null : deltaText,
                  same,
                  closest: props.closest && !cons.ok,
                  sets: sets.map((x) => ({ name: gd.setById[x.setId]?.name ?? x.setId, count: x.count })),
                  pieces,
                  difference: diff,
                  stats: keyStats.map((k) => ({ label: FINAL_LABEL[k], value: fmtFinal(k, proposed.stats.finals[k]) })),
                  goals: cons.details.length ? { met: cons.details.filter((d) => d.ok).length, total: cons.details.length } : null,
                  partnerNote: tried === undefined ? null : tried === null ? 'no partner' : inst ? gd.partnerById[inst.partnerId]?.name ?? null : null,
                });
                try {
                  await navigator.clipboard.writeText(text);
                  toast('Copied this build as text.', 'success');
                } catch {
                  toast('Could not copy to the clipboard.', 'warning');
                }
              }}
            >
              <b><Copy size={13} /> Copy as text</b>
              <span className="small muted">Plain text for Discord</span>
            </button>
          </MoreMenu>
          <button className={`btn sm ${props.detailsOpen ? 'active' : ''}`} aria-expanded={props.detailsOpen} onClick={props.onToggleDetails} data-testid="result-details-toggle" title="Details of this build, below the results grid">
            {props.detailsOpen ? 'Hide details' : 'Details'}
          </button>
        </div>
      </div>
      <div className="result-body stack opt-pinned-body">
        {stale && <Callout kind="warn">This result is out of date because its inputs changed or a piece is missing. Update the results before applying or saving it.</Callout>}
        <SlotGrid compact equipped={pieces} highlight={Object.fromEntries(SLOT_IDS.map((s) => [s, (pieces[s]?.id ?? null) !== (current.equipped[s]?.id ?? null) ? 'changed' : 'same'])) as Partial<Record<SlotId, 'changed' | 'same'>>} changeLabel="Swap in" rate={(f) => ratePiece(gd, props.rating, f)} ratedFor={props.characterId} />
        <details className="small opt-pinned-changes" data-testid="result-changes">
          <summary className="muted" style={{ cursor: 'pointer' }}>
            What changes: {same ? 'nothing, this is what is worn now' : `${changedCount} piece${changedCount === 1 ? '' : 's'} to swap${taken.length ? `, takes ${taken.length} from others` : ''}`}
          </summary>
          <div className="stack tight" style={{ marginTop: 4 }}>
            <div className="tiny muted" data-testid="result-inout">{inOut.line}</div>
            <p className="tiny muted" style={{ margin: 0 }} data-testid="result-click-line">{equipClickLine(gd, pieces, diff)}</p>
            <p className="tiny muted" style={{ margin: 0 }} data-testid="result-legend">
              {same ? `${ch.name} already wears all of these pieces.` : `Pieces with an orange frame and "Swap in" are not what ${ch.name} wears now; the others already are.`} The thin colored line on top of each piece is its rarity: gold Legendary, blue Rare, green Uncommon.
            </p>
          </div>
        </details>
        {equipOpen && <EquipDialog characterId={props.characterId} pieces={pieces} onClose={() => setEquipOpen(false)} />}
        {guideOpen && <GuidedEquipDialog characterId={props.characterId} pieces={pieces} onClose={() => setGuideOpen(false)} />}
        {saveOpen && <SaveLoadoutDialog characterId={props.characterId} pieces={pieces} defaultName={`${ch.name} #${row.rank} (${new Date().toLocaleDateString()})`} onClose={() => setSaveOpen(false)} />}
      </div>
    </div>
  );
}
