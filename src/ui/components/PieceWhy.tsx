import type { ReactNode } from 'react';
import { BUILD_RANK_CUTOFFS } from '../../domain/calc/buildRank';
import { critValue } from '../../domain/calc/critValue';
import { ratingScoreFor } from '../../domain/calc/pieceRating';
import { explainPiece, scoreBasis } from '../../domain/calc/scoreExplain';
import type { Fragment } from '../../domain/types';
import { useApp } from '../../state/store';
import { fmtGradePct, fmtStat } from '../format';
import { useActiveProfile, useOptimizerConfig, useRatingContext } from '../hooks';
import { Popover } from './common';
import { AVERAGE_ROLL_NOTE } from './RollWorthTable';

/** Points a piece needs for a grade letter on the build-rank ladder (its plain, no-plus cutoff). */
function pointsFor(rank: string): number {
  const cut = BUILD_RANK_CUTOFFS.find(([r, , mod]) => r === rank && mod === '');
  return cut ? ratingScoreFor(cut[1]) : 0;
}

/** The content of "Why this grade" (read-only; rendered only while the pop-over is open). */
function PieceWhyContent({ f, characterId }: { f: Pick<Fragment, 'slot' | 'mainStat' | 'rarity' | 'substats'>; characterId: string }) {
  const gd = useApp((s) => s.gd);
  const ctx = useRatingContext(characterId);
  const cfg = useOptimizerConfig(characterId);
  const profile = useActiveProfile(characterId);
  const name = gd.characterById[characterId]?.name ?? 'this character';
  const ex = explainPiece(gd, ctx, f, name);
  const basis = scoreBasis(cfg.objective);
  const valueName = cfg.objective.kind === 'shield' ? 'Shield / Heal' : 'Max HP';
  const cv = critValue(f);
  const sum = ex.subs.reduce((s, x) => s + x.points, 0);
  return (
    <div className="stack tight small" style={{ maxWidth: 380 }} data-testid="piece-why-body">
      <b>Why this grade: {ex.label}</b>
      <div data-testid="piece-why-main">{ex.main.text}.</div>
      <table className="small" data-testid="piece-why-table">
        <thead>
          <tr>
            <th style={{ textAlign: 'left' }}>Stat</th>
            <th style={{ textAlign: 'right' }}>Value</th>
            <th style={{ textAlign: 'right' }}>Rolls</th>
            <th style={{ textAlign: 'right' }}>Worth per roll</th>
            <th style={{ textAlign: 'right' }}>Points</th>
          </tr>
        </thead>
        <tbody>
          {ex.subs.map((s) => (
            <tr key={s.stat} className={s.weight === 0 ? 'muted' : ''}>
              <td>{gd.statById[s.stat]?.label ?? s.stat}</td>
              <td style={{ textAlign: 'right' }} className="num">{fmtStat(gd, s.stat, s.value)}</td>
              <td style={{ textAlign: 'right' }} className="num">{s.rolls.toFixed(1)}</td>
              <td style={{ textAlign: 'right' }} className="num">{s.weight.toFixed(2)}</td>
              <td style={{ textAlign: 'right' }} className="num">{s.points.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div data-testid="piece-why-total">
        {ex.main.fit < 0.999 ? `${sum.toFixed(2)} points x main stat ${Math.round(ex.main.fit * 100)}% = ` : ''}
        <b>{ex.total.toFixed(2)} points</b> = {ex.label} ({fmtGradePct(ex.percent)}). A needs {pointsFor('a').toFixed(0)} points, S needs {pointsFor('s').toFixed(0)}, SS needs {pointsFor('ss').toFixed(0)} (the standard piece).
      </div>
      <div className="muted" data-testid="piece-why-basis">
        {basis === 'kit'
          ? `Worth per roll = how much one average roll raises ${name}'s damage on the standard build, scaled so the standard build's three useful sub-stats average 1.${ex.subs.some((s) => s.weight === 0) ? " Stats the build leaves out count 0 in piece grades." : ''}`
          : basis === 'value'
            ? `Worth per roll = how much one average roll raises ${name}'s ${valueName} value, scaled so the standard build's three useful sub-stats average 1.`
            : `Worth per roll follows the build's stat order${profile ? ` (${profile.name})` : ''}, scaled so the standard build's three useful sub-stats average 1.`}
      </div>
      {cv.cv > 0 && (
        <div data-testid="piece-why-cv">
          Crit Value {cv.cv.toFixed(1)} (about {cv.rolls.toFixed(1)} crit rolls). Crit Value ignores the character; the grade above is for {name}.
        </div>
      )}
      <div className="tiny muted">{AVERAGE_ROLL_NOTE}</div>
    </div>
  );
}

/**
 * 5.0.137: the grade badge of a piece, as a button that opens "Why this grade". Clicks stay out of the surrounding card.
 * `children` is the badge itself.
 */
export function PieceWhy({ f, characterId, title, children }: { f: Pick<Fragment, 'slot' | 'mainStat' | 'rarity' | 'substats'>; characterId: string; /** Hover text of the button (the grade's own tooltip text). */ title?: string; children: ReactNode }) {
  return (
    <span className="piece-why" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}>
      <Popover className="rank-why-btn" testId="piece-why-open" panelTestId="piece-why" title={title} label={children}>
        <PieceWhyContent f={f} characterId={characterId} />
      </Popover>
    </span>
  );
}
