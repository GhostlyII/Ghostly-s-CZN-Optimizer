import { Fragment as Group, useMemo, useState, type ReactNode } from 'react';
import { buildRank, statValueModel } from '../../domain/calc/buildRank';
import { conditionalFromSets, damageParts, makeEvaluator, maxHit } from '../../domain/calc/objectives';
import { relicPctWorthOf } from '../../domain/calc/kit';
import { scoreBuild } from '../../domain/calc/potential';
import { bestNextRoll, rollChangeLabel, rollWorth, scoreBasis } from '../../domain/calc/scoreExplain';
import { SOURCE_STATS, statSources, type SourceLine } from '../../domain/calc/statSources';
import { enabledConstraints } from '../../domain/optimizer/prepare';
import { useStatView } from '../statView';
import { hasHitNumbers, type ResultRow } from '../../domain/optimizer/resultRows';
import { SLOT_IDS, type FinalStatId, type Fragment, type SlotId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useAdvanced } from '../advanced';
import { FINAL_IS_PCT, FINAL_LABEL, fmtFinal, fmtGradePct, fmtNum, fmtScore } from '../format';
import { useActiveProfile, useBuild, useObjective, useOptimizerConfig } from '../hooks';
import { SetsSummary, StatsTable } from './BuildPanel';
import { GradeMark, InfoTip } from './common';
import { NeedsNext } from './NeedsNext';
import { RollWorthTable, bestNextRollText } from './RollWorthTable';
import { vsNowText } from './ResultsGrid';
import { BuildGradeLine } from './ScoreWhy';

/** How a change reads: sign, number and an arrow, so colour is never the only cue ("+44 ▲", "−170 ▼", "+19.7% ▲"). */
export interface ChangeText {
  text: string;
  dir: 'up' | 'down' | 'same';
}

/** The change of a stat in points (percent stats) or whole numbers; a change that rounds to nothing counts as unchanged. */
export function statChange(stat: FinalStatId, now: number, next: number): ChangeText {
  const pct = FINAL_IS_PCT[stat];
  const d = next - now;
  const shown = pct ? Math.round(Math.abs(d) * 10) / 10 : Math.round(Math.abs(d));
  if (shown === 0) return { text: '', dir: 'same' };
  const sign = d > 0 ? '+' : '−';
  return { text: `${sign}${pct ? `${shown.toFixed(1)}%` : shown.toLocaleString()} ${d > 0 ? '▲' : '▼'}`, dir: d > 0 ? 'up' : 'down' };
}

/** The change of the goal number as a percent of what is worn now (or in score units when there is no percent). */
export function goalChange(now: number, next: number, unit: string): ChangeText {
  const d = next - now;
  if (Math.abs(d) < 1e-9) return { text: '', dir: 'same' };
  const sign = d > 0 ? '+' : '−';
  const body = now > 0 && unit !== 'weighted rolls' ? `${Math.abs((d / now) * 100).toFixed(1)}%` : fmtScore(Math.abs(d), unit);
  return { text: `${sign}${body} ${d > 0 ? '▲' : '▼'}`, dir: d > 0 ? 'up' : 'down' };
}

const dirClass = (c: ChangeText) => (c.dir === 'up' ? 'pos' : c.dir === 'down' ? 'neg' : 'faint');

