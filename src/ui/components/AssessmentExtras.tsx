import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PieceAssessment } from '../../domain/calc/assessment';
import { olderThanDays, reasonChip } from '../../domain/calc/pageViews';
import { buildsDate, dataDates } from '../../domain/gameData/dataDates';
import { useApp } from '../../state/store';
import { Avatar, InfoTip } from './common';
import '../styles/phase1.css';

/** Guide pages older than this many days get a warning badge, and an import older than IMPORT_STALE_DAYS (the app's own thresholds, not game facts). */
export const GUIDE_STALE_DAYS = 60;
export const IMPORT_STALE_DAYS = 14;

/**
 * AS10: data freshness as small badges: the game-data version, each guide's read date and the last import. A badge turns to a warning when it is old
 * by the thresholds above. The app cannot know the current game version, so nothing here says the data is behind the game.
 */
export function FreshnessBadges({ lastImportAt, now = Date.now(), tip }: { lastImportAt: string | null; now?: number; tip?: ReactNode }) {
  const gd = useApp((s) => s.gd);
  const d = dataDates(gd);
  const builds = buildsDate(d);
  const buildsOld = builds ? olderThanDays(builds, GUIDE_STALE_DAYS, now) : false;
  const importOld = olderThanDays(lastImportAt, IMPORT_STALE_DAYS, now);
  return (
    <div className="row wrap as-fresh" style={{ gap: 6 }} data-testid="assess-freshness">
      <span className="badge" title="The game files the stats and sets come from">
        Game version {d.version}
      </span>
      {builds && (
        <span className={`badge ${buildsOld ? 'warn' : 'ok'}`} title={buildsOld ? `The game data the builds come from is more than ${GUIDE_STALE_DAYS} days old` : 'The game data the builds come from is recent'} data-testid="fresh-builds">
          Builds from game data {builds}
          {buildsOld ? ' (old)' : ''}
        </span>
      )}
      <span className={`badge ${importOld ? 'warn' : 'ok'}`} title={lastImportAt ? `Your pieces were last imported ${new Date(lastImportAt).toLocaleDateString()}` : 'No import recorded in this profile'} data-testid="fresh-import">
        {lastImportAt ? `Pieces imported ${new Date(lastImportAt).toLocaleDateString()}` : 'No import recorded'}
        {lastImportAt && importOld ? ` (more than ${IMPORT_STALE_DAYS} days ago)` : ''}
      </span>
      {tip && <InfoTip>{tip}</InfoTip>}
    </div>
  );
}

/** AS6: the character a piece suits best as an avatar chip with its potential (now, average, best after the remaining upgrades; 0-100). */
export function BestForChip({ a }: { a: PieceAssessment }) {
  const gd = useApp((s) => s.gd);
  // The character grid opens as a pop-over pinned next to its button (5.0.125): the table never moves; Esc, a click outside or scrolling closes it.
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const open = !!at;
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = () => setAt(null);
    const down = (e: MouseEvent) => { if (!pop.current?.contains(e.target as Node) && !(e.target as Element | null)?.closest?.('.ss-list')) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // Scrolling the page closes it (the anchor moves); scrolling the pop-over's own list does not.
    const scroll = (e: Event) => { if (!pop.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', close); };
  }, [open]);
  const c = a.bestFor ? gd.characterById[a.bestFor] : null;
  if (!c) return <span className="muted small">nobody</span>;
  const others = Math.max(0, a.suits.filter((id) => id !== a.bestFor).length);
  const names = a.suits.map((id) => gd.characterById[id]?.name ?? id);
  return (
    <div className="best-for" data-testid="assess-bestfor">
      <div className="row" style={{ gap: 6 }}>
        <Avatar character={c} size={26} />
        <div className="stack tight" style={{ minWidth: 0 }}>
          <b className="small ellipsis" title={c.name}>
            {c.name}
          </b>
          <span className="potential-bar" title={`Potential for ${c.name} (0-100): current ${a.now}, typical after upgrades ${a.average}, best case ${a.best}`} data-testid="potential-bar">
            <span className="potential-best" style={{ width: `${Math.min(100, a.best)}%` }} />
            <span className="potential-avg" style={{ width: `${Math.min(100, a.average)}%` }} />
            <span className="potential-now" style={{ width: `${Math.min(100, a.now)}%` }} />
          </span>
        </div>
      </div>
      <div className="tiny muted num">
        Potential for {c.name} (0-100): current {a.now} · typical after upgrades {a.average} · best case {a.best}
        {others > 0 && (
          <>
            {' · '}
            <button type="button" className="btn ghost sm best-for-more" aria-expanded={open} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); if (open) return setAt(null); const r = e.currentTarget.getBoundingClientRect(); setAt({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 340)) }); }} title={`Also suits: ${names.slice(1).join(', ')}`} data-testid="bestfor-more">
              {others} other{others === 1 ? '' : 's'}: {names.slice(1, 3).join(', ')}{others > 2 ? '…' : ''}
            </button>
          </>
        )}
      </div>
      {open && (
        <div ref={pop} className="best-for-grid best-for-pop" style={{ top: at!.top, left: at!.left }} role="dialog" aria-label={`Characters ${c.name}'s piece suits`} data-testid="bestfor-grid">
          {a.suits.map((id) => {
            const ch = gd.characterById[id];
            return ch ? (
              <div key={id} className="best-for-cell" title={ch.name}>
                <Avatar character={ch} size={30} />
                <span className="tiny ellipsis">{ch.name}</span>
              </div>
            ) : null;
          })}
        </div>
      )}
    </div>
  );
}

/** AS5: the reasons as short chips; the whole sentences show on expand. */
export function ReasonChips({ reasons }: { reasons: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="assess-why">
      <div className="row wrap" style={{ gap: 4 }}>
        {reasons.map((r, i) => (
          <span key={i} className="reason-chip" title={r} data-testid="reason-chip">
            {reasonChip(r)}
          </span>
        ))}
        <button className="btn sm ghost reason-more" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="reason-toggle">
          {open ? 'Less' : 'Details'}
        </button>
      </div>
      {open && (
        <ul className="small muted reason-details" style={{ margin: '4px 0 0', paddingLeft: 16 }} data-testid="reason-details">
          {reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
