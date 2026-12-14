import type { BestNextRoll, RollWorth } from '../../domain/calc/scoreExplain';
import type { StatId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useAdvanced } from '../advanced';
import { InfoTip } from './common';

/** The one-line note under every table that uses average rolls. */
export const AVERAGE_ROLL_NOTE = "Average roll = the middle of the game's roll range (each step assumed equally likely).";
/** Ego Recovery only speeds up Ego skills, which the app's math does not value yet (the owner 2026-12-05: count it as 0 until it can). */
export const EGO_NOT_COUNTED_NOTE = "Ego Recovery isn't counted yet: the app can't measure Ego skill value.";

/** Percent change as text, e.g. "+1.23%" ("0%" when nothing changes). */
function pctText(v: number): string {
  if (Math.abs(v) < 0.005) return '0%';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

/** "Best next roll: DoT DMG% · +1.72% damage", or for a near-tie "Best next roll: DoT DMG% +1.72% or Crit Chance +1.70% damage". */
export function bestNextRollText(best: BestNextRoll, label: (s: StatId) => string): string {
  if (best.stats.length === 1) return `Best next roll: ${label(best.stats[0].stat)} · ${pctText(best.stats[0].deltaPct)} ${best.word}`;
  return `Best next roll: ${best.stats.map((r) => `${label(r.stat)} ${pctText(r.deltaPct)}`).join(' or ')} ${best.word}`;
}

type ZeroReason = NonNullable<RollWorth['zeroReason']>;

/** One muted line per reason a stat adds nothing, in this order. */
const ZERO_LINES: { reason: ZeroReason; lead: string }[] = [
  { reason: 'notWeighted', lead: 'Not counted by this goal' },
  { reason: 'cap', lead: 'At the cap' },
  { reason: 'alwaysCrit', lead: 'Every hit counts as a crit for this goal' },
];

/** Up to 2 decimals, trailing zeros trimmed ("3.05%", "6.5", "11"). */
export function rollText(percent: boolean, v: number): string {
  const t = String(Number(v.toFixed(2)));
  return `+${t}${percent ? '%' : ''}`;
}

/**
 * "What one more roll is worth": per sub-stat, one average roll and the change it brings on this build. Rows come sorted from
 * rollWorth(). 5.0.138: only stats with a positive change get a row; the others are listed in one short muted line per reason
 * (not counted, at the cap, every hit crits). With no score to compare to, the table is hidden.
 * `changeLabel` names what the change is of ("Damage change", "Shield / Heal change", "Max HP change", "Score change").
 */
export function RollWorthTable({ rows, changeLabel = 'Score change', footLine = null }: { rows: RollWorth[]; changeLabel?: string; /** Details only: the best-next-roll line as the table's last row. */ footLine?: string | null }) {
  const gd = useApp((s) => s.gd);
  const advanced = useAdvanced();
  if (!rows.length || rows.every((r) => Math.abs(r.base) < 1e-12)) {
    return (
      <p className="small muted" style={{ margin: 0 }} data-testid="roll-worth-empty">
        Equip pieces to see what one more roll is worth.
      </p>
    );
  }
  const label = (r: RollWorth) => gd.statById[r.stat as StatId]?.label ?? r.stat;
  const shown = rows.filter((r) => r.delta > 1e-9);
  const zero = rows.filter((r) => !(r.delta > 1e-9));
  // Bars are relative to the best shown row (the rows come best first).
  const best = Math.max(1e-12, ...shown.map((r) => r.deltaPct));
  return (
    <>
      {shown.length > 0 && (
        <table className="roll-worth-table small" data-testid="roll-worth">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>Stat</th>
              <th style={{ textAlign: 'right' }}>One roll</th>
              <th aria-hidden="true" className="rw-bar-col" />
              <th style={{ textAlign: 'right' }}>{changeLabel}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.stat} data-testid={`roll-worth-${r.stat}`}>
                <td>
                  {label(r)}
                  {r.why && (
                    <>
                      {' '}
                      <InfoTip>{r.why}</InfoTip>
                    </>
                  )}
                  {advanced && r.why && (
                    <div className="tiny muted" data-testid={`roll-worth-why-${r.stat}`}>
                      {r.why}
                    </div>
                  )}
                </td>
                <td style={{ textAlign: 'right' }} className="num">{rollText(!!gd.statById[r.stat]?.percent, r.roll)}</td>
                <td className="rw-bar-col" aria-hidden="true">
                  <div className="bar rw-bar">
                    <div style={{ width: `${Math.max(0, Math.min(100, (r.deltaPct / best) * 100))}%` }} />
                  </div>
                </td>
                <td style={{ textAlign: 'right' }} className="num">{pctText(r.deltaPct)}</td>
              </tr>
            ))}
          </tbody>
          {footLine && (
            <tfoot>
              <tr className="roll-worth-crit" data-testid="roll-worth-crit">
                <td colSpan={4}>{footLine}</td>
              </tr>
            </tfoot>
          )}
        </table>
      )}
      {ZERO_LINES.map(({ reason, lead }) => {
        const list = zero.filter((r) => (r.zeroReason ?? 'notWeighted') === reason);
        return list.length ? (
          <p key={reason} className="tiny muted" style={{ margin: '4px 0 0' }} data-testid={`roll-worth-zero-${reason}`}>
            {lead}: {list.map(label).join(', ')}.
          </p>
        ) : null;
      })}
      {zero.some((r) => r.stat === 'egoRecovery' && (r.zeroReason ?? 'notWeighted') === 'notWeighted') && (
        <p className="tiny muted" style={{ margin: '4px 0 0' }} data-testid="roll-worth-ego-note">{EGO_NOT_COUNTED_NOTE}</p>
      )}
      <p className="tiny muted" style={{ margin: '4px 0 0' }}>{AVERAGE_ROLL_NOTE}</p>
    </>
  );
}
