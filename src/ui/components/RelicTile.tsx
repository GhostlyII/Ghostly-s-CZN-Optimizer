import { Heart, Shield, Swords, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  CHAOS_WORLDS,
  chaosWorldName,
  chaosWorldNumber,
  encounterWords,
  hasUnknownChaosSource,
  monstersFor,
  RARITY_LABEL,
  relicSourceBadge,
  relicStatsByStar,
  SLOT_LABEL,
  STAT_LABEL,
  starLabel,
  type RelicItem,
  type RelicLine,
  type RelicStat,
} from '../../domain/relics/relics';
import { shownText } from '../../domain/gameText';
import { KeywordText } from './KeywordText';
import { RelicPicture } from './RelicPicture';
import { RELIC_DRAG } from './RelicCompareTray';
import '../styles/relicTile.css';

export const STAT_ICON: Record<RelicStat, typeof Swords> = { attack: Swords, defense: Shield, health: Heart };

/** True when the shown text already states its own limit ("2 times per turn", "max 3", "cannot stack"), so the grey frequency note would repeat it. */
export function textStatesLimit(text: string): boolean {
  return /\d+\s+times?\s+per\s+(turn|battle)/i.test(text) || /\(max\.?\s*\d|\bmax(imum)?\s+\d+\s+(times|stacks)|cannot stack|can't stack|does not stack|once per (turn|battle)/i.test(text);
}

/** The frequency note to append after a line, or null when the text already says it. */
export function lineFrequency(line: RelicLine): string | null {
  return line.frequency && !textStatesLimit(shownText(line)) ? line.frequency : null;
}

/** One effect line: a Self or Team bar, the text with its keywords and bold numbers, then the condition and how often. */
export function LineView({ line }: { line: RelicLine }) {
  const freq = lineFrequency(line);
  const hint = line.scope === 'self' && line.scopeHint === 'team';
  const title =
    line.scope === 'team'
      ? 'Team effect: the text says ally or allies.'
      : hint
        ? 'Self effect. The text does not say ally, but the effect data targets an ally (for example the Combatant with the highest Stress). Shown as self.'
        : 'Self effect: the text does not say ally, so it works on the wearer.';
  return (
    <li className={`relic-line ${line.scope}`} data-testid="relic-line">
      <span className={`relic-bar ${line.scope}`} title={title} aria-label={line.scope === 'team' ? 'Team' : 'Self'} data-testid={`relic-scope-${line.scope}`} />
      <span>
        <KeywordText text={shownText(line)} keywords={line.keywords} skip={line.createdCards} />
        {line.condition && <span className="small muted"> ({line.condition})</span>}
        {freq && <span className="small muted"> · {freq}</span>}
      </span>
    </li>
  );
}

/**
 * Where a piece is found, for the Slot · World line (and the list badge). `world` is the Chaos world the screen is showing ('all' / '' = every world, 'general', or a world id).
 * One function with the popup's source badge (round 3b): relicSourceBadge, so both agree on the order (newest first), the General rule and a saved piece outside the picked world.
 */
export function relicWorldInfo(item: RelicItem, world: string = 'all'): { text: string; title: string } {
  return relicSourceBadge(item, world || 'all');
}

/** The world as a badge (list view). */
export function WorldBadge({ item, world }: { item: RelicItem; world?: string }) {
  const w = relicWorldInfo(item, world);
  return (
    <span className="badge info relic-world" title={w.title} data-testid="relic-world-badge">
      {w.text}
    </span>
  );
}

export type TileEffects = 'show' | 'toggle' | 'hidden';

export interface RelicTileProps {
  item: RelicItem;
  testId?: string;
  /** Star grade of the stat shown on the stat row (1 to 5, default 5). */
  star?: number;
  /** show: the effect lines sit below; toggle: a click on the card opens them (closed at first); hidden: none (a popover shows them). */
  effects?: TileEffects;
  defaultOpen?: boolean;
  /** Clip the effect text after three lines (fade) and offer a Details button that opens the whole card as an overlay (Relics page). */
  clamp?: boolean;
  /** Top-right: Compare chip, Change button. */
  actions?: ReactNode;
  /** After the rarity tag: New, ban tags, Fits / BiS badges. */
  badges?: ReactNode;
  /** Small text left of the value in the stat row, e.g. "5★". */
  statNote?: ReactNode;
  footer?: ReactNode;
  /** Wraps the picture and name block (a popover button on the Suggested relics). */
  wrapFace?: (face: ReactNode) => ReactNode;
  /** Drag onto the Relics comparison panel. */
  drag?: boolean;
  title?: string;
  className?: string;
  /** The Chaos world the screen shows ('all', 'general' or a world id): the Slot · World line and the obtain section follow it. */
  world?: string;
}

/**
 * One relic card for every surface (Relics page, Suggested relics, Save Data; 2026-12-12): the picture on a rarity tint, the name in the
 * rarity colour, "Slot · World", a rarity tag, the main stat at 5 stars and the effect lines. Extras go in the actions / badges / footer slots.
 */
/** "Every Chaos world", "Every Chaos world except X", else up to three world chips and "+N". */
export function obtainWorldChips(worlds: string[]): { all: string | null; chips: string[]; more: number; every?: string[] } {
  const sorted = [...new Set(worlds)].sort((a, b) => chaosWorldNumber(a) - chaosWorldNumber(b) || a.localeCompare(b));
  const missing = CHAOS_WORLDS.filter((w) => !sorted.includes(w));
  if (CHAOS_WORLDS.length > 0 && missing.length === 0) return { all: 'Every Chaos world', chips: [], more: 0 };
  if (CHAOS_WORLDS.length > 2 && missing.length === 1) return { all: `Every Chaos world except ${chaosWorldName(missing[0])}`, chips: [], more: 0 };
  return { all: null, chips: sorted.slice(0, 3).map((w) => chaosWorldName(w)), more: Math.max(0, sorted.length - 3), every: sorted.map((w) => chaosWorldName(w)) };
}

/** Unknown Chaos sources still need a Details button, even for short effects. */
export function hasObtainInfo(item: RelicItem): boolean {
  const o = item.obtain;
  if (hasUnknownChaosSource(item)) return true;
  if (!o) return false;
  return encounterWords(o.encounterTypes).length > 0 || o.delangShop || o.worlds.length > 0 || monstersFor(item, null).length > 0;
}

/** "How to obtain" for a piece (Details overlay and relic popover): unknown Chaos sources are explicit. Sources and worlds are chips; monster drops are collapsed. */
export function ObtainSection({ item, testId = 'relic-obtain', world = 'all' }: { item: RelicItem; testId?: string; world?: string }) {
  const [open, setOpen] = useState(false);
  // the owner 2026-12-13: "+N" opens the remaining worlds instead of hiding them behind a hover title.
  const [allWorlds, setAllWorlds] = useState(false);
  const o = item.obtain;
  if (hasUnknownChaosSource(item)) {
    return (
      <div className="rsec rtile-obtain small" data-testid={testId} data-no-toggle>
        <div className="rsec-h">How to obtain</div>
        <div className="rtext">Unknown</div>
      </div>
    );
  }
  if (!o) return null;
  const sources = [...encounterWords(o.encounterTypes), ...(o.delangShop ? ['Delang Shop'] : [])];
  const worlds = obtainWorldChips(o.worlds);
  const hasWorlds = o.worlds.length > 0;
  const byWorld = o.monsterDropsByWorld;
  const specific = CHAOS_WORLDS.includes(world);
  const here = specific ? monstersFor(item, world) : [];
  const drops = [...monstersFor(item, null)];
  if (!sources.length && !hasWorlds && !drops.length) return null;
  const grouped = byWorld
    ? Object.keys(byWorld).sort((a, b) => chaosWorldNumber(a) - chaosWorldNumber(b)).map((w) => ({ world: chaosWorldName(w), list: [...byWorld[w]].sort((a, b) => a.localeCompare(b)) })).filter((g) => g.list.length > 0)
    : [{ world: '', list: [...drops].sort((a, b) => a.localeCompare(b)) }];
  // Names in the flat list that no world confirms (an empty or partial per-world map) sit in their own group, never silently dropped (round 3b).
  const known = new Set(grouped.flatMap((g) => g.list));
  const unconfirmed = byWorld ? drops.filter((m) => !known.has(m)).sort((a, b) => a.localeCompare(b)) : [];
  const groups = unconfirmed.length ? [...grouped, { world: 'World not confirmed', list: unconfirmed }] : grouped;
  return (
    <div className="rsec rtile-obtain small" data-testid={testId} data-no-toggle>
      <div className="rsec-h">How to obtain</div>
      {(sources.length > 0 || hasWorlds) && (
        <div className="obtain-chips" data-testid="obtain-chips">
          {sources.map((x) => <span key={x} className="obtain-chip rchip">{x}</span>)}
          {worlds.all ? <span className="obtain-chip rchip" data-testid="obtain-worlds">{worlds.all}</span> : (allWorlds && worlds.every ? worlds.every : worlds.chips).map((x) => <span key={x} className="obtain-chip rchip" data-testid="obtain-world-chip">{x}</span>)}
          {worlds.more > 0 && (
            <button type="button" className="obtain-chip rchip obtain-more" onClick={(e) => { e.stopPropagation(); setAllWorlds(!allWorlds); }} title={allWorlds ? 'Show fewer worlds' : `Show the other ${worlds.more}: ${o.worlds.map((w) => chaosWorldName(w)).slice(3).join(', ')}`} aria-expanded={allWorlds} data-testid="obtain-more">
              {allWorlds ? 'Less' : `+${worlds.more} more`}
            </button>
          )}
        </div>
      )}
      {here.length > 0 ? (
        <div className="rtext" data-testid="obtain-drops-here">Drops in {chaosWorldName(world)} from: {here.join(', ')}</div>
      ) : specific ? (
        // A picked world with no drop recorded for it never falls back to the other worlds' monsters.
        drops.length > 0 && <div className="rtext" data-testid="obtain-drops-none">No drops recorded in {chaosWorldName(world)}</div>
      ) : (
        drops.length > 0 && (
          <details className="obtain-details" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)} data-testid="obtain-drops-details">
            <summary data-testid="obtain-drops-toggle">Drops from {drops.length} monster{drops.length === 1 ? '' : 's'}</summary>
            {open && (
              <div className="obtain-drops" data-testid="obtain-drops">
                {groups.map((g) => (
                  <div key={g.world || 'all'}>
                    {g.world && <div className="tiny muted">{g.world}</div>}
                    <div className="obtain-chips">{g.list.map((m) => <span key={m} className="obtain-chip rchip">{m}</span>)}</div>
                  </div>
                ))}
              </div>
            )}
          </details>
        )
      )}
    </div>
  );
}

