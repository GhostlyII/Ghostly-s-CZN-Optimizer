import { useMemo, useState } from 'react';
import { MODE_LABEL, bossEntries, bossSeasons, chaosWorldOptionLabel, entryLabel, filterBossEntries, liveSeasonNumber, phaseSummary, type BossEntry, type BossMode } from '../../domain/teams/bosses';
import { useApp } from '../../state/store';
import '../styles/phase3.css';
import '../styles/teamsLayout.css';
import { BossStrip } from './BossStrip';
import { AttrDot } from './common';
import { SearchSelect } from './SearchSelect';

/**
 * Boss picker for the Teams page (TM1, TM12): every boss the game defines with its picture, the attribute the game recommends
 * against it and its season; the live season first, then newer seasons; filters for the mode (Chaos, Full-Scale Offensive, The Great Rift) and season.
 * A searchable dropdown finds a boss by name; the strip shows the filtered bosses in one row. Picking a boss fills the weakness for the recommender.
 * Data: domain/teams/bosses.ts.
 */
export function BossPicker(props: { selectedId: string | null; onPick(entry: BossEntry | null): void }) {
  const gd = useApp((s) => s.gd);
  const entries = useMemo(() => bossEntries(), []);
  const live = liveSeasonNumber();
  const [mode, setMode] = useState<BossMode | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const shown = filterBossEntries(entries, { mode, season });
  const selected = props.selectedId ? entries.find((e) => e.id === props.selectedId) ?? null : null;
  // The dropdown always shows the current boss, even when the filters hide it from the strip.
  const selectable = selected && !shown.some((e) => e.id === selected.id) ? [selected, ...shown] : shown;
  const attrName = (a: string) => gd.attributes.find((x) => x.id === a)?.name ?? a;
  const modes = (Object.keys(MODE_LABEL) as BossMode[]).filter((m) => entries.some((e) => e.mode === m));
  const optionOf = (e: BossEntry) => ({
    value: e.id,
    label: `${e.name}${e.form ? ` (${e.form})` : ''} · ${entryLabel(e)}${e.season === live ? ' · current' : ''}`,
    hint: e.attributes.length ? phaseSummary(e, attrName) : undefined,
    icon: e.attributes[0] ? <AttrDot attr={e.attributes[0]} size={14} /> : undefined,
  });
  return (
    <div className="boss-picker" data-testid="boss-picker">
      <div className="boss-picker-row">
        <SearchSelect
          className="boss-find"
          size="sm"
          options={selectable.map(optionOf)}
          value={props.selectedId ?? ''}
          clearable
          onChange={(v) => props.onPick(v ? entries.find((e) => e.id === v) ?? null : null)}
          placeholder="Find a boss by name…"
          ariaLabel="Find a boss by name"
          testId="boss-select"
        />
        <SearchSelect
          className="boss-world"
          size="sm"
          options={[{ value: '', label: 'All Chaos worlds' }, ...bossSeasons(entries).map((s) => ({ value: String(s), label: chaosWorldOptionLabel(s, live) }))]}
          value={season === null ? '' : String(season)}
          onChange={(v) => setSeason(v ? Number(v) : null)}
          ariaLabel="Chaos world"
          testId="boss-season"
        />
      </div>
      <div className="boss-picker-row">
        <span className="tiny faint">Boss list filters</span>
        <button className={`chip ${mode === null ? 'on' : ''}`} onClick={() => setMode(null)} data-testid="boss-mode-all">All modes</button>
        {modes.map((m) => (
          <button key={m} className={`chip ${mode === m ? 'on' : ''}`} onClick={() => setMode(mode === m ? null : m)} data-testid={`boss-mode-${m}`}>{MODE_LABEL[m]}</button>
        ))}
      </div>
      <BossStrip entries={shown} selectedId={props.selectedId} onPick={props.onPick} />
    </div>
  );
}
