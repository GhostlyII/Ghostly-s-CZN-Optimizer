import { fmtGradePct } from '../format';
import { SuggestedRelicsPanel } from './SuggestedRelicsPanel';
import { Crop, ExternalLink as OpenIcon, GripVertical, Image as ImageIcon, Moon, RotateCcw, Rows3, Sparkles, Sun, Lock, ArrowUpToLine, ArrowUp, ArrowDown, ArrowDownToLine } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BuildRank } from '../../domain/calc/buildRank';
import { accountPriority, moveAfter, moveBefore } from '../../domain/calc/priority';
import type { CharacterDef } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { BuildRankBadge, ClassTag, PartnerAvatar, Seg, WidePortrait } from './common';
import { CharacterRankHelp, GoalBars, LevelWarning, PartnerPassive } from './CharacterListExtras';
import { readPref, writePref } from '../pagePrefs';
import '../styles/phase1.css';
import '../styles/round1p0X.css';
import '../styles/round1p0D.css';
import { LockBuildButton } from './LockBuildButton';
import { PortraitPicker } from './PortraitPicker';
import { readShowcaseArt, SHOWCASE_ART_OPTIONS, ShowcaseDialog, useShowcaseImage, writeShowcaseArt } from './ShowcaseDialog';
import type { ShowcaseArt } from '../showcase';
import { AdjustImageDialog } from './AdjustImageDialog';

/**
 * Characters → List (in the style of Fribbels' optimizer): the player's priority list on the left
 * (drag to reorder; first = most important), the selected character's showcase on the right.
 * The order is saved in the account (settings.characterOrder); without one it follows build rank.
 */
/** Cassius's eyes sit 42% down the source art. Lift the taller crop slightly to show more of the mask. */
const ROW_ART_Y: Record<string, { roomy: string; compact: string }> = {
  cassius: { roomy: 'calc(42% - 7px)', compact: 'calc(42% - 2px)' },
};

