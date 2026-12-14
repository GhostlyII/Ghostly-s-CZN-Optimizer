import { ChevronLeft, ChevronRight, LayoutGrid, Search, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { accountBuildRanks } from '../../domain/calc/accountRanks';
import { attentionScore } from '../../domain/calc/pageViews';
import { accountPriority } from '../../domain/calc/priority';
import type { AttributeId, CharacterDef } from '../../domain/types';
import { useApp } from '../../state/store';
import { favoritesFirst } from '../favorites';
import { readPref } from '../pagePrefs';
import { useStatView } from '../statView';
import { AttrDot, Avatar, Modal, Toggle } from './common';
import '../styles/laneA.css';

/** The Characters page's own sort (saved on this PC), read here so the strip shows the same order; favourites come first. */
function useStripOrder(): CharacterDef[] {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const statView = useStatView();
  const sort = readPref<string>('czno.charactersSort', 'name', (v): v is string => typeof v === 'string');
  const needsRanks = sort === 'build' || sort === 'priority';
  const scores = useMemo(() => (needsRanks ? accountBuildRanks(gd, account, statView) : null), [needsRanks, gd, account, statView]);
  const priority = useMemo(() => (scores ? accountPriority(gd, account, scores) : []), [gd, account, scores]);
  const gear = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of account.inventory) if (f.equippedBy) m.set(f.equippedBy, (m.get(f.equippedBy) ?? 0) + 1);
    return m;
  }, [account.inventory]);
  return useMemo(() => {
    const byName = (a: CharacterDef, b: CharacterDef) => a.name.localeCompare(b.name);
    const sorted = [...gd.characters].sort((a, b) => {
      if (sort === 'rarity') return b.rarity - a.rarity || byName(a, b);
      if (sort === 'attribute') return a.attribute.localeCompare(b.attribute) || byName(a, b);
      if (sort === 'gear') return (gear.get(b.id) ?? 0) - (gear.get(a.id) ?? 0) || byName(a, b);
      if (sort === 'build') return (scores?.get(b.id)?.percent ?? -1) - (scores?.get(a.id)?.percent ?? -1) || byName(a, b);
      if (sort === 'priority') return priority.indexOf(a.id) - priority.indexOf(b.id);
      if (sort === 'attention') {
        const need = (id: string) => attentionScore({ owned: !!account.characters[id]?.owned, pieces: gear.get(id) ?? 0, level: account.characters[id]?.level ?? null, promotion: account.characters[id]?.promotion ?? null });
        return need(b.id) - need(a.id) || byName(a, b);
      }
      return byName(a, b);
    });
    return favoritesFirst(sorted, account.characters);
  }, [gd.characters, sort, gear, scores, priority, account.characters]);
}

/**
 * The strip at the top of the Optimizer and the Character page: your owned characters in the Characters page order (favourites first), the
 * current one highlighted. Click = switch (the page's own switch); the mouse wheel, Left / Right and the two buttons scroll; "All characters"
 * opens the full grid.
 */
