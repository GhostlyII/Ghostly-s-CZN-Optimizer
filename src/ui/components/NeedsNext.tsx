import type { ObjectiveConfig } from '../../domain/calc/objectives';
import type { BuildRank } from '../../domain/calc/buildRank';
import { mainStatAdvice, subStatPriority, type RollWorth } from '../../domain/calc/scoreExplain';
import type { BuildProfile, StatId } from '../../domain/types';
import { EGO_NOT_COUNTED_NOTE } from './RollWorthTable';
import { useApp } from '../../state/store';
import '../styles/round1p0C2.css';

/**
 * "What this build needs next" (Details of an Optimizer result). Reporting only: the goals the build still misses, one average
 * roll of each sub-stat ranked on this exact build, and the guide's main stats for slots IV-VI. Nothing here feeds a search or a grade.
 */
export function NeedsNext(props: { rows: RollWorth[]; objective: ObjectiveConfig; rank: BuildRank | null; goalCount: number; profile: BuildProfile | null | undefined }) {
  const gd = useApp((s) => s.gd);
  const label = (s: StatId) => gd.statById[s]?.label ?? s;
  const pr = subStatPriority(props.rows, props.objective);
  const mains = mainStatAdvice(props.profile);
  const rank = props.rank;
  const unmetRequired = rank?.unmetRequired ?? [];
  const unmetOptional = rank?.unmetOptional ?? [];
  const goalsMet = !!rank && unmetRequired.length === 0 && unmetOptional.length === 0;
  const names = (list: StatId[]) => list.map(label).join(', ');
  return (
    <section className="card tight bd-card bd-wide needs-next" data-testid="details-needs">
      <h3>What this build needs next</h3>
      <div className="needs-cols">
        {props.goalCount > 0 && rank && (
          <div className="needs-part" data-testid="needs-goals">
            <h4>Goals</h4>
            {goalsMet ? (
              <p className="small" style={{ margin: 0 }} data-testid="needs-goals-met">
                All goals met
              </p>
            ) : (
              <ul className="needs-list small">
                {[...new Set(unmetRequired)].map((g) => (
                  <li key={`r-${g}`} data-testid="needs-goal-required">
                    {g} <span className="muted">· needed for A</span>
                  </li>
                ))}
                {[...new Set(unmetOptional)].map((g) => (
                  <li key={`o-${g}`} data-testid="needs-goal-optional">
                    {g} <span className="muted">· needed for S</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="needs-part" data-testid="needs-subs">
          <h4>Sub-stat priority</h4>
          {!pr.hasBaseline ? (
            <p className="small muted" style={{ margin: 0 }} data-testid="needs-subs-empty">
              No comparison for this build
            </p>
          ) : (
            <>
              {pr.ranked.length > 0 && (
                <ol className="needs-list small" data-testid="needs-ranked">
                  {pr.ranked.map((r) => (
                    <li key={r.stat} data-testid={`needs-sub-${r.stat}`}>
                      <span className="needs-place num">{r.place}.</span> {label(r.stat)}{' '}
                      <span className="faint num">
                        +{r.deltaPct.toFixed(2)}% {pr.word}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {pr.capped.length > 0 && (
                <p className="tiny muted needs-grey" data-testid="needs-capped">
                  At the cap: {names(pr.capped)}
                </p>
              )}
              {pr.alwaysCrit.length > 0 && (
                <p className="tiny muted needs-grey" data-testid="needs-alwayscrit">
                  Every hit already counts as a crit for this goal: {names(pr.alwaysCrit)}
                </p>
              )}
              {pr.notCounted.length > 0 && (
                <p className="tiny muted needs-grey" data-testid="needs-notcounted">
                  Not counted by this goal: {names(pr.notCounted)}
                </p>
              )}
              {pr.notCounted.includes('egoRecovery') && (
                <p className="tiny muted needs-grey" data-testid="needs-ego-note">
                  {EGO_NOT_COUNTED_NOTE}
                </p>
              )}
            </>
          )}
        </div>
        {mains.length > 0 && (
          <div className="needs-part" data-testid="needs-mains">
            <h4>
              Main stats (slots IV-VI) <span className="tiny muted">Guide recommendation</span>
            </h4>
            <ul className="needs-list small">
              {mains.map((m) => (
                <li key={m.slot} data-testid={`needs-main-${m.slot}`}>
                  <b>{gd.slotById[m.slot]?.numeral ?? m.slot}</b> <span className="needs-tag">{m.best.length > 1 ? 'Best (equal)' : 'Best'}</span> {m.best.map(label).join(' = ')}
                  {m.alt.length > 0 && (
                    <>
                      {' '}
                      <span className="needs-tag alt">{m.altClose ? 'Alt (close to best)' : 'Alt'}</span> <span className="muted">{m.alt.map(label).join(' = ')}</span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <p className="tiny faint" style={{ margin: '6px 0 0' }} data-testid="needs-footer">
        Based on one average roll of each stat on this build; not a guaranteed best upgrade.
      </p>
    </section>
  );
}
