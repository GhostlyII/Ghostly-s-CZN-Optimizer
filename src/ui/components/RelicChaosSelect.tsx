import { CHAOS_WORLDS, CHAOS_WORLDS_NEWEST_FIRST, NEWEST_CHAOS, chaosWorldName, newestChaosName } from '../../domain/relics/relics';
import { setRelicChaos, useRelicChaos } from '../relicChaos';
import { SearchSelect } from './SearchSelect';

/** The shared "which Chaos world do the suggested relics come from" choice (5.0.136): newest first, "All Chaos worlds" last; every pick also uses the General pieces. */
export function RelicChaosSelect({ testId = 'relic-chaos' }: { testId?: string }) {
  const stored = useRelicChaos();
  // Unset, 'newest', the newest world's id and unknown ids all show as the newest option.
  const shown = stored === 'all' || (CHAOS_WORLDS.includes(stored) && stored !== NEWEST_CHAOS) ? stored : 'newest';
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <span style={{ display: 'inline-flex' }} onClick={stop} onKeyDown={stop}>
      <SearchSelect
        size="sm"
        ariaLabel="Chaos world for suggested relics"
        title="Suggested relics come from the chosen Chaos world (or all of them) plus the General pieces"
        value={shown}
        onChange={setRelicChaos}
        testId={testId}
        options={[
          { value: 'newest', label: `${newestChaosName()} (newest)` },
          ...CHAOS_WORLDS_NEWEST_FIRST.filter((w) => w !== NEWEST_CHAOS).map((w) => ({ value: w, label: chaosWorldName(w) })),
          { value: 'all', label: 'All Chaos worlds' },
        ]}
      />
    </span>
  );
}
