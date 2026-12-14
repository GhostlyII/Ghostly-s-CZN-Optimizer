import { fmtGradePct } from '../format';
import { useMemo } from 'react';
import { PIECES_SHARE, type BuildRank } from '../../domain/calc/buildRank';
import { conditionalFromSets, type ObjectiveConfig } from '../../domain/calc/objectives';
import { rollChangeLabel, rollWorth, scoreBasis, type RollWorth } from '../../domain/calc/scoreExplain';
import type { BuildStats, PreparedCharacter } from '../../domain/calc/stats';
import type { BuildProfile } from '../../domain/types';
import type { GameData } from '../../domain/gameData';
import { RollWorthTable } from './RollWorthTable';

const pct = fmtGradePct;

/** "Build grade = 80% from the pieces (X%) + 20% from damage (Y%) = Z%", plus the anchoring note when the shown grade is anchored. */
export function BuildGradeLine({ rank }: { rank: BuildRank }) {
  const anchored = Math.abs(rank.percent - rank.rawPercent) > 0.05;
  return (
    <div className="stack tight" data-testid="score-grade-line">
      <p className="small muted" style={{ margin: '4px 0 0' }}>
        Build grade = {Math.round(PIECES_SHARE * 100)}% from the pieces ({pct(rank.piecesPercent)}) + {Math.round((1 - PIECES_SHARE) * 100)}% from damage or role ({pct(rank.damagePercent)}) = {pct(rank.rawPercent)}
        {anchored ? `, shown as ${pct(rank.percent)}` : ''}.
      </p>
      {anchored && (
        <p className="small muted" style={{ margin: 0 }} data-testid="score-anchored">
          The grade scale is anchored so a strong real build reads near 100%.
        </p>
      )}
    </div>
  );
}

/** What one more average roll of each sub-stat is worth on this build. One place, so ScoreWhy and "What this build needs next" always read the same rows. */
export function useRollRows(gd: GameData, prepared: PreparedCharacter, stats: BuildStats, objective: ObjectiveConfig): RollWorth[] {
  const cond = useMemo(() => conditionalFromSets(stats.sets.active, objective), [stats.sets.active, objective]);
  return useMemo(() => rollWorth(gd, prepared, objective, stats.gearVec, cond), [gd, prepared, objective, stats.gearVec, cond]);
}

/** 5.0.137 "How this is scored", the new part: the 80/20 line, what one more roll is worth, and kit vs guide. */
export function ScoreWhy(props: { stats: BuildStats; objective: ObjectiveConfig; rank: BuildRank | null; profile: BuildProfile | null; name: string; rows: RollWorth[] }) {
  const { stats, objective, rank, profile, name, rows } = props;
  const basis = scoreBasis(objective);
  const valueName = objective.kind === 'shield' ? 'Shield / Heal' : 'Max HP';
  return (
    <div data-testid="score-why">
      {rank && <BuildGradeLine rank={rank} />}
      <p className="small muted" style={{ margin: '8px 0 4px' }}>
        What one more roll is worth. Why some stats beat others: for this build, the score gain from one average roll of each stat.
      </p>
      <RollWorthTable rows={rows} changeLabel={rollChangeLabel(objective)} />
      <p className="small muted" style={{ margin: '6px 0 0' }} data-testid="score-basis">
        {basis === 'kit'
          ? `Scores and piece grades for ${name} follow their kit: a stat is worth how much one average roll raises their damage.`
          : basis === 'value'
            ? `Scores and piece grades for ${name} follow their ${valueName} value: a stat is worth how much one average roll raises it.`
            : `Scores and piece grades for ${name} follow the build's stat order${profile ? ` (${profile.name})` : ''}, not a damage number.`}
      </p>
    </div>
  );
}