export function CharacterStrip({ characterId, onSelect }: { characterId: string | null; onSelect(id: string): void }) {
  const owned = useApp((s) => s.account.characters);
  const ordered = useStripOrder();
  const list = useMemo(() => ordered.filter((c) => owned[c.id]?.owned || c.id === characterId), [ordered, owned, characterId]);
  const scroller = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const [edge, setEdge] = useState({ left: false, right: false });

  const measure = () => {
    const el = scroller.current;
    if (el) setEdge({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  };
  // The current character scrolls into view (inside the strip only; the page does not move).
  useEffect(() => {
    const el = scroller.current;
    const cur = el?.querySelector<HTMLElement>('[aria-current="true"]');
    if (el && cur) el.scrollLeft = Math.max(0, cur.offsetLeft - el.offsetLeft - el.clientWidth / 2 + cur.offsetWidth / 2);
    measure();
  }, [characterId, list.length]);
  // The strip's width changes with the window and the layout: look again whether either edge has more to scroll.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The mouse wheel scrolls sideways; a listener of our own, because the wheel handler React adds cannot cancel the page scroll.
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
  const by = (dir: 1 | -1) => scroller.current?.scrollBy?.({ left: dir * Math.max(160, (scroller.current?.clientWidth ?? 400) * 0.7), behavior: 'smooth' });
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const items = [...(scroller.current?.querySelectorAll<HTMLElement>('.cstrip-item') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const next = items[Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowRight' ? 1 : -1)))];
    next?.focus();
    next?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <div className="cstrip" data-testid="char-strip">
      <button type="button" className="btn sm cstrip-all" onClick={() => setAll(true)} data-testid="char-strip-all" title="Every character">
        <LayoutGrid size={14} /> All characters
      </button>
      <button type="button" className="btn ghost sm icon cstrip-arrow" onClick={() => by(-1)} disabled={!edge.left} aria-label="Scroll characters left" data-testid="char-strip-left">
        <ChevronLeft size={16} />
      </button>
      <div ref={scroller} className="cstrip-scroll" role="group" aria-label="Your characters. Left and Right move between them." onScroll={measure} onKeyDown={onKeyDown} data-testid="char-strip-list">
        {list.length === 0 && <span className="small muted" style={{ padding: '0 8px' }}>No owned characters yet. Open All characters.</span>}
        {list.map((c) => {
          const fav = owned[c.id]?.favorite;
          return (
            <button key={c.id} type="button" className={`cstrip-item attr-${c.attribute} ${c.id === characterId ? 'on' : ''}`} aria-current={c.id === characterId ? 'true' : undefined} title={c.name} aria-label={c.name} onClick={() => onSelect(c.id)} data-testid={`char-strip-${c.id}`}>
              <Avatar character={c} size={38} />
              <span className="cstrip-name">{c.name}</span>
              {fav && <Star size={10} className="cstrip-fav" fill="currentColor" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <button type="button" className="btn ghost sm icon cstrip-arrow" onClick={() => by(1)} disabled={!edge.right} aria-label="Scroll characters right" data-testid="char-strip-right">
        <ChevronRight size={16} />
      </button>
      {all && (
        <AllCharacters
          current={characterId}
          onClose={() => setAll(false)}
          onSelect={(id) => {
            setAll(false);
            onSelect(id);
          }}
        />
      )}
    </div>
  );
}

/** Every character in one grid: owned first, "Show unowned" adds the rest; a search box and attribute chips narrow it. Esc closes. */
function AllCharacters({ current, onSelect, onClose }: { current: string | null; onSelect(id: string): void; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const owned = useApp((s) => s.account.characters);
  const ordered = useStripOrder();
  const [q, setQ] = useState('');
  const [attrs, setAttrs] = useState<AttributeId[]>([]);
  const [showUnowned, setShowUnowned] = useState(false);
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    const ok = (c: CharacterDef) => (!k || `${c.name} ${c.class} ${c.attribute}`.toLowerCase().includes(k)) && (!attrs.length || attrs.includes(c.attribute));
    const mine = ordered.filter((c) => owned[c.id]?.owned && ok(c));
    return showUnowned ? [...mine, ...ordered.filter((c) => !owned[c.id]?.owned && ok(c))] : mine;
  }, [ordered, owned, q, attrs, showUnowned]);
  return (
    <Modal title="All characters" size="wide" onClose={onClose} testId="char-strip-overlay">
      <div className="stack">
        <div className="row wrap" style={{ gap: 8 }}>
          <label className="row cstrip-search" style={{ gap: 6 }}>
            <Search size={14} />
            <input className="input sm" placeholder="Search characters" aria-label="Search characters" value={q} onChange={(e) => setQ(e.target.value)} data-testid="char-strip-search" />
          </label>
          {gd.attributes.map((a) => (
            <button key={a.id} type="button" className={`chip ${attrs.includes(a.id) ? 'on' : ''}`} aria-pressed={attrs.includes(a.id)} onClick={() => setAttrs(attrs.includes(a.id) ? attrs.filter((x) => x !== a.id) : [...attrs, a.id])} data-testid={`char-strip-attr-${a.id}`}>
              <AttrDot attr={a.id} size={14} /> {a.name}
            </button>
          ))}
          <Toggle checked={showUnowned} onChange={setShowUnowned} label="Show unowned" testId="char-strip-unowned" />
        </div>
        <div className="cstrip-grid" data-testid="char-strip-grid">
          {shown.map((c) => (
            <button key={c.id} type="button" className={`cstrip-tile attr-${c.attribute} ${c.id === current ? 'on' : ''} ${owned[c.id]?.owned ? '' : 'unowned'}`} onClick={() => onSelect(c.id)} title={c.name} data-testid={`char-strip-tile-${c.id}`}>
              <Avatar character={c} size={56} />
              <span className="cstrip-name">{c.name}</span>
            </button>
          ))}
          {shown.length === 0 && <span className="small muted">No character matches.</span>}
        </div>
      </div>
    </Modal>
  );
}
