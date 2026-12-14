import { AlertTriangle, BookOpen, CheckCircle2, Info, MoreHorizontal, X, XCircle } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BuildRank } from '../../domain/calc/buildRank';
import type { PotentialSummary } from '../../domain/calc/potential';
import { pieceRank, rollQuality } from '../../domain/calc/rolls';
import type { PieceRating } from '../../domain/calc/pieceRating';
import type { GameData } from '../../domain/gameData';
import type { AttributeId, CharacterDef, ClassId, Confidence, Fragment, SlotId } from '../../domain/types';
import { useApp } from '../../state/store';
import { fmtGradePct, setColor, setInitials } from '../format';
import { readPref, writePref } from '../pagePrefs';

export function Modal(props: { title: ReactNode; onClose(): void; children: ReactNode; footer?: ReactNode; size?: 'narrow' | 'wide'; testId?: string; dismissible?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useRef(props.onClose);
  close.current = props.onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelectorAll('[aria-modal="true"]').item(document.querySelectorAll('[aria-modal="true"]').length - 1) !== ref.current) return;
      if (e.key === 'Escape' && props.dismissible !== false) {
        e.preventDefault();
        e.stopImmediatePropagation();
        close.current();
      } else if (e.key === 'Tab') {
        const controls = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]') ?? []).filter(el => el.getClientRects().length > 0);
        const first = controls[0], last = controls.at(-1);
        if (!first) { e.preventDefault(); ref.current?.focus(); }
        else if (!ref.current?.contains(document.activeElement) || (e.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          e.preventDefault(); (e.shiftKey ? last : first)?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('[autofocus], input, select, button')?.focus();
    return () => { window.removeEventListener('keydown', onKey); if (previous?.isConnected) previous.focus(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.dismissible]);
  // At the top of the page: a frosted card (backdrop-filter) would otherwise trap the dialog inside it (REVIEW-011).
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && props.dismissible !== false && props.onClose()}>
      <div className={`modal ${props.size ?? ''}`} ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid={props.testId}>
        <div className="modal-head">
          <h2 id={titleId}>{props.title}</h2>
          {props.dismissible !== false && <button className="btn ghost icon" onClick={props.onClose} aria-label="Close">
            <X size={16} />
          </button>}
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Q9: with `dismissKey`, an info note gets a remembered "Don't show again" (per PC, never part of the account). */
export function Callout(props: { kind?: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode; title?: ReactNode; dismissKey?: string }) {
  const kind = props.kind ?? 'info';
  const storeKey = props.dismissKey ? `czno.hideNote.${props.dismissKey}` : null;
  const [hidden, setHidden] = useState(() => (storeKey ? readPref<boolean>(storeKey, false) === true : false));
  if (hidden) return null;
  const Icon = kind === 'warn' ? AlertTriangle : kind === 'bad' ? XCircle : kind === 'ok' ? CheckCircle2 : Info;
  return (
    <div className={`callout ${kind}`}>
      <Icon size={16} />
      <div>
        {props.title && <b style={{ display: 'block', marginBottom: 2 }}>{props.title}</b>}
        {props.children}
        {storeKey && (
          <div>
            <button type="button" className="btn ghost sm" data-testid={`hide-note-${props.dismissKey}`} onClick={() => { writePref(storeKey, true); setHidden(true); }}>
              Don't show again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const EDGE = 8;

/**
 * Places a floating panel next to an anchor, inside the window: below or above (whichever has more
 * room, preferring `prefer`), shifted sideways to stay on screen, and never taller than the room left.
 * Rendered in a portal on <body>, so scroll areas and small windows cannot clip it.
 */
export function useFloating(anchor: React.RefObject<HTMLElement | null>, panel: React.RefObject<HTMLElement | null>, open: boolean, prefer: 'above' | 'below', align: 'center' | 'start' = 'center') {
  const [style, setStyle] = useState<React.CSSProperties>({ position: 'fixed', left: -9999, top: -9999, visibility: 'hidden' });
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (!a || !p) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const roomBelow = vh - a.bottom - EDGE - 6;
      const roomAbove = a.top - EDGE - 6;
      const h = p.scrollHeight;
      const below = prefer === 'below' ? roomBelow >= Math.min(h, 200) || roomBelow >= roomAbove : !(roomAbove >= Math.min(h, 200) || roomAbove >= roomBelow);
      const maxHeight = Math.max(80, below ? roomBelow : roomAbove);
      const w = Math.min(p.offsetWidth, vw - 2 * EDGE);
      let left = align === 'center' ? a.left + a.width / 2 - w / 2 : a.left;
      left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
      const top = below ? a.bottom + 6 : Math.max(EDGE, a.top - 6 - Math.min(h, maxHeight));
      setStyle({ position: 'fixed', left, top, maxHeight, maxWidth: vw - 2 * EDGE, overflow: 'auto', visibility: 'visible' });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, anchor, panel, prefer, align]);
  return style;
}

export function Tip(props: { tip: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const style = useFloating(anchor, panel, open, 'above');
  // Esc closes an open tip (it reopens on the next focus or hover).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <span className="tip" tabIndex={0} ref={anchor} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>
      {props.children}
      {open &&
        createPortal(
          <span className="tip-body floating" role="tooltip" ref={panel} style={{ ...style, maxWidth: Math.min(320, window.innerWidth - 2 * EDGE) }}>
            {props.tip}
          </span>,
          document.body,
        )}
    </span>
  );
}

/** A button that opens a panel under it (filters, menus); the panel stays inside the window. `menu` makes it a keyboard menu (first item focused, arrows move, Esc closes and returns focus). */
export function Popover(props: { label: ReactNode; children: ReactNode; active?: boolean; className?: string; testId?: string; closeOnClick?: boolean; menu?: boolean; title?: string; panelTestId?: string; panelStyle?: React.CSSProperties; focusPanel?: boolean }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const style = useFloating(anchor, panel, open, 'below', 'start');
  const items = () => Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button.menu-item:not(:disabled)') ?? []);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) anchor.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !panel.current?.contains(t) && !(t as Element | null)?.closest?.('.ss-list')) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(!!props.menu || !!props.focusPanel);
      else if (props.menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const list = items();
        if (!list.length) return;
        e.preventDefault();
        const at = list.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'ArrowDown' ? (at + 1) % list.length : (at <= 0 ? list.length - 1 : at - 1);
        list[next].focus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, props.menu]);
  // The panel is portalled hidden and placed in a layout effect; a hidden element cannot take focus (WebView2), so wait until it is visible.
  const visible = style.visibility === 'visible';
  useEffect(() => {
    if (open && props.menu && visible) items()[0]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, props.menu, visible]);
  // focusPanel: opened from the keyboard (a click with detail 0), focus moves into the panel ([data-autofocus] first, else its first button or link).
  const byKey = useRef(false);
  useEffect(() => {
    if (!(open && props.focusPanel && byKey.current && visible)) return;
    // [data-autofocus] wins over an earlier button (the relic pop-up's corner X comes first in the DOM).
    const target = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current?.querySelector<HTMLElement>('button:not(:disabled), a[href]');
    target?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, props.focusPanel, visible]);
  const onPanelClick = props.closeOnClick
    ? (e: React.MouseEvent) => {
        // Close only for a click on an enabled button inside the panel, not on padding or gaps.
        const b = (e.target as HTMLElement).closest('button');
        if (b && panel.current?.contains(b) && !b.disabled) close(!!props.menu);
      }
    : undefined;
  return (
    <>
      <button ref={anchor} className={props.className ?? `chip ${props.active ? 'on' : ''}`} onClick={(e) => { byKey.current = e.detail === 0; setOpen((o) => !o); }} aria-haspopup={props.menu ? 'menu' : undefined} aria-expanded={props.menu ? open : undefined} title={props.title} data-testid={props.testId}>
        {props.label}
      </button>
      {open &&
        createPortal(
          <div ref={panel} className="card tight popover-panel" role={props.menu ? 'menu' : undefined} data-testid={props.panelTestId} style={{ ...style, zIndex: 60, minWidth: 240, boxShadow: 'var(--shadow)', ...props.panelStyle }} onClick={onPanelClick}>
            {props.children}
          </div>,
          document.body,
        )}
    </>
  );
}

/** 5.0.135 -> 5.0.136 comfy round 2: a "More" menu for secondary actions; clicking a row closes it. Rows are `<button className="menu-item">`. */
export function MoreMenu(props: { children: ReactNode; label?: ReactNode; testId?: string; className?: string }) {
  return (
    <Popover className={props.className ?? 'btn sm'} testId={props.testId} closeOnClick menu label={props.label ?? <><MoreHorizontal size={13} /> More</>}>
      <div className="menu-list">{props.children}</div>
    </Popover>
  );
}

export function InfoTip(props: { children: ReactNode }) {
  return (
    <Tip tip={props.children}>
      <Info size={13} style={{ color: 'var(--faint)', cursor: 'help', verticalAlign: 'middle' }} />
    </Tip>
  );
}

export function Empty(props: { icon?: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      {props.icon}
      <h3>{props.title}</h3>
      {props.children && <p>{props.children}</p>}
      {props.actions && <div className="row" style={{ justifyContent: 'center' }}>{props.actions}</div>}
    </div>
  );
}

export function Seg<T extends string | number>(props: { value: T; options: { value: NoInfer<T>; label: ReactNode; title?: string }[]; onChange(v: NoInfer<T>): void; size?: 'sm'; testId?: string }) {
  return (
    <div className={`seg ${props.size ?? ''}`} data-testid={props.testId}>
      {props.options.map((o) => (
        <button key={String(o.value)} type="button" className={o.value === props.value ? 'on' : ''} title={o.title} onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle(props: { checked: boolean; onChange(v: boolean): void; label: ReactNode; title?: string; testId?: string }) {
  return (
    <label className="check" title={props.title}>
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} data-testid={props.testId} />
      {props.label}
    </label>
  );
}

export function NumberInput(props: {
  value: number | null;
  onChange(v: number | null): void;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  width?: number;
  size?: 'sm';
  invalid?: boolean;
  testId?: string;
  ariaLabel?: string;
  /** Unit shown inside the box on the right (e.g. "%" for a percentage stat); not part of the value. */
  suffix?: string;
}) {
  const input = (
    <input
      className={`input num ${props.size ?? ''} ${props.invalid ? 'invalid' : ''} ${props.suffix ? 'has-suffix' : ''}`}
      type="number"
      inputMode="decimal"
      style={{ width: props.suffix ? '100%' : props.width ?? 90 }}
      value={props.value === null || Number.isNaN(props.value) ? '' : props.value}
      min={props.min}
      max={props.max}
      step={props.step ?? 'any'}
      placeholder={props.placeholder}
      aria-label={props.ariaLabel}
      data-testid={props.testId}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === '') return props.onChange(null);
        const n = Number(raw);
        props.onChange(Number.isFinite(n) ? n : null);
      }}
    />
  );
  if (!props.suffix) return input;
  return (
    <span className="num-suffix-wrap" style={{ width: props.width ?? 90 }}>
      {input}
      <span className="num-suffix" aria-hidden="true">{props.suffix}</span>
    </span>
  );
}

const CONF_TEXT: Record<Confidence, { label: string; cls: string; tip: string }> = {
  verified: { label: 'Verified', cls: 'ok', tip: 'Stated by two or more independent sources that agree.' },
  'single-source': { label: 'Single source', cls: 'info', tip: 'Stated by one reputable community source and not contradicted.' },
  'community-opinion': { label: 'Community opinion', cls: 'info', tip: 'A community recommendation, not a game rule.' },
  estimate: { label: 'Estimate', cls: 'warn', tip: 'Derived or interpolated by this app. Check in game.' },
  unverified: { label: 'Unverified', cls: 'warn', tip: 'Could not be confirmed. Check in game.' },
};

export function ConfidenceBadge(props: { level: Confidence }) {
  const c = CONF_TEXT[props.level];
  return (
    <Tip tip={c.tip}>
      <span className={`badge ${c.cls}`}>{c.label}</span>
    </Tip>
  );
}

export function SlotBadge(props: { slot: SlotId; showName?: boolean }) {
  const gd = useApp((s) => s.gd);
  const s = gd.slotById[props.slot];
  return (
    <span className="slot-badge" title={`${s.name} (${s.numeral})`}>
      <span className="numeral">{s.numeral}</span>
      {props.showName !== false && <span className="slot-name">{s.name}</span>}
    </span>
  );
}

export function SetBadge(props: { setId: string; showName?: boolean; count?: number }) {
  const gd = useApp((s) => s.gd);
  const set = gd.setById[props.setId];
  const name = set?.name ?? props.setId;
  return (
    <span className="set-badge" title={set ? `${name} [${set.pieces}-piece]: ${set.effectText}` : name}>
      <GameImage path={gd.assets.sets[props.setId]?.icon ?? null} alt="" className="sigil sigil-img">
        <span className="sigil" style={{ background: setColor(props.setId) }}>
          {setInitials(name)}
        </span>
      </GameImage>
      {props.showName !== false && <span className="ellipsis">{name}</span>}
      {props.count !== undefined && <span className="faint">×{props.count}</span>}
    </span>
  );
}

/** The game's attribute emblem (falls back to a coloured dot). */
export function AttrDot(props: { attr: AttributeId; size?: number }) {
  const icon = useApp((s) => s.gd.assets.attributes[props.attr]);
  const eyeSaver = useApp((s) => s.account.settings.theme === 'eye-saver');
  const name = props.attr[0].toUpperCase() + props.attr.slice(1);
  const size = props.size ?? 16;
  if (icon && eyeSaver) {
    const style = { width: size, height: size, '--faction-art': `url("${gameImageUrl(icon)}")` } as React.CSSProperties;
    return <span className="eye-saver-faction" role="img" aria-label={name} title={name} style={style} />;
  }
  if (icon) return <img className="attr-icon" src={gameImageUrl(icon)!} alt={name} title={name} width={size} height={size} style={{ verticalAlign: 'middle' }} />;
  return <span className={`attr-dot attr-${props.attr}`} title={name} />;
}

const CLASS_GLYPH: Record<ClassId, string> = { striker: '⚔', vanguard: '⛨', ranger: '➶', hunter: '⌖', controller: '✧', psionic: '◈' };

/** The game's class icon (white glyph, darkened in the light theme) and the class name. */
export function ClassTag(props: { cls: ClassId; iconOnly?: boolean; size?: number }) {
  const icon = useApp((s) => s.gd.assets.classes?.[props.cls]);
  const name = props.cls[0].toUpperCase() + props.cls.slice(1);
  const size = props.size ?? 15;
  return (
    <span className="nowrap row" style={{ gap: 4, display: 'inline-flex' }} title={name}>
      {icon ? <img className="class-icon" src={gameImageUrl(icon)!} alt="" width={size} height={size} /> : <span>{CLASS_GLYPH[props.cls]}</span>}
      {!props.iconOnly && name}
    </span>
  );
}

/** User-supplied portrait if one exists, otherwise a clearly generic monogram (never a fake portrait). */
/** URL of a bundled game image (public/game/...). Relative, so it works under app:// and in tests. */
export function gameImageUrl(path: string | null | undefined): string | null {
  return path ? `game/${path}` : null;
}

/** Shows a bundled game image, or `children` (a fallback) when there is none or it fails to load. */
export function GameImage(props: { path: string | null | undefined; alt: string; className?: string; style?: React.CSSProperties; children?: ReactNode }) {
  const url = gameImageUrl(props.path);
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <>{props.children ?? null}</>;
  return <img src={url} alt={props.alt} className={props.className} style={props.style} draggable={false} onError={() => setFailed(true)} />;
}

export function Avatar(props: { character: CharacterDef; size?: number; square?: boolean; className?: string }) {
  const userPortrait = useApp((s) => s.portraits[props.character.id]);
  const gamePortrait = useApp((s) => gameImageUrl(s.gd.assets.characters[props.character.id]?.portrait));
  const portrait = userPortrait ?? gamePortrait;
  const size = props.size;
  const style = size ? { width: size, height: size, borderRadius: props.square ? 8 : Math.max(6, size / 4) } : undefined;
  const initials = props.character.name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2);
  return (
    <div className={`avatar attr-${props.character.attribute} ${props.className ?? ''}`} style={style} data-char-id={props.character.id}>
      {portrait ? (
        <img src={portrait} alt={props.character.name} draggable={false} />
      ) : (
        <div
          className="mono-fallback"
          title="Placeholder monogram - add your own portrait image on the character page"
          style={{
            background: `radial-gradient(circle at 30% 20%, color-mix(in srgb, var(--a) 75%, white 10%), color-mix(in srgb, var(--a) 35%, #0b0d12) 70%)`,
            fontSize: size ? Math.max(11, size * 0.36) : 44,
          }}
        >
          {initials}
        </div>
      )}
    </div>
  );
}

/**
 * Wide bust portrait (the game's "portrait_character_wide" art) on an attribute-coloured backdrop,
 * cropped to whatever box it is given (object-fit: cover; `position` picks the visible part).
 * A portrait the player set on the character page wins; without any art it shows the Avatar.
 */
export function WidePortrait(props: { character: CharacterDef; className?: string; style?: React.CSSProperties; position?: string; art?: 'wide' | 'closeup' }) {
  const userPortrait = useApp((s) => s.portraits[props.character.id]);
  // 'closeup': the class-art close-up (the showcase art), falling back to the wide bust.
  const wide = useApp((s) => {
    const a = s.gd.assets.characters[props.character.id];
    return gameImageUrl(props.art === 'closeup' ? a?.full ?? a?.wide : a?.wide);
  });
  const src = userPortrait ?? wide;
  return (
    <div className={`wide-portrait attr-${props.character.attribute} ${props.className ?? ''}`} style={props.style} data-char-id={props.character.id}>
      {src ? <img src={src} alt={props.character.name} draggable={false} style={{ objectPosition: props.position ?? '50% 12%' }} /> : <Avatar character={props.character} />}
    </div>
  );
}

/** Partner picture in a wide box: the 184x96 list banner, else the wide bust, else the round avatar. */
export function PartnerBanner(props: { partnerId: string; className?: string; style?: React.CSSProperties }) {
  const gd = useApp((s) => s.gd);
  const def = gd.partnerById[props.partnerId];
  const a = gd.assets.partners[props.partnerId];
  const src = gameImageUrl(a?.banner ?? a?.wide);
  return (
    <div className={`partner-banner ${props.className ?? ''}`} style={props.style} title={def?.name}>
      {src ? <img src={src} alt={def?.name ?? ''} draggable={false} /> : <PartnerAvatar partnerId={props.partnerId} size={40} />}
    </div>
  );
}

/** Partner portrait (bundled art) with a monogram fallback. */
export function PartnerAvatar(props: { partnerId: string | null; size?: number }) {
  const gd = useApp((s) => s.gd);
  const def = props.partnerId ? gd.partnerById[props.partnerId] : null;
  const size = props.size ?? 48;
  const style = { width: size, height: size, borderRadius: Math.max(6, size / 4) };
  const initials = def ? def.name.slice(0, 2) : '?';
  return (
    <div className={`avatar partner-avatar rarity-p${def?.rarity ?? 0}`} style={style} data-testid="partner-avatar">
      <GameImage path={def ? gd.assets.partners[def.id]?.portrait : null} alt={def?.name ?? 'No partner'}>
        <div className="mono-fallback" title={def ? `${def.name}: no artwork available` : 'No partner'} style={{ fontSize: Math.max(11, size * 0.34) }}>
          {initials}
        </div>
      </GameImage>
    </div>
  );
}

/** Memory Fragment image for a set and slot (bundled art) with a set-sigil fallback. */
export function PieceImage(props: { setId: string; slot: SlotId; size?: number }) {
  const gd = useApp((s) => s.gd);
  const size = props.size ?? 40;
  const name = gd.setById[props.setId]?.name ?? props.setId;
  return (
    <div className="piece-img" style={{ width: size, height: size }}>
      <GameImage path={gd.assets.sets[props.setId]?.pieces[props.slot]} alt={`${name} ${gd.slotById[props.slot]?.name ?? props.slot}`}>
        <span className="sigil" style={{ background: setColor(props.setId), width: size, height: size, fontSize: size * 0.3 }}>
          {setInitials(name)}
        </span>
      </GameImage>
    </div>
  );
}

/**
 * Equipment roll quality (0-100, see domain/calc/rolls.ts rollQuality) with the piece's grade: for a
 * character when `rating` is given (pieceRating.ts), otherwise the general grade (roll luck and level).
 */
export function RollQualityBadge(props: { f: Pick<Fragment, 'rarity' | 'level' | 'substats'>; rating?: PieceRating | null; ratedFor?: string; /** Wraps the grade badge (FragmentCard: the "Why this grade" button). */ wrapRank?: (badge: ReactNode) => ReactNode }) {
  const gd = useApp((s) => s.gd);
  const rq = rollQuality(gd, props.f);
  if (rq.score === null) return null;
  return (
    <>
      {props.wrapRank ? props.wrapRank(<RankBadge f={props.f} rating={props.rating} ratedFor={props.ratedFor} bare />) : <RankBadge f={props.f} rating={props.rating} ratedFor={props.ratedFor} />}
      <span
        className={`badge rq ${rq.score >= 75 ? 'ok' : rq.score >= 40 ? '' : 'warn'}`}
        title={`Roll quality ${rq.score}/100${rq.exact ? '' : ' (estimate: roll counts not certain)'}: how lucky the sub-stat rolls were, 0 = every roll minimal, 100 = every roll maximal. Says nothing about whether the stats suit a character.`}
        data-testid="roll-quality"
      >
        Roll quality {Math.round(rq.score)}
        {rq.exact ? '' : '~'}
      </span>
    </>
  );
}

/** Hover text for a build rank: percent, what the next rank needs, missed targets. */
export function buildRankTitle(r: BuildRank): string {
  const pct = fmtGradePct(r.percent);
  const next = r.nextAt !== null ? ` Next rank at ${r.nextAt}% (${Math.max(0, r.nextAt - r.percent).toFixed(1)}% to go).` : !r.cappedByTargets ? ' Top supported rank.' : '';
  const targets = r.unmet.length
    ? ` Stat goal missed: ${r.unmet.join(', ')}${r.cappedBy === 'required' ? ', so the rank stays at B+ until it is met (A needs the required goals)' : r.cappedBy === 'optional' ? ', so the rank stays at A+ until it is met (S and up need every goal)' : ''}.`
    : '';
  const empty = r.pieces < 6 ? ` ${6 - r.pieces} slot(s) empty.` : '';
  const rolls = r.usefulRolls !== null ? ` ${usefulRollsTitle(r)}` : '';
  return `Build rank ${r.label}: ${pct} of this character's recommended build (80% piece ratings, 20% damage or role value; the recommended build is 100%, SS). Grade scale: S 90%, S+ 95%, SS 100%, SS+ 106%, SSS 113%, SSS+ 121%, WTF 130%, WTF+ 140%, ZERO 150%. Above 100% the scale is stretched so that a perfect build (best four sub-stats at maximum rolls on every piece) reads 200%${r.perfectPercent !== null ? `; here the stretch is ${r.rawPercent.toFixed(1)}% measured, ${r.percent.toFixed(1)}% shown` : ''}. ZERO also needs every stat goal met, six +5 Legendary pieces and pieces read in game or synced${r.zero.missing.length && r.percent >= 150 ? ` (still missing: ${r.zero.missing.join(', ')})` : ''}.${next}${targets}${empty}${rolls}${gameBarTitle(r)}${rollLuckTitle(r)}`;
}

/** The Growth Guide goal in plain words: "Meets the game's goal: 24 of 18 recommended rolls". Empty without a goal for the character. */
export function gameBarText(r: BuildRank): string {
  if (!r.gameBar) return '';
  return r.gameBar.met ? `Meets the game's goal: ${r.gameBar.valid} of ${r.gameBar.bar} recommended rolls` : `Below the game's goal: ${r.gameBar.valid} of ${r.gameBar.bar} recommended rolls`;
}

/** Roll luck in plain words: "Roll luck: 3 high, 16 mid, 5 low (average roll quality 41/100)". */
export function rollLuckText(r: BuildRank): string {
  if (!r.rollLuck) return '';
  return `Roll luck: ${r.rollLuck.high} high, ${r.rollLuck.mid} mid, ${r.rollLuck.low} low (average roll quality ${Math.round(r.rollLuck.quality)}/100)`;
}

const gameBarTitle = (r: BuildRank) => (r.gameBar ? ` ${gameBarText(r)}: the Growth Guide in game asks for ${r.gameBar.bar} sub-stat rolls in the stats it lists for this character, across the six pieces.` : '');
const rollLuckTitle = (r: BuildRank) => (r.rollLuck ? ` ${rollLuckText(r)}: among the rolls in the game's recommended stats, high = top third of the roll range, low = bottom third; 100 would mean every roll maximal.` : '');

/** Explains the useful-roll count (buildRank.ts, countRolls). */
export function usefulRollsTitle(r: BuildRank): string {
  if (r.usefulRolls === null) return '';
  const diff = r.standardUsefulRolls !== null ? r.usefulRolls - r.standardUsefulRolls : null;
  const vs = diff === null ? '' : diff >= 0 ? `, ${diff} more than the recommended build's ${r.standardUsefulRolls}` : `, ${-diff} fewer than the recommended build's ${r.standardUsefulRolls}`;
  return `Useful rolls: ${r.usefulRolls} of the ${r.totalRolls} sub-stat rolls on the worn pieces landed in a sub-stat recommended for this build${vs} (three recommended sub-stats with two rolls each, on six pieces).`;
}

export const RankHasScoreHelp = createContext(false);

/** A grade letter and its optional modifier, with a tier stripe on every theme. */
export function GradeMark({ rank, modifier, height = 16, reserveModifier, title, testId }: {
  rank: BuildRank['rank'];
  modifier?: BuildRank['modifier'];
  height?: number;
  reserveModifier?: boolean;
  title?: string;
  testId?: string;
}) {
  return (
    <span className="grade-mark" data-grade={rank} title={title} data-testid={testId} style={{ minHeight: height, fontSize: Math.max(10, Math.round(height * 0.72)) }}>
      <span>{rank.toUpperCase()}</span>
      {(modifier || reserveModifier) && <span className="grade-mark-mod">{modifier === '-' ? '\u2212' : modifier}</span>}
    </span>
  );
}

/** Build rank with its optional percentage and missed-goal indicator. */
export function BuildRankBadge(props: { r: BuildRank; height?: number; showPercent?: boolean; className?: string }) {
  const hasScoreHelp = useContext(RankHasScoreHelp);
  return (
    <span className={`build-rank row ${props.className ?? ''}`} style={{ gap: 2, display: 'inline-flex', alignItems: 'center' }} title={hasScoreHelp ? undefined : buildRankTitle(props.r)} data-testid="build-rank">
      <GradeMark rank={props.r.rank} modifier={props.r.modifier} height={props.height} reserveModifier={props.showPercent} />
      {props.r.unmet.length > 0 && <span className="build-rank-flag" title={hasScoreHelp ? undefined : 'A recommended stat goal is missed; hover over the grade for details'}>!</span>}
      {props.showPercent && <span className="num small muted" style={{ marginLeft: 4 }}>{fmtGradePct(props.r.percent)}</span>}
    </span>
  );
}

/** Single-line text that is cut off with "…" and slowly scrolls to show the rest while hovered. */
export function Marquee(props: { children: ReactNode; className?: string; title?: string }) {
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  return (
    <span
      ref={outer}
      className={`marquee ${shift ? 'scrolling' : ''} ${props.className ?? ''}`}
      title={props.title}
      onMouseEnter={() => {
        const o = outer.current;
        const i = inner.current;
        if (o && i) setShift(Math.max(0, i.scrollWidth - o.clientWidth));
      }}
      onMouseLeave={() => setShift(0)}
      style={{ ['--shift' as string]: `${-shift}px`, ['--dur' as string]: `${Math.max(1.5, shift / 25)}s` }}
    >
      <span ref={inner} className="marquee-inner">
        {props.children}
      </span>
    </span>
  );
}

/** Roll quality badge only (RollQualityBadge also shows the rank). */
export function RqBadge(props: { f: Pick<Fragment, 'rarity' | 'level' | 'substats'> }) {
  const gd = useApp((s) => s.gd);
  const rq = rollQuality(gd, props.f);
  if (rq.score === null) return null;
  return (
    <span className={`badge rq ${rq.score >= 75 ? 'ok' : rq.score >= 40 ? '' : 'warn'}`} title={`Roll quality ${rq.score}/100: how lucky the sub-stat rolls were (0 = every roll minimal, 100 = every roll maximal).`}>
      Roll quality {Math.round(rq.score)}
      {rq.exact ? '' : '~'}
    </span>
  );
}

/**
 * F-SSS grade of a piece. With `rating`: how good the piece is for that character (Fribbels-style: sub-stat
 * rolls weighted by what they are worth to the character, times main stat fit; sets do not count). Without:
 * the general grade from roll luck and upgrade level (pieceRank), used where no character is in view.
 */
/** The hover text of a piece grade for one character. */
export function pieceRatingTitle(gd: GameData, pr: PieceRating, ratedFor?: string): string {
  const who = ratedFor ? gd.characterById[ratedFor]?.name ?? 'this character' : 'this character';
  return `${pr.label} for ${who}: ${pr.score.toFixed(1)} weighted good rolls (the standard piece has 6, SSS from 7; a +5 Legendary has 8 rolls)${pr.main < 0.999 ? `, main stat counts ${Math.round(pr.main * 100)}%` : ''}. Sub-stats are weighted by what they are worth to ${who}; the set does not count.`;
}

/** `bare`: no Tip around the character grade (the badge sits inside another button, which carries the hover text as its title). */
export function RankBadge(props: { f: Pick<Fragment, 'rarity' | 'level' | 'substats'>; rating?: PieceRating | null; ratedFor?: string; bare?: boolean }) {
  const gd = useApp((s) => s.gd);
  if (props.rating) {
    const pr = props.rating;
    const title = pieceRatingTitle(gd, pr, props.ratedFor);
    const badge = (
      <span className="rank-badge-wrap" data-testid="rank-badge" data-rating="character">
        <GradeMark rank={pr.rank} modifier={pr.modifier} />
      </span>
    );
    if (props.bare) return badge;
    // The app's own tooltip (Tip): plain title tooltips do not show in the desktop WebView (the owner, 2026-10-22).
    return <Tip tip={title}>{badge}</Tip>;
  }
  const r = pieceRank(gd, props.f);
  if (!r) return null;
  const label = r.rank.toUpperCase();
  const title = `Rank ${label} (score ${r.score.toFixed(0)}): roll luck weighted by how many rolls the piece has, so upgrades count too. SSS is about the top 5% of pieces, SS 12%, S 20%, A 30%, B 45%, C 60%, D 75%, E 90%. Says nothing about which character it suits.`;
  return (
    <Tip tip={title}>
      <GradeMark rank={r.rank} testId="rank-badge" />
    </Tip>
  );
}

/** Hover text for a piece's potential; `scope` says whether it is for one character or the best of several. */
export function potentialTitle(p: PotentialSummary, who: string | null, scope: 'one' | 'many'): string {
  const maxed = p.now === p.best;
  const scale = ' 100 is a perfect piece for this slot and main stat (+5 Legendary, the four most valuable sub-stats, every roll maximal); about 60 matches the pieces of the standard build behind build rank SS. Set effects are not counted.';
  if (scope === 'one') {
    const nums = maxed ? `${p.now} (maxed, so it stays there)` : `${p.now} now, ${p.average} on average after the remaining upgrades, ${p.best} at best`;
    return `Potential${who ? ` for ${who}` : ''}: ${nums}.${scale}`;
  }
  const nums = maxed ? `${p.average}${who ? `, for ${who}` : ''}` : `${p.average} on average${who ? ` for ${who}` : ''}; highest now ${p.now}, highest best case ${p.best}`;
  return `Best potential among these characters: ${nums}.${scale}`;
}

/** Potential badge: average after the remaining upgrades, then the best case if it differs. */
export function PotentialBadge(props: { p: PotentialSummary; scope: 'one' | 'many'; showWho?: boolean; testId?: string }) {
  const gd = useApp((s) => s.gd);
  const c = props.p.characterId ? gd.characterById[props.p.characterId] ?? null : null;
  const level = props.p.average >= 70 ? 'high' : props.p.average >= 55 ? 'good' : props.p.average >= 35 ? 'mid' : 'low';
  return (
    <Tip tip={potentialTitle(props.p, c?.name ?? null, props.scope)}>
      <span className={`pot pot-${level}`} data-testid={props.testId ?? 'potential'}>
        {props.showWho && c && <Avatar character={c} size={16} />}
        <b>{props.p.average}</b>
        {props.p.best !== props.p.average && <span className="pot-max">/{props.p.best}</span>}
      </span>
    </Tip>
  );
}

/** Rarity stars; `pad` reserves room for that many, so whatever follows lines up across cards. */
export function Stars(props: { n: number; pad?: number }) {
  const blank = Math.max(0, (props.pad ?? 0) - props.n);
  return (
    <span className="stars">
      {'★'.repeat(props.n)}
      {blank > 0 && (
        <span aria-hidden style={{ visibility: 'hidden' }}>
          {'★'.repeat(blank)}
        </span>
      )}
    </span>
  );
}

export function ExternalLink(props: { href: string; children: ReactNode }) {
  return (
    <a
      href={props.href}
      onClick={(e) => {
        e.preventDefault();
        if (window.czno) void window.czno.app.openExternal(props.href);
        else window.open(props.href, '_blank', 'noopener');
      }}
    >
      {props.children}
    </a>
  );
}

/** Opens the bundled documentation folder (user guide, limitations, data maintenance...). */
export function OpenDocsButton(props: { label?: string }) {
  if (!window.czno) return null;
  return (
    <button className="btn sm" onClick={() => void window.czno!.app.openDocs()} data-testid="open-docs">
      <BookOpen size={13} /> {props.label ?? 'Open documentation'}
    </button>
  );
}