/** 5.0.137: "Now ➤ this build" for the selected result: the goal number, then the stats, each as worn now and as in this build. Not shown for the current build (5.0.138). */
function DiffCard(props: { row: ResultRow; characterId: string; current: ReturnType<typeof useBuild>; proposed: ReturnType<typeof useBuild>; stats: FinalStatId[] }) {
  const { current, proposed } = props;
  const objective = useObjective(props.characterId);
  const gd = useApp((s) => s.gd);
  const unit = current.unit;
  const goalRow = useMemo(() => {
    if (hasHitNumbers(objective)) {
      // The Damage goal's score is the crit hit; the other kit goals read as the average hit.
      const crit = objective.kind === 'damage';
      const at = (b: ReturnType<typeof useBuild>) => {
        const h = maxHit(gd.formulas, b.prepared, objective, b.stats.finals, b.stats.sets.active);
        return crit ? h.crit : h.average;
      };
      const now = at(current);
      const next = at(proposed);
      return { label: crit ? 'Crit hit' : 'Average hit', now: fmtScore(now, ''), next: fmtScore(next, ''), change: goalChange(now, next, '') };
    }
    return { label: 'Score', now: fmtScore(current.score, unit), next: fmtScore(proposed.score, unit), change: goalChange(current.score, proposed.score, unit) };
  }, [gd, objective, current, proposed, unit]);
  return (
    <section className="card tight bd-card" data-testid="result-diff">
      <h3>Now ➤ this build</h3>
      <table className="tbl bd-table small">
        <thead>
          <tr>
            <th>Stat</th>
            <th className="num">Now</th>
            <th className="num">This build</th>
            <th className="num">Change</th>
          </tr>
        </thead>
        <tbody>
          <tr data-testid="result-diff-goal">
            <td>
              <b>{goalRow.label}</b>
            </td>
            <td className="num">{goalRow.now}</td>
            <td className="num">
              <b>{goalRow.next}</b>
            </td>
            <td className={`num ${dirClass(goalRow.change)}`} data-dir={goalRow.change.dir}>
              {goalRow.change.text}
            </td>
          </tr>
          {props.stats.map((stat) => {
            const now = current.stats.finals[stat];
            const next = proposed.stats.finals[stat];
            const ch = statChange(stat, now, next);
            return (
              <tr key={stat} className={ch.dir === 'same' ? 'muted' : ''} data-testid={`result-diff-${stat}`}>
                <td>{FINAL_LABEL[stat]}</td>
                <td className="num">{fmtFinal(stat, now)}</td>
                <td className="num">{fmtFinal(stat, next)}</td>
                <td className={`num ${dirClass(ch)}`} data-dir={ch.dir}>
                  {ch.text}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const lineText = (l: Pick<SourceLine, 'value' | 'unit'>, plus: boolean) => `${plus && l.value > 0 ? '+' : l.value < 0 ? '−' : ''}${fmtNum(Math.abs(l.value), 2)}${l.unit === 'pct' ? '%' : ''}`;

/** 5.0.137: the old full table (all stats, per-slot contributions, set effects) stays available in Details. */
function FullTable(props: { characterId: string; current: ReturnType<typeof useBuild>; proposed: ReturnType<typeof useBuild> }) {
  const gd = useApp((s) => s.gd);
  const ch = gd.characterById[props.characterId];
  const objective = useObjective(props.characterId);
  const { current, proposed } = props;
  const contributions = useMemo(
    () =>
      SLOT_IDS.map((slot) => {
        const without = proposed.frags.filter((f) => f.slot !== slot);
        return { slot, value: proposed.score - scoreBuild(gd, proposed.prepared, objective, without) };
      }),
    [gd, proposed, objective],
  );
  const maxC = Math.max(1e-9, ...contributions.map((c) => Math.abs(c.value)));
  return (
    <div className="stack bd-wide" data-testid="result-details">
      <div className="card tight">
        <h3>Stats vs. current build</h3>
        <StatsTable stats={proposed.stats} attribute={ch.attribute} compareTo={current.stats} partnerBonuses={proposed.prepared.combatBonuses} relicLines={proposed.prepared.relicLines} relicPctWorth={relicPctWorthOf(proposed.prepared)} characterId={ch.id} />
      </div>
      <div className="grid" style={{ alignItems: 'start' }}>
        <div className="card tight">
          <h3>
            Fragment Scores <InfoTip>Each number is how much the build's score drops when that one piece is removed. If the piece completes a set, the lost set bonus is part of it, so it is not just the piece's own stats.</InfoTip>
          </h3>
          <div className="stack tight">
            {contributions.map((c) => (
              <div key={c.slot} className="row small">
                <span style={{ width: 110 }}>{gd.slotById[c.slot].name}</span>
                <div className="bar grow">
                  <div style={{ width: `${(Math.max(0, c.value) / maxC) * 100}%` }} />
                </div>
                <span className="num" style={{ width: 70, textAlign: 'right' }} data-testid={`fragment-score-${c.slot}`}>
                  {fmtScore(c.value, proposed.unit)}
                </span>
                <span data-testid={`fragment-score-help-${c.slot}`}>
                  <InfoTip>{c.value > 1e-9 ? `Without this piece the build scores ${fmtScore(c.value, proposed.unit)} lower (its set bonus included).` : 'Removing this piece does not lower the build score.'}</InfoTip>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** "More details" (with Show advanced details off) is remembered until the app closes (not saved), like the Details toggle. */
let detailsMoreMemory = false;
/** Tests only: forget the remembered "More details" choice. */
export function resetDetailsMore(): void {
  detailsMoreMemory = false;
}

/** One summary tile: a small label, a big value and a muted line under it. */
function Tile(props: { testId: string; label: ReactNode; tip?: ReactNode; value: ReactNode; valueTestId?: string; valueClass?: string; sub?: ReactNode }) {
  return (
    <div className="card tight bd-tile" data-testid={props.testId}>
      <div className="bd-tile-label">
        {props.label}
        {props.tip && (
          <>
            {' '}
            <InfoTip>{props.tip}</InfoTip>
          </>
        )}
      </div>
      <div className={`bd-tile-value num ${props.valueClass ?? ''}`} data-testid={props.valueTestId}>
        {props.value}
      </div>
      {props.sub !== undefined && <div className="bd-tile-sub small muted">{props.sub}</div>}
    </div>
  );
}

/**
 * 5.0.137: Details of the selected optimizer result, below the results grid. Display only: nothing here changes a score or a result.
 * 5.0.139 layout: a head row (title left, "More details" right), one row of summary tiles (average hit or score, vs now, build grade,
 * next crit roll), one tiny note, then two balanced columns from 1600 px wide (one column below): left = "Now ➤ this build" (or the damage
 * split for the current build), right = what one more roll is worth (and the damage split when "Now" is on the left). A column that
 * would be empty is never drawn. The bonus sources and the full table run across below. With Show advanced details off: tiles, note and
 * "Now ➤ this build" (not for the current build), plus the toggle.
 */
export function BuildDetails(props: { row: ResultRow; characterId: string; partnerOverride?: string | null; stale?: boolean }) {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const ch = gd.characterById[props.characterId];
  const objective = useObjective(props.characterId);
  const cfg = useOptimizerConfig(props.characterId);
  const profile = useActiveProfile(props.characterId);
  const { row } = props;
  const byId = useMemo(() => new Map(inventory.map((f) => [f.id, f])), [inventory]);
  const pieces = useMemo(() => Object.fromEntries(SLOT_IDS.map((s) => [s, row.itemIds[s] ? byId.get(row.itemIds[s]!) ?? null : null])) as Partial<Record<SlotId, Fragment | null>>, [byId, row]);
  const current = useBuild(props.characterId);
  const proposed = useBuild(props.characterId, pieces, props.partnerOverride);
  const cond = useMemo(() => conditionalFromSets(proposed.stats.sets.active, objective), [proposed.stats.sets.active, objective]);
  const basis = scoreBasis(objective);
  const kit = hasHitNumbers(objective);
  const hit = useMemo(() => (kit ? maxHit(gd.formulas, proposed.prepared, objective, proposed.stats.finals, proposed.stats.sets.active) : null), [kit, gd, proposed, objective]);
  const parts = useMemo(() => (kit ? damageParts(gd.formulas, proposed.prepared, objective, proposed.stats.finals, cond) : []), [kit, gd, proposed, objective, cond]);
  const dotParts = parts.filter((p) => p.dot);
  const dotShare = dotParts.reduce((s, p) => s + p.share, 0);
  const dotValue = dotParts.reduce((s, p) => s + p.value, 0);
  /** A DoT child's share of the DoT itself (display only), so it never repeats the DoT row's own percent. */
  const ofDot = (share: number) => (dotShare > 1e-12 ? share / dotShare : 0);
  const expected = useMemo(() => (kit ? makeEvaluator(gd.formulas, proposed.prepared, objective).components(proposed.stats.finals, cond).damage : 0), [kit, gd, proposed, objective, cond]);
  const worth = useMemo(() => rollWorth(gd, proposed.prepared, objective, proposed.stats.gearVec, cond), [gd, proposed, objective, cond]);
  const advanced = useAdvanced();
  const [moreOpen, setMoreOpen] = useState(detailsMoreMemory);
  const showAll = advanced || moreOpen;
  const sources = useMemo(() => (showAll ? SOURCE_STATS(ch.attribute).map((s) => statSources(gd, proposed.stats, proposed.prepared, ch.attribute, s)) : []), [showAll, gd, proposed, ch.attribute]);
  const model = useMemo(() => statValueModel(gd, proposed.prepared, objective, profile), [gd, proposed.prepared, objective, profile]);
  // The grade tile is always shown, so the rank is computed whenever the build has pieces.
  const statView = useStatView();
  const rank = useMemo(() => (proposed.frags.length ? buildRank(gd, proposed.prepared, objective, profile, enabledConstraints(cfg, statView), proposed.frags, model) : null), [gd, proposed, objective, profile, cfg, model, statView]);
  const goalCount = useMemo(() => enabledConstraints(cfg, statView).length, [cfg, statView]);
  const best = useMemo(() => bestNextRoll(worth, objective), [worth, objective]);
  const valueName = objective.kind === 'shield' ? 'Shield / Heal value' : objective.kind === 'hp' ? 'Max HP' : null;
  if (props.stale) return null;

  const unit = current.unit;
  const vsText = vsNowText(row, unit);
  const vsDir: ChangeText['dir'] = row.same || Math.abs(row.delta) < 1e-9 ? 'same' : row.delta > 0 ? 'up' : 'down';

  const partsCard = showAll && kit && (
    <section key="parts" className="card tight bd-card" data-testid="details-parts">
      <h3>Where the damage comes from</h3>
      <div className="stack tight">
        {parts.map((p, i) => (
          <Group key={p.id}>
            {/* Fracture and Agony are the game's two DoT effects: one DoT row, the two listed under it (the owner, 2026-12-02). */}
            {dotParts.length > 0 && i === parts.findIndex((x) => x.dot) && (
              <div className="bd-part small" data-testid="details-part-dot-total">
                <span className="bd-part-label">Damage over time</span>
                <div className="bar grow" role="img" aria-label={`Damage over time: ${Math.round(dotShare * 100)}% of the damage`}>
                  <div style={{ width: `${Math.max(0, Math.min(100, dotShare * 100))}%` }} />
                </div>
                <span className="num bd-part-pct">{Math.round(dotShare * 100)}%</span>
                <span className="num bd-part-value">{fmtScore(dotValue, '')}</span>
              </div>
            )}
          <div className={`bd-part small${p.dot ? ' bd-part-sub' : ''}`} data-testid={`details-part-${p.id}`}>
            <span className="bd-part-label">{p.dot ? `of which ${p.label}` : p.label}</span>
            <div className="bar grow" role="img" aria-label={p.dot ? `${p.label}: ${Math.round(ofDot(p.share) * 100)}% of the damage over time` : `${p.label}: ${Math.round(p.share * 100)}% of the damage`}>
              <div style={{ width: `${Math.max(0, Math.min(100, (p.dot ? ofDot(p.share) : p.share) * 100))}%` }} />
            </div>
            <span className="num bd-part-pct" title={p.dot ? 'Share of damage over time only' : undefined}>{Math.round((p.dot ? ofDot(p.share) : p.share) * 100)}%</span>
            <span className="num bd-part-value">{fmtScore(p.value, '')}</span>
          </div>
          </Group>
        ))}
        <div className="bd-part small" data-testid="details-parts-total">
          <span className="bd-part-label">
            <b>Total</b>
          </span>
          <span className="grow" />
          <span className="num bd-part-pct">100%</span>
          <span className="num bd-part-value">
            <b>{fmtScore(expected, '')}</b>
          </span>
        </div>
      </div>
      <p className="tiny muted" style={{ margin: '6px 0 0' }}>
        Average damage of a 100% card across {ch.name}'s damage mix; enemy defense not counted.
        {objective.kind === 'damage' ? ' The Score of this goal is the crit hit above, not this total.' : ''}
      </p>
    </section>
  );
  const setsCard = showAll && (
    <section key="sets" className="card tight bd-card" data-testid="details-sets">
      <h3>Set effects</h3>
      <SetsSummary sets={proposed.stats.sets} />
    </section>
  );
  const worthCard = showAll && (
    <section key="worth" className="card tight bd-card" data-testid="details-worth">
      <h3>What one more roll is worth</h3>
      <p className="small muted" style={{ margin: '0 0 4px' }}>
        For this build, the change from one average roll of each stat.
      </p>
      <RollWorthTable rows={worth} changeLabel={rollChangeLabel(objective)} footLine={best ? bestNextRollText(best, (st) => gd.statById[st]?.label ?? st) : null} />
    </section>
  );
  const diffCard = !row.same && <DiffCard row={row} characterId={props.characterId} current={current} proposed={proposed} stats={SOURCE_STATS(ch.attribute)} />;
  // Another build with a damage split: Now, the split and the set effects stack on the left, the roll table alone on the right (no gap under Now).
  // The current build (and a build without a split) keeps the split and set effects where they were; support layouts are unchanged.
  const left = row.same ? (partsCard ? <>{partsCard}{setsCard}</> : diffCard) : partsCard ? <>{diffCard}{partsCard}{setsCard}</> : diffCard;
  const right = [worthCard, ...(row.same ? (partsCard ? [] : [setsCard]) : partsCard ? [] : [setsCard])].filter(Boolean);
  const two = !!left && right.length > 0;

  return (
    <div className="bd" data-testid="build-details">
      <div className="bd-head">
        <h2 className="bd-title">
          Details of result #{row.rank}
          <span className="small muted"> {row.same ? '(your current build)' : ''}</span>
        </h2>
        {!advanced && (
          <button
            type="button"
            className="btn sm ghost"
            aria-expanded={moreOpen}
            data-testid="details-more"
            onClick={() => {
              detailsMoreMemory = !moreOpen;
              setMoreOpen(!moreOpen);
            }}
          >
            {moreOpen ? 'Fewer details' : 'More details'}
          </button>
        )}
      </div>
      <div className="bd-tiles" data-testid="details-tiles" data-count={3}>
        {kit && hit ? (
          <Tile
            testId="details-hits"
            label="Average hit"
            tip={`Crit chance ${fmtNum(hit.critChance * 100, 1)}%, capped at 100%.`}
            value={fmtScore(hit.average, '')}
            valueTestId="details-hit-average"
            sub={
              <>
                Normal <span data-testid="details-hit-normal">{fmtScore(hit.normal, '')}</span> · Crit <span data-testid="details-hit-crit">{fmtScore(hit.crit, '')}</span>
                {objective.kind === 'damage' ? ' · Score = crit hit' : ''}
              </>
            }
          />
        ) : (
          <Tile testId="details-score" label={valueName ?? 'Score'} value={fmtScore(row.score, unit)} sub={unit} />
        )}
        <Tile
          testId="details-vsnow"
          label="vs now"
          value={row.same ? 'Current build' : `${vsText}${vsDir === 'up' ? ' ▲' : vsDir === 'down' ? ' ▼' : ''}`}
          valueClass={row.same ? 'muted' : dirClass({ text: '', dir: vsDir })}
          sub={row.same ? 'The build you wear now' : 'Score against the build worn now'}
        />
        <Tile
          testId="details-grade"
          label="Build grade"
          tip={rank ? <BuildGradeLine rank={rank} /> : undefined}
          value={rank ? <GradeMark rank={rank.rank} modifier={rank.modifier} height={22} /> : '–'}
          sub={rank ? fmtGradePct(rank.percent) : 'No pieces to grade'}
        />
      </div>
      {kit && hit ? (
        <p className="tiny muted bd-note" data-testid="details-hits-note">
          Estimated damage for one hit with a 100% damage multiplier and combat bonuses active, before enemy defense. Excludes Extra Attack and damage-over-time bonuses.
        </p>
      ) : (
        <p className="tiny muted bd-note" data-testid="details-basis-note">
          {basis === 'guide' ? "This build is scored by this build's stat order, not by a damage number." : `This build is scored by its ${valueName ?? 'goal value'}, not by a damage number.`}
        </p>
      )}
      <NeedsNext rows={worth} objective={objective} rank={rank} goalCount={goalCount} profile={profile} />
      {(left || right.length > 0) && (
        <div className={`bd-grid${two ? ' two' : ''}`} data-testid="details-grid">
          {left && (
            <div className="bd-stack bd-left" data-testid="details-left">
              {left}
            </div>
          )}
          {right.length > 0 && (
            <div className="bd-stack bd-right" data-testid="details-right">
              {right}
            </div>
          )}
        </div>
      )}

      {showAll && (
        <section className="card tight bd-card bd-wide" data-testid="details-sources">
          <h3>Where each bonus comes from</h3>
          <p className="small muted" style={{ margin: '0 0 4px' }}>
            Each stat's lines end in its In combat value, the number the Stats table shows. Combat-only bonuses are listed after it and are not part of that value.
          </p>
          <div className="bd-sources">
            {sources.map((s) => (
              <details key={s.stat} className="bd-source" data-testid={`details-sources-${s.stat}`}>
                <summary>
                  <b>{FINAL_LABEL[s.stat]}</b> <span className="muted">In combat</span> <b className="num" data-testid={`details-sources-total-${s.stat}`}>{fmtFinal(s.stat, s.total)}</b>
                </summary>
                <table className="tbl bd-table small">
                  <tbody>
                    {s.lines.map((l, i) => (
                      <tr key={l.label}>
                        <td>{l.label}</td>
                        <td className="num">{lineText(l, i > 0)}</td>
                      </tr>
                    ))}
                    <tr className="bd-total">
                      <td>
                        <b>In combat</b>
                      </td>
                      <td className="num">
                        <b>{fmtFinal(s.stat, s.total)}</b>
                      </td>
                    </tr>
                    {s.combat.map((l, i) => (
                      <tr key={i} className="muted" title={l.note} data-testid={`details-combat-${s.stat}`}>
                        <td>
                          {l.label} <span className="tiny">in combat{l.counted ? '' : ', one kind of damage only'}</span>
                        </td>
                        <td className="num">{lineText(l, true)}</td>
                      </tr>
                    ))}
                    {s.combat.length > 0 && (
                      <tr className="muted">
                        <td>With the combat-only bonuses on</td>
                        <td className="num">{fmtFinal(s.stat, s.withCombat)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </details>
            ))}
          </div>
        </section>
      )}

      {showAll && <FullTable characterId={props.characterId} current={current} proposed={proposed} />}
    </div>
  );
}
