import type { ConstraintResult } from '../domain/calc/objectives';
import type { FinalStatId } from '../domain/types';

type GoalDetail = ConstraintResult['details'][number];

/**
 * The stat row's goal badge from every enabled goal on that stat (review 5.0.98 F3: only the first one was
 * checked, so a met 1% goal hid an unmet 99% goal). A failed required goal always shows; a failed optional
 * goal shows as optional only when every required one is met; "met" needs every goal met. The title lists
 * each goal with its layer (Before combat / In combat), current value and status. 5.0.133: guide goals are checked before combat
 * (game screen + Save Data relics).
 */
export function statGoalBadge(
  stat: FinalStatId,
  details: readonly GoalDetail[],
  fmt: (stat: FinalStatId, v: number) => string,
): { cls: 'ok' | 'bad' | 'warn'; text: string; title: string } | null {
  const goals = details.filter((d) => d.stat === stat);
  if (!goals.length) return null;
  const bound = (d: GoalDetail) => [d.min !== undefined ? `≥ ${d.min}` : '', d.max !== undefined ? `≤ ${d.max}` : ''].filter(Boolean).join(' ');
  const layer = (d: GoalDetail) => (d.basis === 'screen' ? 'Before combat' : 'In combat');
  const failedRequired = goals.filter((d) => !d.ok && !d.optional);
  const failedOptional = goals.filter((d) => !d.ok && d.optional);
  const near = goals.some((d) => d.nearThreshold) ? ' (±1)' : '';
  const more = (n: number) => (n > 1 ? ` +${n - 1} more` : '');
  const title = goals
    .map((d) => `${layer(d)} ${d.optional ? 'optional ' : ''}stat goal ${bound(d)}: current ${fmt(stat, d.value)}, ${d.ok ? 'met' : 'not met'}${d.nearThreshold ? ' (within 1 point; rounding in game may differ)' : ''}`)
    .join('\n');
  if (failedRequired.length) return { cls: 'bad', text: `stat goal ${bound(failedRequired[0])}${more(failedRequired.length)}${near}`, title };
  if (failedOptional.length) return { cls: 'warn', text: `optional goal ${bound(failedOptional[0])}${more(failedOptional.length)}${near}`, title };
  return { cls: 'ok', text: `${goals.length > 1 ? `${goals.length} stat goals met` : 'stat goal met'}${near}`, title };
}
