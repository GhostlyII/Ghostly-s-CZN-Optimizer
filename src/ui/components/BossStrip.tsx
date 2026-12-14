import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { entryLabel, liveSeasonNumber, phaseSummary, type BossEntry } from '../../domain/teams/bosses';
import { useApp } from '../../state/store';
import '../styles/phase3.css';
import '../styles/teamsLayout.css';
import { AttrDot, GameImage } from './common';

export function stripEdges(scrollLeft: number, clientWidth: number, scrollWidth: number) {
  return { left: scrollLeft > 2, right: scrollLeft + clientWidth < scrollWidth - 2 };
}

/** Where to scroll so the selected card is centred; null when it is already fully visible (no jump on click) or the strip has no width. */
export function stripScrollTarget(cur: { left: number; width: number }, view: { scrollLeft: number; width: number }): number | null {
  if (view.width <= 0) return null;
  if (cur.left >= view.scrollLeft && cur.left + cur.width <= view.scrollLeft + view.width) return null;
  return Math.max(0, Math.round(cur.left - view.width / 2 + cur.width / 2));
}

/** One row of boss cards with arrows (like the character strip). The selected boss scrolls into view inside the strip only. */
export function BossStrip(props: { entries: BossEntry[]; selectedId: string | null; onPick(e: BossEntry | null): void }) {
  const gd = useApp((s) => s.gd);
  const live = liveSeasonNumber();
  const attrName = (a: string) => gd.attributes.find((x) => x.id === a)?.name ?? a;
  const scroller = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const listKey = useMemo(() => props.entries.map((e) => e.id).join('|'), [props.entries]);
  const lastKey = useRef(listKey);

  const measure = () => {
    const el = scroller.current;
    if (el) setEdge(stripEdges(el.scrollLeft, el.clientWidth, el.scrollWidth));
  };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (lastKey.current !== listKey) {
      lastKey.current = listKey;
      el.scrollLeft = 0;
    }
    const cur = el.querySelector<HTMLElement>('[aria-current="true"]');
    if (cur) {
      const to = stripScrollTarget({ left: cur.offsetLeft, width: cur.offsetWidth }, { scrollLeft: el.scrollLeft, width: el.clientWidth });
      if (to !== null) el.scrollLeft = to;
    }
    measure();
  }, [props.selectedId, listKey]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The mouse wheel scrolls sideways (own listener: React's cannot cancel the page scroll).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const by = (dir: 1 | -1) => scroller.current?.scrollBy?.({ left: dir * Math.max(240, (scroller.current?.clientWidth ?? 400) * 0.8), behavior: 'smooth' });
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    const items = [...(scroller.current?.querySelectorAll<HTMLElement>('.boss-card') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const idx = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowRight' ? 1 : -1)));
    const next = items[idx];
    next?.focus();
    next?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <div className="boss-strip" data-testid="boss-strip">
      <button type="button" className="btn ghost sm icon boss-strip-arrow" onClick={() => by(-1)} disabled={!edge.left} aria-label="Scroll bosses left" data-testid="boss-strip-left">
        <ChevronLeft size={16} />
      </button>
      <div ref={scroller} className="boss-strip-scroll" role="list" aria-label="Bosses. Left and Right move between them." onScroll={measure} onKeyDown={onKeyDown} data-testid="boss-strip-list">
        {props.entries.map((e) => {
          const on = props.selectedId === e.id;
          return (
            <button key={e.id} type="button" role="listitem" className={`boss-card ${on ? 'on' : ''}`} aria-pressed={on} aria-current={on ? 'true' : undefined} onClick={() => props.onPick(on ? null : e)} data-testid={`boss-${e.id}`} title={`${e.name}, ${entryLabel(e)}. Weakness: ${phaseSummary(e, attrName)} (the attribute the game recommends for this fight).`}>
              <span className="boss-face">
                <GameImage path={e.picture} alt={e.name}>
                  <span className="boss-face-fallback">{e.name.slice(0, 1)}</span>
                </GameImage>
              </span>
              <span className="boss-text">
                <span className="boss-name ellipsis">{e.name}</span>
                <span className="tiny faint ellipsis">
                  {entryLabel(e)}
                  {e.form && <span> · {e.form}</span>}
                  {e.season === live && <span className="boss-live"> · current</span>}
                </span>
                <span className="boss-weak">
                  {e.attributes.length ? e.attributes.map((a) => <AttrDot key={a} attr={a} size={16} />) : <span className="tiny faint">weakness unknown</span>}
                  <span className="tiny muted ellipsis">{e.attributes.length ? phaseSummary(e, attrName) : ''}</span>
                </span>
              </span>
            </button>
          );
        })}
        {props.entries.length === 0 && <p className="small faint boss-strip-empty">No boss matches these filters.</p>}
      </div>
      <button type="button" className="btn ghost sm icon boss-strip-arrow" onClick={() => by(1)} disabled={!edge.right} aria-label="Scroll bosses right" data-testid="boss-strip-right">
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
