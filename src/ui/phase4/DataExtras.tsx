import { BookOpen, Download, Handshake, Layers, Search, Sparkles, Users } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import limitationsMd from '../../../docs/LIMITATIONS.md?raw';
import maintenanceMd from '../../../docs/DATA_MAINTENANCE.md?raw';
import { dataDatesText } from '../../domain/gameData/dataDates';
import { filterRelics, isRelicListed, sortRelics, LIVE_SEASON, newestChaosName, RARITY_LABEL, RELIC_RARITIES, RELIC_SLOTS, relicData, SLOT_LABEL, type RelicRarity, type RelicSlot } from '../../domain/relics/relics';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { Callout, Modal } from '../components/common';
import { updatesSupported } from '../updates';
import { RelicPicture } from '../components/RelicPicture';
import { dataVersionSeen, parseDoc, searchGameData, toCsv, type Certainty, type DataHit, type DataTab } from './dataMeta';
import '../styles/phase4.css';

/** Saves text through the desktop app, or as a browser download (same as the Import / Export page). */
export async function saveCsv(name: string, text: string): Promise<boolean> {
  if (window.czno) return !(await window.czno.files.saveText(name, text)).canceled;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

export function CsvButton(props: { name: string; make(): string; testId?: string }) {
  const toast = useUi((s) => s.toast);
  return (
    <button className="btn sm" data-testid={props.testId ?? 'csv-export'} onClick={async () => { if (await saveCsv(props.name, props.make())) toast(`Exported ${props.name}.`, 'success'); }}>
      <Download size={13} /> Export CSV
    </button>
  );
}

/** GD1: clickable overview cards with counts. */
export function OverviewCards(props: { onTab(tab: DataTab | 'formulas'): void }) {
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  const cards: { id: string; label: string; count: number; icon: ReactNode; run(): void }[] = [
    { id: 'characters', label: 'Characters', count: gd.characters.length, icon: <Users size={18} />, run: () => props.onTab('characters') },
    { id: 'sets', label: 'Sets', count: gd.sets.length, icon: <Layers size={18} />, run: () => props.onTab('sets') },
    { id: 'relics', label: 'Relics', count: relicData.items.filter(isRelicListed).length, icon: <Sparkles size={18} />, run: () => props.onTab('relics') },
    { id: 'partners', label: 'Partners', count: gd.partners.length, icon: <Handshake size={18} />, run: () => go('partners') },
  ];
  return (
    <div className="p4-cards" data-testid="overview-cards" style={{ gridColumn: '1 / -1' }}>
      {cards.map((c) => (
        <button key={c.id} className="card tight p4-stat" onClick={c.run} data-testid={`overview-card-${c.id}`}>
          {c.icon}
          <b>{c.count}</b>
          <span className="small muted">{c.label}</span>
        </button>
      ))}
    </div>
  );
}

/** GD3 and GD10: what the data is based on, with an honest "cannot check for a newer patch offline". */
export function FreshnessCard(props: { onUpdate(): void }) {
  const gd = useApp((s) => s.gd);
  const seen = useMemo(() => dataVersionSeen(gd.meta.dataVersion), [gd.meta.dataVersion]);
  const newRelics = relicData.items.filter((r) => r.newInSeason === LIVE_SEASON && !r.sortieOnly && !r.jointOnly).length;
  return (
    <div className="card stack" data-testid="data-freshness">
      <h2 style={{ margin: 0 }}>Data freshness</h2>
      <p className="small" style={{ margin: 0 }} data-testid="data-lead"><b>Game data version used: {gd.meta.dataVersion}.</b> The app cannot check for newer game patches.</p>
      <div className="kv small">
        <span>Game data version</span>
        <span>{gd.meta.dataVersion}</span>
        <span>Compiled on</span>
        <span>{gd.meta.compiledOn}</span>
        <span>Based on</span>
        <span>{dataDatesText(gd)}</span>
        <span>Newer patch?</span>
        <span data-testid="patch-check">{updatesSupported() ? 'Game patch checks aren\'t available in this app. After a game patch, check the Changelog for a new version, or load a data file under Update data.' : "Update checks aren't available in this copy. After a game patch, check the Changelog for a new version, or load a data file under Update data."}</span>
        <span>Since you last looked</span>
        <span data-testid="data-changed">{seen.changed ? `The data changed from version ${seen.previous} to ${gd.meta.dataVersion}.` : seen.previous ? 'Same data version as last time.' : 'First time on this PC.'}</span>
        <span>Newest relics</span>
        <span>{newRelics} relics are new to {newestChaosName()}, the newest Chaos world. The app keeps no older copy of the data, so it cannot list other new characters or partners.</span>
      </div>
      <div className="row">
        <button className="btn primary" onClick={props.onUpdate} data-testid="update-data-button">Update data</button>
      </div>
    </div>
  );
}

const CHIP: Record<Certainty, string> = { Confirmed: 'ok', Assumed: 'warn', Unknown: 'bad' };

/** GD4: each known gap folds open and says how sure it is, with a link where there is a setting. */
export function KnownGaps(props: { missing: string[] }) {
  const go = useUi((s) => s.go);
  const items: { text: string; certainty: Certainty; setting?: boolean; testId?: string }[] = [
    ...(props.missing.length ? [{ text: `Level-60 base stats are missing for ${props.missing.join(', ')} - enter them on their character pages.`, certainty: 'Unknown' as Certainty }] : []),
    { text: "Main-stat values at every level come from the game's own table (a start value plus a fixed gain per upgrade).", certainty: 'Confirmed' },
    { text: 'Two copies of the same 2-piece set give its bonus once, not twice (confirmed in game).', certainty: 'Confirmed', setting: true },
    { text: 'The crit multiplier interpretation (125% base Crit DMG = ×1.25 on crit) is assumed; switchable in Settings.', certainty: 'Assumed', setting: true },
    { text: 'Combat-only set effects depend on your deck; the damage estimate uses adjustable uptimes.', certainty: 'Assumed' },
    { text: 'Partner stats and the Affinity bonus table come from the game\'s own data. Your partners\' levels and Ego Manifestation, and your Affinity levels, come from Sync from game, an import, the Checker or what you enter.', certainty: 'Confirmed' },
    { text: 'Rounding of displayed stats in game is not documented; the app warns when a stat is within 1 point of a target.', certainty: 'Unknown' },
  ];
  return (
    <div className="stack tight" data-testid="known-gaps">
      {items.map((it, i) => (
        <details key={i} className="small">
          <summary style={{ cursor: 'pointer' }}>
            <span className={`badge ${CHIP[it.certainty]}`} data-testid="gap-chip">{it.certainty}</span> {it.text.split(/[.;(]/)[0]}
          </summary>
          <div style={{ margin: '4px 0 6px 6px' }}>
            {it.text}
            {it.setting && <> <button className="btn sm" onClick={() => go('settings')} data-testid="gap-settings">Open Settings</button></>}
          </div>
        </details>
      ))}
    </div>
  );
}

/** GD6: the validation result as a checklist. The validator gives one list of errors, so every check shows a tick only when that list is empty. */
export function ValidationPanel(props: { errors: string[] }) {
  const checks = ['Every data file matches its schema', 'Ids are unique in each file', 'References between files point at real entries (sources, sets, characters, partners)', 'Slot and main-stat rules are consistent', 'Formula constants are present'];
  const ok = props.errors.length === 0;
  return (
    <details className="small" data-testid="validation-panel">
      <summary style={{ cursor: 'pointer' }}>
        {ok ? `Validation: all ${checks.length} kinds of check passed` : `Validation: ${props.errors.length} problem(s)`}
      </summary>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        {checks.map((c) => (
          <li key={c}>{ok ? '✓' : '·'} {c}</li>
        ))}
      </ul>
      {!ok && <Callout kind="bad" title="Validation problems"><span style={{ whiteSpace: 'pre-line' }}>{props.errors.join('\n')}</span></Callout>}
    </details>
  );
}

/** GD7: one search over every data tab. */
export function DataSearch(props: { onPick(hit: DataHit): void }) {
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  const [q, setQ] = useState('');
  const hits = useMemo(() => searchGameData(gd, q), [gd, q]);
  return (
    <div className="stack tight" data-testid="data-search">
      <label className="row" style={{ gap: 6 }}>
        <Search size={14} />
        <input className="input kbd-search" placeholder="Search characters, sets, partners and relics…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="data-search-input" aria-label="Search all game data" />
      </label>
      {hits.length > 0 && (
        <div className="row wrap" style={{ gap: 6 }} data-testid="data-search-hits">
          {hits.map((h) => (
            <button key={`${h.kind}-${h.id}`} className="chip" onClick={() => (h.tab === 'partners' ? go('partners') : props.onPick(h))}>
              {h.name} <span className="tiny faint">{h.kind}</span>
            </button>
          ))}
        </div>
      )}
      {q.trim().length >= 2 && hits.length === 0 && <span className="small muted">Nothing found.</span>}
    </div>
  );
}

/** GD11: LIMITATIONS and DATA_MAINTENANCE read inside the app. */
export function DocsButtons() {
  const [open, setOpen] = useState<'limitations' | 'maintenance' | null>(null);
  const md = open === 'limitations' ? limitationsMd : maintenanceMd;
  const blocks = useMemo(() => (open ? parseDoc(md) : []), [open, md]);
  return (
    <>
      <button className="btn sm" onClick={() => setOpen('limitations')} data-testid="doc-limitations"><BookOpen size={13} /> Read the limitations here</button>
      <button className="btn sm" onClick={() => setOpen('maintenance')} data-testid="doc-maintenance"><BookOpen size={13} /> Read the data maintenance guide here</button>
      {open && (
        <Modal title={open === 'limitations' ? 'Limitations' : 'Data maintenance'} onClose={() => setOpen(null)} size="wide" testId="doc-modal" footer={<button className="btn primary" onClick={() => setOpen(null)}>Close</button>}>
          <div className="stack tight" style={{ maxHeight: '60vh', overflow: 'auto' }}>
            {blocks.map((b, i) =>
              b.kind === 'h' ? <h3 key={i} style={{ margin: '8px 0 0' }}>{b.text}</h3> : b.kind === 'li' ? <div key={i} className="small" style={{ paddingLeft: 14 }}>• {b.text}</div> : <p key={i} className="small" style={{ margin: 0 }}>{b.text}</p>,
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

const PAGE = 48;

/** GD2 (Relics part) and GD9: the relic pieces with their pictures. Bosses are added later by the lead. */
export function RelicsTab() {
  const go = useUi((s) => s.go);
  const [text, setText] = useState('');
  const [slot, setSlot] = useState<RelicSlot | null>(null);
  const [rarity, setRarity] = useState<RelicRarity | null>(null);
  const [shown, setShown] = useState(PAGE);
  const items = useMemo(() => sortRelics(filterRelics(relicData.items, { text, slot: slot ?? undefined, rarity: rarity ?? undefined, })), [text, slot, rarity]);
  return (
    <div className="stack" data-testid="relics-tab">
      <div className="row wrap" style={{ gap: 8 }}>
        <input className="input kbd-search" placeholder="Search relics…" value={text} onChange={(e) => { setText(e.target.value); setShown(PAGE); }} data-testid="relics-tab-search" />
        {RELIC_SLOTS.map((s) => (
          <button key={s} className={`chip ${slot === s ? 'on' : ''}`} onClick={() => { setSlot(slot === s ? null : s); setShown(PAGE); }}>{SLOT_LABEL[s]}</button>
        ))}
        {RELIC_RARITIES.map((r) => (
          <button key={r} className={`chip ${rarity === r ? 'on' : ''}`} onClick={() => { setRarity(rarity === r ? null : r); setShown(PAGE); }}>{RARITY_LABEL[r]}</button>
        ))}
        <span className="small muted" data-testid="relics-tab-count">{items.length} of {relicData.items.filter(isRelicListed).length}</span>
        <button className="btn sm" onClick={() => go('relics')} data-testid="relics-tab-page-link">Open the Relics page</button>
      </div>
      <div className="gd-relic-grid">
        {items.slice(0, shown).map((r) => (
          <div key={r.id} className="card tight row" data-testid="relics-tab-item" style={{ gap: 8 }}>
            <RelicPicture item={r} size={48} />
            <div className="stack tight" style={{ minWidth: 0 }}>
              <b className="ellipsis">{r.name}</b>
              <span className="small muted">{SLOT_LABEL[r.slot]} · {RARITY_LABEL[r.rarity]}{r.sortieOnly ? ' · Sortie' : r.jointOnly ? ' · Joint Operation' : ''}</span>
            </div>
          </div>
        ))}
      </div>
      {items.length > shown && <div><button className="btn" onClick={() => setShown(shown + PAGE)} data-testid="relics-tab-more">Show more</button></div>}
      {items.length === 0 && <p className="muted small">No relic matches.</p>}
    </div>
  );
}

export { toCsv };
