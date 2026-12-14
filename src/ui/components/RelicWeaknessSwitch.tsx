import { setRelicCountWeakness, useRelicCountWeakness } from '../relicChaos';

/** The shared "Count Weakness Attacks" switch next to the Chaos picker (5.0.138). A native checkbox: Space toggles it, Tab reaches it. */
export function RelicWeaknessSwitch({ testId = 'relic-weakness' }: { testId?: string }) {
  const on = useRelicCountWeakness();
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <label className="row small" style={{ gap: 6, alignItems: 'center', cursor: 'pointer' }} title="Off: effects that need a Weakness Attack are shown but not ranked, because they depend on the enemy. On: they count fully in the ranking. Characters whose Save Data theme is Weakness Attack count them anyway.">
      <input type="checkbox" checked={on} onChange={(e) => setRelicCountWeakness(e.target.checked)} onClick={stop} onKeyDown={stop} data-testid={testId} />
      Count Weakness Attacks
    </label>
  );
}