export function RelicTile({ item, testId, star = 5, effects = 'show', defaultOpen = false, clamp = false, actions, badges, statNote, footer, wrapFace, drag = false, title, className, world: worldPick = 'all' }: RelicTileProps) {
  const stars = relicStatsByStar(item.slot, item.rarity);
  const at = stars[Math.min(Math.max(star, 1), stars.length) - 1];
  const StatIcon = STAT_ICON[at.stat];
  const world = relicWorldInfo(item, worldPick);
  const [open, setOpen] = useState(defaultOpen);
  const [more, setMore] = useState(false);
  const effectsRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const [overflows, setOverflows] = useState(false);
  const toggle = effects === 'toggle';
  const showLines = effects === 'show';
  const overlayOpen = toggle ? open : more;
  const setOverlay = (v: boolean) => (toggle ? setOpen(v) : setMore(v));
  // Keep How to obtain accessible even when the effect text fits.
  const hasDetails = toggle || (effects === 'show' && clamp && (overflows || hasObtainInfo(item)));
  // Measured overflow of the clipped effects area: Details and the fade appear only when the text really does not fit.
  useLayoutEffect(() => {
    const el = effectsRef.current;
    if (!el || !clamp || overlayOpen) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [item, overlayOpen, clamp]);
  // The overlay is rendered through a portal to document.body (so no scroll container clips it). Round 6 (the owner 2026-12-12): it opens BELOW the card
  // like the Suggested relic pop-up (the card stays visible), left aligned, at most 380 px wide, and flips above the card when the space below is
  // too small. It follows the card on scroll and resize.
  const place = () => {
    const root = rootRef.current;
    const el = overlayRef.current;
    if (!root || !el) return;
    const r = root.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, 300), 380, window.innerWidth - 16);
    el.style.width = `${width}px`;
    el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 8 - width))}px`;
    // The dialog never grows past the viewport: it scrolls inside, with Close pinned to its bottom (the drops disclosure can make it taller after it opened).
    el.style.maxHeight = `${window.innerHeight - 16}px`;
    const h = el.offsetHeight;
    const gap = 6;
    const roomBelow = window.innerHeight - r.bottom - gap - 8;
    const roomAbove = r.top - gap - 8;
    const flip = h > roomBelow && roomAbove > roomBelow;
    const want = flip ? r.top - gap - h : r.bottom + gap;
    el.style.top = `${Math.max(8, Math.min(want, window.innerHeight - 8 - h))}px`;
    el.dataset.flip = flip ? 'up' : 'down';
  };
  useLayoutEffect(() => {
    if (!overlayOpen) return;
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    // The overlay's own size changes (the drops disclosure opens): place it again so Close stays on screen.
    const ro = typeof ResizeObserver === 'undefined' || !overlayRef.current ? null : new ResizeObserver(() => place());
    if (ro && overlayRef.current) ro.observe(overlayRef.current);
    return () => {
      ro?.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayOpen]);
  // Focus moves into the overlay on open and returns to the Details button on any close.
  useEffect(() => {
    if (overlayOpen) {
      const el = overlayRef.current;
      const first = el?.querySelector<HTMLElement>('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      (first ?? el)?.focus({ preventScroll: true });
    } else if (wasOpen.current) detailsRef.current?.focus({ preventScroll: true });
    wasOpen.current = overlayOpen;
  }, [overlayOpen]);
  // A click outside the card and its overlay closes it.
  useEffect(() => {
    if (!overlayOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!rootRef.current?.contains(t) && !overlayRef.current?.contains(t) && !(t as Element | null)?.closest?.('.ss-list')) setOverlay(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayOpen, toggle]);
  // Escape is handled on the overlay itself and stops there, so a popover nested in it (or a window listener) does not also close.
  const onOverlayKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    setOverlay(false);
  };
  const statTitle = `Stat by star: ${stars.map((s, i) => `${starLabel(i + 1)}★ ${s.value}${s.exact ? '' : '*'}`).join(' · ')}${stars.some((s) => !s.exact) ? '. * Estimated: the value ends in .5 and the game may round it up or down' : ''}`;
  const face = (
    <>
      <span className="rtile-pic"><RelicPicture item={item} size={56} /></span>
      <span className="rtile-main">
        <b className="rtile-name" title={clamp ? item.name : undefined}>{item.name}</b>
        <span className="rtile-meta">
          <span>{SLOT_LABEL[item.slot]}</span>
          <span aria-hidden="true"> · </span>
          <span title={world.title} data-testid="relic-world-badge">{world.text}</span>
        </span>
        <span className="rtile-tags">
          <span className={`badge rarity-badge-${item.rarity}`} data-testid="relic-rarity-tag">{RARITY_LABEL[item.rarity]}</span>
          {badges}
        </span>
        <span className="rtile-stat" data-testid="relic-stats" title={statTitle}>
          <StatIcon size={13} aria-hidden="true" />
          <span>{STAT_LABEL[at.stat]}</span>
          {statNote}
          <b className="rtile-stat-value">
            {at.value}
            {at.exact ? '' : '*'}
          </b>
        </span>
      </span>
    </>
  );
  const onCardClick = (e: React.MouseEvent) => {
    if (!toggle) return;
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea, [data-no-toggle]')) return;
    setOpen((o) => !o);
  };
  const lines = (
    <ul className="relic-lines" data-testid="relic-tile-effects" data-no-toggle>
      {item.lines.map((l, i) => (
        <LineView key={i} line={l} />
      ))}
    </ul>
  );
  const overlayLines = (
    <ul className="relic-lines" data-testid="relic-tile-effects-full" data-no-toggle>
      {item.lines.map((l, i) => (
        <LineView key={i} line={l} />
      ))}
    </ul>
  );
  return (
    <div
      ref={rootRef}
      className={`rtile rtile-${effects} rarity-${item.rarity} ${clamp ? 'rtile-fixed' : ''} ${toggle ? 'rtile-toggle' : ''} ${overlayOpen ? 'rtile-open' : ''} ${className ?? ''}`}
      data-testid={testId}
      draggable={drag || undefined}
      onDragStart={drag ? (e) => { e.dataTransfer.setData(RELIC_DRAG, item.id); e.dataTransfer.effectAllowed = 'copy'; } : undefined}
      onClick={toggle ? onCardClick : undefined}
      title={title}
    >
      <div className="rtile-card">
        <div className={`rtile-head ${actions ? 'rtile-has-actions' : ''}`}>
          {wrapFace ? wrapFace(face) : <div className="rtile-face">{face}</div>}
          {actions && <div className="rtile-actions">{actions}</div>}
        </div>
        {!showLines && item.lines.length > 0 && (
          <div className="rtile-effect-line" title={item.lines.map((l) => shownText(l)).join(' / ')} data-testid="relic-effect-line">
            {shownText(item.lines[0])}
          </div>
        )}
        {showLines && (
          <div ref={effectsRef} className={`rtile-effects ${clamp ? 'clipped' : ''} ${clamp && overflows ? 'fade' : ''} ${clamp && hasDetails ? 'reserve-details' : ''}`}>
            {lines}
          </div>
        )}
        {footer && <div className="rtile-footwrap" data-no-toggle>{footer}</div>}
        {hasDetails && (
          <button type="button" ref={detailsRef} className="btn ghost sm rtile-details" aria-expanded={overlayOpen} aria-label={`Details of ${item.name}`} onClick={() => setOverlay(!overlayOpen)} data-testid="relic-details">
            Details
          </button>
        )}
      </div>
      {overlayOpen &&
        createPortal(
          <div
            ref={overlayRef}
            role="dialog"
            aria-label={`${item.name} details`}
            tabIndex={-1}
            className={`rtile rtile-${effects} rtile-portal rarity-${item.rarity}`}
            onKeyDown={onOverlayKey}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="rtile-card rtile-overlay" data-testid="relic-overlay">
              {/* Round 6: the same compact header as the Suggested relic pop-up (picture, name, chips); the card itself stays visible above. */}
              <div className="rpop-head">
                <RelicPicture item={item} size={56} />
                <div className="rpop-title">
                  <b>{item.name}</b>
                  <div className="rpop-chips">
                    <span className={`badge rarity-badge-${item.rarity}`}>{RARITY_LABEL[item.rarity]}</span>
                    <span className="badge" title={world.title}>{world.text}</span>
                    {badges}
                  </div>
                </div>
                {actions && <div className="rtile-actions">{actions}</div>}
                {/* Round 6 (the owner): an X in the top-right corner instead of a Close button; a click outside or Esc also closes. */}
                <button type="button" className="btn ghost sm icon rpop-x" aria-label={`Close details of ${item.name}`} title="Close" onClick={() => setOverlay(false)} data-testid="relic-details-close">
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
              <div className="rsec">
                <div className="rsec-h">Effects</div>
                <div className="rtext">{overlayLines}</div>
              </div>
              <ObtainSection item={item} world={worldPick} />
              {footer && <div className="rtile-footwrap" data-no-toggle>{footer}</div>}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
