import { ChevronDown, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import '../styles/searchSelect.css';

export interface SearchOption {
  value: string;
  label: string;
  group?: string;
  icon?: ReactNode;
  hint?: string;
}

export interface SearchSelectProps {
  options: SearchOption[];
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  ariaLabel: string;
  /** Hover tooltip on the input. */
  title?: string;
  /** Goes on the text input (the combobox). */
  testId?: string;
  /** Shows a clear button while a value is chosen; clearing calls onChange(''). */
  clearable?: boolean;
  disabled?: boolean;
  /** DOM id of the input, for a <label htmlFor>. */
  id?: string;
  className?: string;
  /** "sm" matches `.select.sm`. */
  size?: 'sm' | 'md';
  /** Shows a drop-down arrow like a native select (for filter rows that mix both). */
  chevron?: boolean;
}

/** Rank of a match: 0 a label word starts with the text, 1 label contains it, 2 hint matches, -1 no match. */
function rank(o: SearchOption, q: string): number {
  const label = o.label.toLowerCase();
  if (label.startsWith(q) || label.split(/[\s\-_/(),:.]+/).some((w) => w.startsWith(q))) return 0;
  if (label.includes(q)) return 1;
  if (o.hint && o.hint.toLowerCase().includes(q)) return 2;
  return -1;
}

export function filterOptions(options: SearchOption[], query: string): SearchOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options
    .map((o, i) => ({ o, i, r: rank(o, q) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.o);
}

/** A "type to filter" single select (combobox + listbox). Picking calls onChange(value); Esc or clicking outside closes without a change. */
export function SearchSelect(props: SearchSelectProps) {
  const { options, value, onChange, placeholder, ariaLabel, testId, clearable, disabled } = props;
  const uid = useId();
  const listId = `${uid}-list`;
  const root = useRef<HTMLDivElement>(null);
  const listEl = useRef<HTMLUListElement>(null);
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const selected = options.find((o) => o.value === value);
  const shown = useMemo(() => filterOptions(options, query), [options, query]);
  // With no matches nothing is highlighted; otherwise the highlight never points past the last match.
  const act = shown.length ? Math.min(active, shown.length - 1) : -1;

  // The list is a fixed popover placed from the input's box (it stays in place in the page, so outside-click handlers of dialogs and menus still see it as inside), so a scrolling dialog or panel never clips it.
  // It opens below the input, or above when there is more room there, and follows scroll / resize while open.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const input = root.current?.querySelector('input');
      if (!input) return;
      const r = input.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const below = vh - r.bottom - 8;
      const above = r.top - 8;
      const up = below < 180 && above > below;
      const maxHeight = Math.max(100, Math.min(280, up ? above : below));
      const left = Math.max(8, Math.min(r.left, vw - 8 - Math.min(r.width, vw - 16)));
      setPos({
        left,
        minWidth: r.width,
        maxHeight,
        ...(up ? { bottom: vh - r.top + 2 } : { top: r.bottom + 2 }),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, shown.length]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (root.current && !root.current.contains(t) && !listEl.current?.contains(t)) close();
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = listEl.current?.querySelector('[data-active="true"]') as HTMLElement | null;
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [act, open]);

  function close() {
    setOpen(false);
    setQuery('');
  }
  function openList() {
    if (disabled || open) return;
    setOpen(true);
    const at = options.findIndex((o) => o.value === value);
    // No highlight when the value matches no row (an action menu such as "Copy to..."): Enter must not run the first row.
    setActive(at >= 0 ? at : -1);
  }
  function pick(o: SearchOption) {
    close();
    // Choosing what is already shown changes nothing, like a native select.
    if (o.value !== value) onChange(o.value);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) openList();
      else setActive(Math.min(shown.length - 1, act + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) openList();
      else setActive(Math.max(0, act - 1));
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        const o = shown[act];
        if (o) pick(o);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    } else if (e.key === 'Tab') {
      if (open) close();
    }
  }

  const optionRow = (o: SearchOption, i: number) => (
    <li
      key={`${o.value}-${i}`}
      id={`${uid}-o${i}`}
      role="option"
      aria-selected={o.value === value}
      data-active={i === act}
      data-value={o.value}
      className={`ss-option${i === act ? ' active' : ''}${o.value === value ? ' chosen' : ''}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => pick(o)}
      onMouseEnter={() => setActive(i)}
    >
      {o.icon && <span className="ss-icon">{o.icon}</span>}
      <span className="ss-label">{o.label}</span>
      {o.hint && <span className="ss-hint">{o.hint}</span>}
    </li>
  );
  // Each run of one group is a labelled group of options (heading shown above it); ungrouped options stand alone.
  const rows: ReactNode[] = [];
  for (let i = 0; i < shown.length; ) {
    const g = shown[i].group;
    if (!g) {
      rows.push(optionRow(shown[i], i));
      i++;
      continue;
    }
    let k = i;
    while (k < shown.length && shown[k].group === g) k++;
    const items: ReactNode[] = [];
    for (let n = i; n < k; n++) items.push(optionRow(shown[n], n));
    rows.push(
      <li key={`g-${g}-${i}`} role="presentation" className="ss-groupbox">
        <div className="ss-group" aria-hidden="true">
          {g}
        </div>
        <ul role="group" aria-label={g} className="ss-groupitems">
          {items}
        </ul>
      </li>,
    );
    i = k;
  }

  return (
    <div ref={root} className={`ss-root${props.size === 'sm' ? ' sm' : ''}${props.chevron ? ' has-chevron' : ''}${props.className ? ` ${props.className}` : ''}`}>
      <input
        id={props.id}
        type="text"
        role="combobox"
        className={`select ss-input${props.size === 'sm' ? ' sm' : ''}`}
        aria-label={ariaLabel}
        title={props.title}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && act >= 0 ? `${uid}-o${act}` : undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={open && selected ? selected.label : placeholder}
        value={open ? query : (selected?.label ?? '')}
        data-testid={testId}
        data-value={value}
        onFocus={(e) => {
          openList();
          e.currentTarget.select?.();
        }}
        onClick={openList}
        onChange={(e) => {
          setOpen(true);
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKey}
      />
      {props.chevron && <ChevronDown size={13} className="ss-chevron" aria-hidden="true" />}
      {clearable && value && !disabled && (
        <button
          type="button"
          className="ss-clear"
          aria-label={`Clear ${ariaLabel}`}
          title="Clear"
          onClick={() => {
            close();
            onChange('');
          }}
        >
          <X size={12} />
        </button>
      )}
      {/* Rendered on <body>: a frosted panel (.glass .card, backdrop-filter) would otherwise become the fixed list's
          containing block, so it opened in the wrong place and under the next cards (the owner 2026-12-13, Character art on). */}
      {open && createPortal(
        <ul ref={listEl} id={listId} role="listbox" aria-label={ariaLabel} className="ss-list" style={pos}>
          {shown.length === 0 ? (
            <li role="presentation" className="ss-empty">
              No match
            </li>
          ) : (
            rows
          )}
        </ul>,
        document.body,
      )}
    </div>
  );
}