export function CharacterListView(props: { characters: CharacterDef[]; ranks: Map<string, BuildRank>; onOpen(id: string, browseOrder?: string[]): void; /** CH11: opens the Goals view, where Optimize roster is. */ onOptimizeRoster?: () => void }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const updateSettings = useApp((s) => s.updateSettings);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const toast = useUi((s) => s.toast);
  const go = useUi((s) => s.go);
  const order = useMemo(() => accountPriority(gd, account, props.ranks), [gd, account, props.ranks]);
  const shown = useMemo(() => {
    const visible = new Set(props.characters.map((c) => c.id));
    return order.filter((id) => visible.has(id));
  }, [order, props.characters]);
  // The selected row is the app's current character, so Back / Forward return to it.
  const uiChar = useUi((s) => s.characterId);
  const selectCharacter = useUi((s) => s.selectCharacter);
  const [selected, setSelectedState] = useState<string | null>(uiChar && shown.includes(uiChar) ? uiChar : (shown[0] ?? null));
  const setSelected = (id: string | null) => {
    setSelectedState(id);
    if (id) selectCharacter(id);
  };
  useEffect(() => {
    if (!selected || !shown.includes(selected)) setSelected(shown[0] ?? null);
  }, [shown, selected]);
  // Coming back (Back button) or opening the page with a current character: show that row, scrolled into view (2026-11-22: at the default window size the
  // selected character, e.g. Blazebell, could sit far above the part of the list that was showing). `scrollIntoView` also works when the list is not the row's offset parent.
  useEffect(() => {
    const row = selected ? document.querySelector(`[data-testid="char-row-${selected}"]`) : null;
    if (row instanceof HTMLElement && typeof row.scrollIntoView === 'function') requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest' }));
  }, [selected]);
  // Dragging a row (pointer events, so it works in the desktop window too): press, move a few pixels,
  // and a line shows where the row will land; release to drop it there.
  const [drag, setDrag] = useState<{ id: string; startY: number; startScroll: number; dy: number; active: boolean } | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dragging = drag?.active ? drag.id : null;
  const [theme, setTheme] = useState<'dark' | 'light'>(account.settings.theme === 'dark' ? 'dark' : 'light');
  const [artMode, setArt] = useState<ShowcaseArt>(readShowcaseArt);
  const setArtMode = (m: ShowcaseArt) => {
    setArt(m);
    writeShowcaseArt(m);
  };
  const current = selected ?? shown[0] ?? gd.characters[0].id;
  const { url, error, current: imageCurrent } = useShowcaseImage(current, theme, artMode);
  const [adjusting, setAdjusting] = useState(false);
  // CH3: compact rows, remembered on this PC. CH5: the picture options sit in a popover. CH11: rows ticked for bulk actions.
  const [dense, setDenseState] = useState<boolean>(() => readPref<boolean>('czno.charListDense', false, (v): v is boolean => typeof v === 'boolean'));
  const setDense = (v: boolean) => {
    setDenseState(v);
    writePref('czno.charListDense', v);
  };
  // the owner 2026-12-13: the right-hand spot of each row shows the grade (default) or the partner, so the portrait stays clear.
  const [side, setSideState] = useState<'grade' | 'partner'>(() => readPref<'grade' | 'partner'>('czno.charListSide', 'grade', (v): v is 'grade' | 'partner' => v === 'grade' || v === 'partner'));
  const setSide = (v: 'grade' | 'partner') => {
    setSideState(v);
    writePref('czno.charListSide', v);
  };
  const [pictureOpen, setPictureOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pickedShown = shown.filter((id) => picked.has(id));
  const togglePicked = (id: string) => setPicked((cur) => (cur.has(id) ? new Set([...cur].filter((x) => x !== id)) : new Set([...cur, id])));
  // CH9: Up and Down move through the list (like Left and Right on the character page), unless a field has the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName))) return;
      const i = selected ? shown.indexOf(selected) : -1;
      const next = shown[e.key === 'ArrowDown' ? Math.min(shown.length - 1, i + 1) : Math.max(0, i - 1)];
      if (!next || next === selected) return;
      e.preventDefault();
      setSelected(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /**
   * Saves a new order after the player moved `id`. Unowned characters at or above its new place keep their
   * places from then on (the move arranged them); those below it stay at the bottom.
   */
  const setOrder = (next: string[], id?: string) => {
    const placed = new Set(account.settings.placedCharacters ?? []);
    if (id) for (const x of next.slice(0, next.indexOf(id) + 1)) if (!account.characters[x]?.owned) placed.add(x);
    updateSettings({ characterOrder: next, placedCharacters: [...placed] });
  };
  /**
   * The row under a screen height, and whether the pointer is in its lower half. The dragged row is skipped:
   * it follows the pointer, so it is always under it (dragging down found it first and showed no line).
   */
  const rowAt = (y: number, skip: string): { id: string; after: boolean } | null => {
    for (const el of listRef.current?.querySelectorAll<HTMLElement>('[data-row-id]') ?? []) {
      if (el.dataset.rowId === skip) continue;
      const r = el.getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) return { id: el.dataset.rowId!, after: y > r.top + r.height / 2 };
    }
    return null;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    if (!drag.active && Math.abs(e.clientY - drag.startY) < 5) return;
    // The dragged row follows the pointer (also when the list scrolls under it).
    const scroll = (listRef.current?.scrollTop ?? 0) - drag.startScroll;
    setDrag({ ...drag, active: true, dy: e.clientY - drag.startY + scroll });
    setDropAt(rowAt(e.clientY, drag.id));
    // Scroll the list when dragging near its top or bottom edge.
    const box = listRef.current?.getBoundingClientRect();
    if (box && listRef.current) {
      if (e.clientY < box.top + 36) listRef.current.scrollTop -= 12;
      else if (e.clientY > box.bottom - 36) listRef.current.scrollTop += 12;
    }
  };
  const onPointerUp = () => {
    if (drag?.active && dropAt && dropAt.id !== drag.id) setOrder(dropAt.after ? moveAfter(order, drag.id, dropAt.id) : moveBefore(order, drag.id, dropAt.id), drag.id);
    setDrag(null);
    setDropAt(null);
  };
  // Toolbar: move the selected character within the visible list.
  const pos = selected ? shown.indexOf(selected) : -1;
  // The position box shows the selected character's number; typing one moves them there.
  const [posDraft, setPosDraft] = useState('');
  useEffect(() => setPosDraft(pos >= 0 ? String(pos + 1) : ''), [pos, selected]);
  const moveTo = (text: string) => {
    const n = Math.round(Number(text));
    if (!selected || pos < 0 || !Number.isFinite(n) || n < 1) return setPosDraft(pos >= 0 ? String(pos + 1) : '');
    const to = Math.min(n, shown.length) - 1;
    if (to < pos) setOrder(moveBefore(order, selected, shown[to]), selected);
    else if (to > pos) setOrder(moveAfter(order, selected, shown[to]), selected);
    else setPosDraft(String(pos + 1));
  };
  const move = (where: 'top' | 'up' | 'down' | 'bottom') => {
    if (!selected || pos < 0) return;
    if (where === 'top' && pos > 0) setOrder(moveBefore(order, selected, shown[0]), selected);
    else if (where === 'up' && pos > 0) setOrder(moveBefore(order, selected, shown[pos - 1]), selected);
    else if (where === 'down' && pos < shown.length - 1) setOrder(moveAfter(order, selected, shown[pos + 1]), selected);
    else if (where === 'bottom' && pos < shown.length - 1) setOrder(moveAfter(order, selected, shown[shown.length - 1]), selected);
  };

  return (
    <div className={`char-list-view clv-stretch ${dense ? 'dense' : ''}`} data-testid="char-list-view">
      <div className="char-list-col">
        <div className="char-list-order" data-testid="list-order-toolbar">
          <span className="tiny muted">Priority</span>
          <input
            className="input sm order-num num"
            inputMode="numeric"
            value={posDraft}
            disabled={pos < 0}
            onChange={(e) => setPosDraft(e.target.value.replace(/[^0-9]/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && moveTo(posDraft)}
            onBlur={() => moveTo(posDraft)}
            title="Position: type a number and press Enter to move the selected character there"
            aria-label="Position"
            data-testid="order-num"
          />
          <button className="btn sm icon" onClick={() => move('top')} disabled={pos <= 0} title="Move to top" aria-label="Move to top" data-testid="order-top">
            <ArrowUpToLine size={14} />
          </button>
          <button className="btn sm icon" onClick={() => move('up')} disabled={pos <= 0} title="Move up" aria-label="Move up" data-testid="order-up">
            <ArrowUp size={14} />
          </button>
          <button className="btn sm icon" onClick={() => move('down')} disabled={pos < 0 || pos >= shown.length - 1} title="Move down" aria-label="Move down" data-testid="order-down">
            <ArrowDown size={14} />
          </button>
          <button className="btn sm icon" onClick={() => move('bottom')} disabled={pos < 0 || pos >= shown.length - 1} title="Move to bottom" aria-label="Move to bottom" data-testid="order-bottom">
            <ArrowDownToLine size={14} />
          </button>
          <button className={`btn sm icon ${dense ? 'primary' : ''}`} onClick={() => setDense(!dense)} title={dense ? 'Roomy rows' : 'Compact rows'} aria-label="Compact rows" aria-pressed={dense} data-testid="list-density">
            <Rows3 size={14} />
          </button>
          <button className="btn sm" onClick={() => setSide(side === 'grade' ? 'partner' : 'grade')} title={side === 'grade' ? 'Showing grades. Click to show partners instead.' : 'Showing partners. Click to show grades instead.'} aria-label="Show grade or partner" data-testid="list-side">
            {side === 'grade' ? 'Grade' : 'Partner'}
          </button>
        </div>
        <div className="char-legend tiny muted" data-testid="list-legend">
          Drag a row to change its priority. <GripVertical size={11} /> number = priority · <Lock size={11} /> build locked · tick rows for bulk actions.
        </div>
        {pickedShown.length > 0 && (
          <div className="char-bulk" data-testid="list-bulk">
            <b className="small">{pickedShown.length} selected</b>
            <button
              className="btn sm"
              onClick={() => {
                for (const id of pickedShown) updateCharacter(id, { locked: true });
                toast(`Locked ${pickedShown.length} build${pickedShown.length === 1 ? '' : 's'}.`, 'success');
              }}
              data-testid="bulk-lock"
            >
              <Lock size={12} /> Lock builds
            </button>
            <button
              className="btn sm"
              onClick={() => {
                for (const id of pickedShown) updateCharacter(id, { locked: false });
                toast(`Unlocked ${pickedShown.length} build${pickedShown.length === 1 ? '' : 's'}.`, 'success');
              }}
              data-testid="bulk-unlock"
            >
              Unlock
            </button>
            <button
              className="btn sm"
              onClick={() => {
                const set = new Set(pickedShown);
                setOrder([...order.filter((id) => set.has(id)), ...order.filter((id) => !set.has(id))], pickedShown[pickedShown.length - 1]);
                toast('Moved to the top of the priority list.', 'success');
              }}
              data-testid="bulk-top"
              title="Move the ticked characters to the top, keeping their order"
            >
              <ArrowUpToLine size={12} /> Priority to top
            </button>
            {props.onOptimizeRoster && (
              <button className="btn sm primary" onClick={props.onOptimizeRoster} data-testid="bulk-roster" title="Opens Goals, where Optimize roster finds one build per owned character">
                <Sparkles size={12} /> Optimize roster
              </button>
            )}
            <button className="btn sm ghost" onClick={() => setPicked(new Set())} data-testid="bulk-clear">
              Clear
            </button>
          </div>
        )}
      <div className="char-list" ref={listRef}>
        {shown.map((id) => {
          const c = gd.characterById[id];
          const st = account.characters[id];
          const partner = st?.partnerInstanceId ? account.partners.find((p) => p.id === st.partnerInstanceId)?.partnerId ?? null : null;
          const rank = props.ranks.get(id);
          return (
            <div
              key={id}
              className={`char-row attr-${c.attribute} ${selected === id ? 'active' : ''} ${dragging === id ? 'dragging' : ''} ${dragging && dropAt && dropAt.id === id && dropAt.id !== dragging ? (dropAt.after ? 'drop-after' : 'drop-before') : ''} ${st?.owned ? '' : 'unowned'}`}
              data-row-id={id}
              style={dragging === id ? { transform: `translateY(${drag?.dy ?? 0}px)` } : undefined}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                setDrag({ id, startY: e.clientY, startScroll: listRef.current?.scrollTop ?? 0, dy: 0, active: false });
                e.currentTarget.setPointerCapture?.(e.pointerId);
              }}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => {
                setDrag(null);
                setDropAt(null);
              }}
              onClick={() => setSelected(id)}
              onDoubleClick={() => props.onOpen(id, shown)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && setSelected(id)}
              data-testid={`char-row-${id}`}
            >
              <WidePortrait character={c} className="char-row-art" position={`50% ${ROW_ART_Y[c.id]?.[dense ? 'compact' : 'roomy'] ?? '18%'}`} />
              <span className="char-row-shade" />
              <span className="char-row-grip" title={`${c.name}: click to show, double-click to open, drag to change priority`}>
                <GripVertical size={14} />
                {order.indexOf(id) + 1}
              </span>
              <input
                type="checkbox"
                className="char-row-check"
                checked={picked.has(id)}
                onChange={() => togglePicked(id)}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                aria-label={`Select ${c.name}`}
                data-testid={`char-pick-${id}`}
              />
              <span className="char-row-text">
                <span className="char-row-name">
                  <b className="ellipsis" title={c.name}>{c.name}</b>
                  <ClassTag cls={c.class} iconOnly size={14} />
                </span>
                <span className="small">
                  E{st?.ego ?? 0}
                  {st?.level ? <span className="muted">Lv {st.level}</span> : null}
                  {st?.locked && (
                    <span className="char-row-locked" title="Build locked: the optimizer never takes these pieces" data-testid={`row-locked-${id}`}>
                      <Lock size={12} />
                    </span>
                  )}
                </span>
              </span>
              <span className="char-row-rank num" data-testid={`row-rank-${id}`} hidden={side !== 'grade'}>
                {side === 'grade' && rank && rank.percent > 0 ? (
                  <CharacterRankHelp characterId={id} rank={rank}>
                    <BuildRankBadge r={rank} height={16} />
                    <span className="char-row-pct num">{fmtGradePct(rank.percent)}</span>
                  </CharacterRankHelp>
                ) : null}
              </span>
              {side === 'partner' && partner && (
                <span className="char-row-partner" title={gd.partnerById[partner]?.name}>
                  <PartnerAvatar partnerId={partner} size={40} />
                </span>
              )}
            </div>
          );
        })}
      </div>
      </div>
      <div className="char-list-main">
        <div className="char-list-toolbar" data-testid="list-toolbar">
          <div className="toolbar-row">
            {selected && (
              <>
                <button className="btn primary sm" onClick={() => props.onOpen(selected, shown)} title="Open the character page">
                  <OpenIcon size={13} /> Open
                </button>
                <button className="btn sm" onClick={() => go('optimizer', { characterId: selected })} title="Optimize this character's build" data-testid="list-optimize">
                  <Sparkles size={13} /> Optimize
                </button>
                <ShowcaseButton characterId={selected} />
                <LockBuildButton characterId={selected} labelled testId="list-lock-build" />
                <button className={`btn sm ${pictureOpen ? 'primary' : ''}`} onClick={() => setPictureOpen(!pictureOpen)} aria-expanded={pictureOpen} title="Picture options: your own picture, the art style, Adjust image, theme" data-testid="list-picture-toggle">
                  <ImageIcon size={13} /> Picture
                </button>
                <PartnerPassive key={selected} characterId={selected} />
              </>
            )}
            <span className="toolbar-spacer" />
          <button
            className="btn sm"
            onClick={() => {
              updateSettings({ characterOrder: [], placedCharacters: [] });
              toast('Priority follows build rank again.', 'success');
            }}
            title="Priority: forget your order and go back to best build rank first"
            data-testid="reset-priority"
          >
            <RotateCcw size={13} /> Priority by build rank
          </button>

          </div>
          {selected && pictureOpen && (
            <div className="toolbar-row toolbar-picture char-popover" data-testid="list-picture-controls">
              <span className="toolbar-label">Picture</span>
              <PortraitPicker characterId={selected} toolbar />
              <Seg size="sm" value={artMode} onChange={setArtMode} options={SHOWCASE_ART_OPTIONS} />
              <button className="btn sm" onClick={() => setAdjusting(true)} disabled={artMode !== 'class'} title={artMode === 'class' ? "Move and zoom this character's class picture" : 'Switch to Class to adjust the picture'} data-testid="list-adjust-image">
                <Crop size={13} /> Adjust image
              </button>
              <Seg size="sm" value={theme} onChange={setTheme} options={[{ value: 'dark', label: <Moon size={13} />, title: 'Dark showcase theme' }, { value: 'light', label: <Sun size={13} />, title: 'Light showcase theme' }]} />

            </div>
          )}
          {selected && !account.inventory.some((f) => f.equippedBy === selected) && (
            <div className="toolbar-row" data-testid="list-no-build">
              <span className="small muted">No pieces equipped for this character yet.</span>
              <button className="btn sm primary" onClick={() => go('optimizer', { characterId: selected })} data-testid="list-equip-best">
                <Sparkles size={13} /> Find the best pieces
              </button>
            </div>
          )}
          {selected && <LevelWarning characterId={selected} />}
          {selected && (
            <div className="toolbar-row">
              <SuggestedRelicsPanel characterId={selected} compact testId="list-suggested-relics" />
            </div>
          )}
          {selected && <GoalBars characterId={selected} rank={props.ranks.get(selected)} />}
        </div>
        {adjusting && selected && <AdjustImageDialog characterId={selected} theme={theme} onClose={() => setAdjusting(false)} />}
        <div className="char-list-showcase">
          {error ? (
            <p className="small warn-text">{error}</p>
          ) : url ? (
            <img src={url} alt="" className={`char-list-image ${imageCurrent ? '' : 'updating'}`} data-testid="list-showcase" />
          ) : (
            <p className="muted">Rendering…</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Same button and dialog as the character page: the showcase settings (theme, art, framing) and Save PNG live in the dialog. */
function ShowcaseButton(props: { characterId: string }) {
  const [open, setOpen] = useState(false);
  if (!window.czno) return null;
  return (
    <>
      <button className="btn sm" onClick={() => setOpen(true)} data-testid="list-showcase-btn">
        <ImageIcon size={13} /> Showcase PNG
      </button>
      {open && <ShowcaseDialog characterId={props.characterId} onClose={() => setOpen(false)} />}
    </>
  );
}
