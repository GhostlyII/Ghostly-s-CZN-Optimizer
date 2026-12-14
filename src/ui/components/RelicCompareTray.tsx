import { Copy, GripVertical, Maximize2, Minimize2, RefreshCw, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { elementStatFor, finalStatsFromVec, withoutRelicSlot } from '../../domain/calc/stats';
import { preCombatRelics } from '../../domain/relics/saveData';
import { relicCfgOf, relicLineKey, relicLineState, stackWord } from '../../domain/relics/relicCombat';
import { hitChange, stackBreakEven, stacksProvider, usedInputs } from '../../domain/relics/kitGain';
import { estimateColumn, rowLabel, ROW_ORDER, type EstimateInput, type KitInput, type StatusCell } from '../../domain/relics/damageEstimate';
import { PEAK_AP, cardLabel, cardSummary, damageParts, epiphaniesOf, estimateCardOf, hasNumbers, isX, kitAbilities, kitOf, madeBy, mainCard, pickerCards, withEpiphany } from '../../domain/relics/kit';
import { damagingFocusCards, saveDataFocus } from '../../domain/relics/saveDataFocus';
import { enemyLevel, MAX_ENEMY_LEVEL, type EnemyLevel } from '../../domain/relics/enemyDefense';
import { relicCompareMatrix, MAX_COMPARE } from '../../domain/relics/rosterPicks';
import type { RelicItem } from '../../domain/relics/relics';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { readRecentCharacters } from '../recentChars';
import { useBuild, useCharState, useOptimizerConfig } from '../hooks';
import { CardFace, CardPicker } from './CardFace';
import { KeywordText } from './KeywordText';
import { shownText } from '../../domain/gameText';
import { RelicPicture } from './RelicPicture';
import { SearchSelect } from './SearchSelect';

/** Drag types: a relic card dragged from the list, and a column header dragged inside the tray. */
export const RELIC_DRAG = 'text/x-czno-relic';
const COL_DRAG = 'text/x-czno-relic-col';

/**
 * Relics compare tray (the owner, 2026-11-27): up to four pieces of ONE slot side by side in equal columns, docked at the bottom of the page so it
 * grows upward and never pushes the list or moves your scroll position. A relic joins with its Compare button or by dragging its card onto the
 * tray (onto a column to replace that one); columns reorder by dragging their header; the X removes one. Long effect text starts collapsed.
 */
export function RelicCompareTray(props: {
  items: RelicItem[];
  onRemove(id: string): void;
  onClear(): void;
  onAdd(id: string): void;
  onReplace(index: number, id: string): void;
  onMove(from: number, to: number): void;
}) {
  const { items } = props;
  const open = items.length > 0;
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [over, setOver] = useState<number | 'tray' | null>(null);
  const rows = useMemo(() => relicCompareMatrix(items), [items]);
  const damageText = useRef<string[]>([]);
  const copyText = () => {
    const lines = [`Relic comparison: ${items.map((i) => i.name).join(' | ')}`];
    for (const r of rows) lines.push(`${r.label}: ${r.cells.map((c) => c.replace(/\n/g, ' / ')).join(' | ')}`);
    lines.push(...damageText.current);
    const text = lines.join('\n');
    void navigator.clipboard?.writeText(text).then(() => useUi.getState().toast('Comparison copied as text.', 'success'), () => useUi.getState().toast('Could not copy to the clipboard.', 'error'));
  };
  const box = useRef<HTMLDivElement>(null);
  // Sit over the page area only (right of the sidebar, left of the scrollbar), whatever the sidebar width is.
  const [frame, setFrame] = useState<{ left: number; width: number; top: number; height: number }>({ left: 0, width: 0, top: 0, height: 0 });
  useEffect(() => {
    const main = document.querySelector('.main') as HTMLElement | null;
    const measure = () => { if (main) { const r = main.getBoundingClientRect(); setFrame({ left: r.left, width: main.clientWidth, top: r.top, height: main.clientHeight }); } };
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver !== 'undefined' && main ? new ResizeObserver(measure) : null;
    if (main) ro?.observe(main);
    return () => { window.removeEventListener('resize', measure); ro?.disconnect(); };
  }, []);
  // The panel sits in the page, right under the filters. When it appears, grows or shrinks while you are scrolled below it, the scroll
  // position moves by exactly its height, so what you are looking at stays put and you scroll up to see the comparison. At the top of the
  // page, with the panel in view, the list is simply pushed down.
  const lastH = useRef(0);
  const lastTop = useRef(0);
  // 5.0.128 Expand: the panel fills the page area (fixed) for focused comparing; a spacer of its last height keeps the page where it was, and
  // the scroll compensation pauses meanwhile. Esc or the button returns. Dragging pieces in still works in the normal view.
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);
  expandedRef.current = expanded;
  const [spacer, setSpacer] = useState(0);
  const toggleExpanded = () => {
    if (!expanded) setSpacer(box.current?.offsetHeight ?? 0);
    setExpanded(!expanded);
  };
  useEffect(() => {
    if (!expanded) return;
    // Not while a dialog is open over it: Esc closes the dialog only (review 5.0.128, like SlotPicker).
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[aria-modal="true"]')) setExpanded(false); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [expanded]);
  useEffect(() => { if (!open) setExpanded(false); }, [open]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const scroller = el.closest('.main') as HTMLElement | null;
    lastH.current = 0;
    const apply = () => {
      if (expandedRef.current) return;
      const h = el.offsetHeight;
      const delta = h - lastH.current;
      lastH.current = h;
      if (!delta || !scroller) return;
      lastTop.current = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      // overflow-anchor is off on the page area (see .main), so the browser does not also move the scroll position.
      if (scroller.scrollTop > lastTop.current + 4) scroller.scrollTop += delta;
    };
    apply();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      // The panel is going away: take its height back out of the scroll position the same way.
      if (scroller && lastH.current && scroller.scrollTop > lastTop.current + 4) scroller.scrollTop = Math.max(0, scroller.scrollTop - lastH.current);
      lastH.current = 0;
    };
  }, [open]);

  // While a card is being dragged and the tray is empty, a slim drop bar offers itself.
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const on = (e: DragEvent) => setDragging(!!e.dataTransfer?.types.includes(RELIC_DRAG));
    const off = () => setDragging(false);
    window.addEventListener('dragstart', on);
    window.addEventListener('dragend', off);
    window.addEventListener('drop', off);
    return () => { window.removeEventListener('dragstart', on); window.removeEventListener('dragend', off); window.removeEventListener('drop', off); };
  }, []);

  const cols = `120px repeat(${items.length}, minmax(0, 1fr))`;
  const onDrop = (e: React.DragEvent, index: number | null) => {
    e.preventDefault();
    setOver(null);
    const col = e.dataTransfer.getData(COL_DRAG);
    const relic = e.dataTransfer.getData(RELIC_DRAG);
    if (col !== '' && index !== null) props.onMove(Number(col), index);
    else if (relic) {
      if (index === null) props.onAdd(relic);
      else props.onReplace(index, relic);
    }
  };
  /**
   * The column under the pointer, over its full height (5.0.125 review): the "Add" area means add (null); any cell of a column, or any point
   * between the left and right edge of its header, means that column; elsewhere (the label column) means add.
   */
  const colOf = (e: React.DragEvent): number | null => {
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('[data-add]')) return null;
    const el = t?.closest?.('[data-col]') as HTMLElement | null;
    if (el) return Number(el.dataset.col);
    const heads = Array.from(box.current?.querySelectorAll<HTMLElement>('.relic-tray-head[data-col]') ?? []);
    for (const h of heads) {
      const r = h.getBoundingClientRect();
      if (r.width && e.clientX >= r.left - 8 && e.clientX <= r.right + 8) return Number(h.dataset.col);
    }
    return null;
  };
  const allow = (e: React.DragEvent, target: number | 'tray') => {
    if (e.dataTransfer.types.includes(RELIC_DRAG) || e.dataTransfer.types.includes(COL_DRAG)) {
      e.preventDefault();
      setOver(target);
    }
  };

  if (!open) {
    if (!dragging) return null;
    return (
      <div
        className={`relic-tray relic-tray-empty ${over === 'tray' ? 'over' : ''}`}
        style={{ left: frame.left, width: frame.width || undefined }}
        onDragOver={(e) => allow(e, 'tray')}
        onDragLeave={() => setOver(null)}
        onDrop={(e) => onDrop(e, null)}
        data-testid="relic-compare-dropzone"
      >
        <b>Drop here to start comparing</b>
      </div>
    );
  }
  return (
    <>
      {expanded && <div style={{ height: spacer, marginBottom: 12 }} aria-hidden data-testid="relic-compare-spacer" />}
      <div
        ref={box}
        className={`relic-panel ${over === 'tray' ? 'over' : ''} ${expanded ? 'expanded' : ''}`}
        style={expanded ? { left: frame.left + 12, width: Math.max(0, frame.width - 24), top: frame.top + 12, maxHeight: Math.max(0, frame.height - 24) } : undefined}
        onDragOver={(e) => allow(e, colOf(e) ?? 'tray')}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }}
        onDrop={(e) => onDrop(e, colOf(e))}
        data-testid="relic-compare"
      >
        <div className="row wrap" style={{ gap: 8, marginBottom: 6 }}>
          <b>Compare</b>
          <span className="small muted">
            {items.length} of {MAX_COMPARE} pieces. Drag a card onto a column to replace it{items.length < MAX_COMPARE ? ', or onto "Add" to add it' : ''}; drag a header to reorder.
          </span>
          <span style={{ flex: 1 }} />
          <button className="btn ghost sm" onClick={toggleExpanded} title={expanded ? 'Back to the Relics page (Esc)' : 'Fill the page area with the comparison'} aria-pressed={expanded} data-testid="relic-compare-expand">
            {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />} {expanded ? 'Back' : 'Expand'}
          </button>
          <button className="btn ghost sm" onClick={copyText} title="Copy the comparison as text (for Discord)" data-testid="relic-compare-copy">
            <Copy size={13} /> Copy
          </button>
          <button className="btn ghost sm" onClick={props.onClear} data-testid="relic-compare-clear">
            <X size={13} /> Clear
          </button>
        </div>
        <div className="relic-tray-scroll relic-tray-body">
          <div className="relic-tray-main">
          <div className="relic-tray-grid" style={{ gridTemplateColumns: cols }} data-testid="relic-compare-table">
            <span />
            {items.map((it, i) => (
              <div
                key={it.id}
                className={`relic-tray-head ${over === i ? 'over' : ''}`}
                data-col={i}
                draggable
                onDragStart={(e) => { e.dataTransfer.setData(COL_DRAG, String(i)); e.dataTransfer.effectAllowed = 'move'; }}
                data-testid={`relic-compare-col-${i}`}
              >
                <GripVertical size={14} className="faint" aria-hidden />
                <RelicPicture item={it} size={40} />
                <b className="relic-tray-name" title={it.name}>{it.name}</b>
                <button className="btn ghost sm icon" onClick={() => props.onRemove(it.id)} aria-label={`Remove ${it.name} from the comparison`} data-testid={`relic-compare-x-${i}`}>
                  <X size={13} />
                </button>
              </div>
            ))}
            {rows.map((r) => {
              const isEffects = r.label === 'Effects';
              return (
                <div key={r.label} className="relic-tray-row" data-differs={r.same ? 'no' : 'yes'} data-testid={`relic-compare-row-${r.label.toLowerCase().replace(/\W+/g, '-')}`} style={{ display: 'contents' }}>
                  <span className="small muted relic-tray-label">
                    {r.label}{r.same ? '' : ' *'}
                    {isEffects && (
                      <button className="btn ghost sm" style={{ display: 'block', padding: 0, height: 'auto' }} onClick={() => setEffectsOpen(!effectsOpen)} aria-expanded={effectsOpen} data-testid="relic-compare-effects-toggle">
                        {effectsOpen ? 'Hide' : 'Show'}
                      </button>
                    )}
                  </span>
                  {r.cells.map((c, i) => (
                    <span key={i} data-col={i} className={`relic-tray-cell ${r.same ? '' : 'differs'} ${isEffects && !effectsOpen ? 'clamped' : ''} ${over === i ? 'col-over' : ''}`} style={{ whiteSpace: 'pre-line' }}>
                      {isEffects ? <EffectLines item={items[i]} /> : c}
                    </span>
                  ))}
                </div>
              );
            })}
          </div>
          <Damage items={items} over={over} report={(lines) => { damageText.current = lines; }} />
          </div>
          {items.length < MAX_COMPARE && (
            <div className={`relic-tray-add ${over === 'tray' ? 'over' : ''}`} data-add="1" data-testid="relic-compare-add">
              <b>+ Add</b>
              <span className="tiny muted">Drop a {items[0] ? items[0].slot : 'relic'} here or use its Compare button ({items.length}/{MAX_COMPARE})</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** Compare memory (5.0.125): the chosen character, card, AP and enemies stay until the app closes. */
let rememberedCharacter = '';
const rememberedCard = new Map<string, string>();
let rememberedAp = PEAK_AP;
let rememberedEnemies = 1;
/** 5.0.132: the enemy level the estimate uses (0 = no defense) and whether the worked-out Hit is shown. */
let rememberedEnemyLevel = 0;
let rememberedMath = false;

const EGO_COLOUR: Record<string, string> = { passion: 'RED', order: 'GREEN', justice: 'BLUE', instinct: 'ORANGE', void: 'PURPLE' };

function Damage({ items, over, report }: { items: RelicItem[]; over: number | 'tray' | null; report(lines: string[]): void }) {
  const gd = useApp((s) => s.gd);
  const characters = useApp((s) => s.account.characters);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const pool = useMemo(() => {
    const owned = gd.characters.filter((c) => characters[c.id]?.owned);
    return owned.length ? owned : gd.characters;
  }, [gd, characters]);
  // Default: the character you last opened (if in the list), else the first one.
  const [cid, setCidState] = useState(() => rememberedCharacter || readRecentCharacters().find((id) => pool.some((c) => c.id === id)) || '');
  const setCid = (id: string) => { rememberedCharacter = id; setCidState(id); };
  const chosen = cid && gd.characterById[cid] ? cid : pool[0]?.id ?? '';
  const kit = useMemo(() => kitOf(chosen), [chosen]);
  // 5.0.130 (the owner): every card of the kit, not only damage cards; the main card is picked first.
  const entries = useMemo(() => pickerCards(kit), [kit]);
  const main = useMemo(() => mainCard(kit), [kit]);
  const [cardId, setCardIdState] = useState(() => rememberedCard.get(chosen) ?? '');
  const setCardId = (id: string) => { rememberedCard.set(chosen, id); setCardIdState(id); };
  useEffect(() => { setCardIdState(rememberedCard.get(chosen) ?? ''); }, [chosen]);
  // 5.0.138: the cards the game's Save Data builds around; with no saved choice the default is the first one that deals damage (else the main card).
  const focusIds = useMemo(() => saveDataFocus(chosen).cards.map((c) => c.id), [chosen]);
  const focusDefault = useMemo(() => damagingFocusCards(chosen).find((c) => entries.some((x) => x.card.id === c.id)) ?? null, [chosen, entries]);
  const base = entries.find((x) => x.card.id === cardId)?.card ?? focusDefault ?? main ?? entries[0]?.card ?? null;
  const epiphanies = base ? epiphaniesOf(kit, base.id) : [];
  const epiphany = base ? characters[chosen]?.epiphanies?.[base.id] ?? 0 : 0;
  const setEpiphany = (n: number) => {
    if (!base) return;
    const next = { ...(characters[chosen]?.epiphanies ?? {}) };
    if (n) next[base.id] = n;
    else delete next[base.id];
    updateCharacter(chosen, { epiphanies: next });
  };
  const card = base ? withEpiphany(kit, base, epiphany) : null;
  // A split choice without numbers stands for the card it gives (Friends from Fairy Tales: Doggie -> the created Doggie).
  const used = card ? estimateCardOf(kit, card) : null;
  const [ap, setApState] = useState(rememberedAp);
  const setAp = (n: number) => { const v = Math.max(0, Math.min(20, Math.round(n) || 0)); rememberedAp = v; setApState(v); };
  const [enemies, setEnemiesState] = useState(rememberedEnemies);
  const setEnemies = (n: number) => { rememberedEnemies = n; setEnemiesState(n); };
  const [enemyLvl, setEnemyLvlState] = useState(rememberedEnemyLevel);
  const setEnemyLvl = (n: number) => { const v = Math.max(0, Math.min(MAX_ENEMY_LEVEL, Math.round(n) || 0)); rememberedEnemyLevel = v; setEnemyLvlState(v); };
  const enemyRow = enemyLevel(enemyLvl);
  const perEnemy = items.some((it) => it.effects?.some((e) => e.perEnemy));
  const ch = gd.characterById[chosen];
  const kitInput = useMemo<KitInput | null>(
    () => {
      if (!ch) return null;
      // Every saved epiphany counts for what the kit can do (review 5.0.127: Renoa draws only through one of hers).
      const saved = Object.entries(characters[chosen]?.epiphanies ?? {})
        .map(([baseId, n]) => kit.find((c) => c.id === baseId && c.role !== 'epiphany') ? withEpiphany(kit, kit.find((c) => c.id === baseId)!, n) : null)
        .filter((c): c is NonNullable<typeof c> => !!c && c.role === 'epiphany');
      return { name: ch.name, kit, card: used, abilities: kitAbilities(kit, [...(used ? [used] : []), ...saved]), ap, enemies };
    },
    [ch, kit, used, ap, enemies, characters, chosen],
  );
  const [picking, setPicking] = useState(false);
  useEffect(() => setPicking(false), [chosen]);
  const role = base ? (base.id === main?.id ? 'Main card' : base.role === 'ego' ? 'Ego card' : base.role === 'created' ? 'Created card' : base.role === 'split' ? 'Split card' : base.role === 'unique' ? 'Unique card' : 'Starting card') : '';
  const from = base ? madeBy(kit, base) : null;
  return (
    <div className="stack tight relic-damage-section" data-testid="relic-damage">
      <div className="row wrap relic-damage-head" style={{ gap: 12 }}>
        <h3 style={{ margin: 0 }}>Estimated for</h3>
        <SearchSelect className="relic-damage-who" options={pool.map((c) => ({ value: c.id, label: c.name }))} value={chosen} onChange={setCid} ariaLabel="Character for the estimate" testId="relic-damage-who" />
        {/* 5.0.132 (the owner: accuracy): the enemy's defense from the game's own table; 0 = no defense (the default, unchanged). */}
        <label className="row small relic-enemy" style={{ gap: 6 }} title={`The game's enemy stat levels 1-${MAX_ENEMY_LEVEL} (monster stats stat_1 .. stat_${MAX_ENEMY_LEVEL}): the estimate multiplies damage by that level's damage rate. 0 = no defense. Stages use their own enemy rows, so a level is a close guide. Fixed Damage is left as it is (the game: it ignores persistent effects).`}>
          Enemy level
          <input className="input sm" type="number" min={0} max={MAX_ENEMY_LEVEL} value={enemyLvl} onChange={(e) => setEnemyLvl(Number(e.target.value))} style={{ width: 64 }} aria-label="Enemy level for defense (0 = no defense)" data-testid="relic-enemy-level" />
          <span className="tiny muted" data-testid="relic-enemy-rate">{enemyRow ? `damage rate ${enemyRow.rate} (DEF ${enemyRow.def})` : 'no defense'}</span>
        </label>
      </div>
      {card && base ? (
        // 5.0.128 (the owner): the picked card large enough to read, its text beside it; "Change card" opens the picker with all the kit's cards.
        <div className="relic-card-pick">
          <CardFace key={card.art ?? card.id} card={card} name={cardLabel(base)} size="lg" attribute={ch?.attribute} selected onClick={() => setPicking(!picking)} pickerToggle title="Change the card the damage rows use" testId="relic-damage-card-face" />
          <div className="stack tight relic-card-info">
            <div className="row wrap" style={{ gap: 8, alignItems: 'baseline' }}>
              <b className="relic-card-title" data-testid="relic-damage-card">{cardLabel(base)}</b>
              <span className="tiny muted">
                {role}
                {from ? ` · ${from}` : ''}
                {card.epiphany ? ` · Epiphany ${card.epiphany}` : ''}
              </span>
            </div>
            <span className="small relic-damage-card-line" title={shownText(card)} data-testid="relic-damage-card-line">
              {shownText(card) || 'no text'}
            </span>
            <span className="tiny muted" data-testid="relic-damage-card-summary">
              {cardSummary(kit, card)}
              {used && !hasNumbers(used) ? `. ${used.effects.some((e) => e.status) ? "This card works through a status, so there's no direct damage estimate here" : 'This card has no damage value to estimate here'}${kitInput && (kitInput.abilities.shields || kitInput.abilities.heals) ? `; Shield / Heal use ${ch ? `${ch.name}'s` : 'the kit\'s'} own cards` : ''}.` : used && !damageParts(used).length && used.effects.some((e) => e.kind === 'damage' && !e.status) ? '. Its damage is Fixed or changes in the fight, so the damage rows are left out.' : ''}
            </span>
            <div className="row wrap" style={{ gap: 10, marginTop: 4 }}>
              {epiphanies.length > 0 && (
                <span className="row small" style={{ gap: 4 }} title="Your epiphany for this card (saved with your account data)" data-testid="relic-damage-epiphany">
                  Epiphany
                  {[{ n: 0, text: shownText(base), label: 'Base' }, ...epiphanies.map((c) => ({ n: c.epiphany ?? 0, text: shownText(c), label: String(c.epiphany) }))].map((o) => (
                    <button key={o.n} className={`chip ${epiphany === o.n ? 'on' : ''}`} onClick={() => setEpiphany(o.n)} aria-pressed={epiphany === o.n} title={o.text} data-testid={`relic-damage-epiphany-${o.n}`}>
                      {o.label}
                    </button>
                  ))}
                </span>
              )}
              {isX(card) && (
                <label className="row small" style={{ gap: 6 }} title="X is the number of Action Points (AP) spent. A turn starts with 3 AP. The starting estimate uses the same high-spend setting as Suggested relics.">
                  Action Points spent (AP)
                  <input className="input sm" type="number" min={0} max={20} value={ap} onChange={(e) => setAp(Number(e.target.value))} style={{ width: 56 }} aria-label="Action Points spent on the X-cost card" data-testid="relic-damage-ap" />
                </label>
              )}
              {perEnemy && (
                <span className="row small" style={{ gap: 4 }} title="For effects that count each enemy">
                  Enemies
                  {[1, 3, 5].map((n) => (
                    <button key={n} className={`chip ${enemies === n ? 'on' : ''}`} onClick={() => setEnemies(n)} aria-pressed={enemies === n} data-testid={`relic-damage-enemies-${n}`}>
                      {n}
                    </button>
                  ))}
                </span>
              )}
            </div>
            <div>
              <button className="btn ghost sm" onClick={() => setPicking(!picking)} aria-expanded={picking} data-card-picker-toggle="1" data-testid="relic-damage-change-card">
                <RefreshCw size={13} /> Change card ({entries.length})
              </button>
            </div>
          </div>
          {picking && (
            <CardPicker
              kit={kit}
              entries={entries}
              mainId={main?.id ?? null}
              focusIds={focusIds}
              current={base.id}
              attribute={ch?.attribute}
              onPick={(id) => { setCardId(id); setPicking(false); }}
              onClose={() => setPicking(false)}
            />
          )}
        </div>
      ) : (
        <span className="small muted" data-testid="relic-damage-card-line">
          {ch?.name ?? 'This character'} has no damage card; the rows show shield and heal.
        </span>
      )}
      {chosen && ch && kitInput && <Estimates characterId={chosen} kit={kitInput} egoType={EGO_COLOUR[ch.attribute] ?? ''} items={items} over={over} report={report} perEnemy={perEnemy} enemy={enemyRow} />}
    </div>
  );
}

const fmt = (n: number) => Math.round(n).toLocaleString();
/** The enemy the numbers are for, the same words on screen and in the copied text (review 5.0.132). */
const enemyText = (enemy: EnemyLevel | null) =>
  enemy ? `enemy level ${enemy.level} (damage x ${enemy.rate}, the game's damage rate for that level; Fixed Damage left as it is)` : 'enemy at 0 defense';
/** "Punishment x1 (2 per turn)" for the Status effects row. */
const statusTitle = (st: StatusCell) => `${st.title ?? `${st.name}${st.varies ? '' : ` x${st.stacks}`}`}${st.frequency ? ` (${st.frequency})` : ''}`;

/** The Effects cell with each keyword explained on hover (5.0.129), in the same form as the copied text ("Self: ... (condition) · 2 per turn"). */
function EffectLines({ item }: { item: RelicItem }) {
  return (
    <>
      {item.lines.map((l, i) => (
        <span key={i} style={{ display: 'block' }}>
          {l.scope === 'team' ? 'Team' : 'Self'}: <KeywordText text={shownText(l)} keywords={l.keywords} skip={l.createdCards} />
          {l.condition ? ` (${l.condition})` : ''}
          {l.frequency ? ` · ${l.frequency}` : ''}
        </span>
      ))}
    </>
  );
}
const APPLIES_MARK: Record<string, string> = { always: '●', when: '◐', never: '✕', none: '○' };

/** "+12 / +4%" against the same build without a relic in this slot; nothing when equal. */
function diffText(v: number, first: number): string {
  const d = Math.round(v) - Math.round(first);
  if (!d) return '';
  const pct = first ? (d / first) * 100 : 0;
  return `${d > 0 ? '+' : ''}${d.toLocaleString()}${first ? ` / ${pct > 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) < 10 ? 1 : 0)}%` : ''}`;
}

function Estimates(props: { characterId: string; kit: KitInput; egoType: string; items: RelicItem[]; over: number | 'tray' | null; report(lines: string[]): void; perEnemy: boolean; enemy: EnemyLevel | null }) {
  const { characterId, kit, egoType, items, over, report, perEnemy, enemy } = props;
  const [showMath, setShowMathState] = useState(rememberedMath);
  const setShowMath = (v: boolean) => { rememberedMath = v; setShowMathState(v); };
  const gd = useApp((s) => s.gd);
  const build = useBuild(characterId);
  const ch = gd.characterById[characterId];
  // 5.0.133: the estimate adds the compared piece itself, so the Save Data relic in that slot is left out here (else it would
  // count twice, and "no relic" would still hold one); the save's pieces in the other slots stay.
  const charState = useCharState(characterId);
  const slot = items[0]?.slot ?? null;
  const f = useMemo(
    () => (build.prepared.relicVec || build.prepared.relicCombatVec ? finalStatsFromVec(withoutRelicSlot(build.prepared, charState, slot), build.stats.gearVec) : build.stats.finals),
    [build.prepared, build.stats, charState, slot],
  );
  // 5.0.141: stack counters are the Optimizer's own relic settings: a change here is a change there.
  const optCfg = useOptimizerConfig(characterId);
  const setOptimizerConfig = useApp((s) => s.setOptimizerConfig);
  // Only relics this character has chosen (Save Data pick or by hand) are saved with the Optimizer's settings; a piece that is merely being compared keeps
  // its counter here in the tray (it counts nowhere else, so nothing is saved for it).
  const chosen = useMemo(() => new Set(preCombatRelics(charState).relics.map((r) => r.id)), [charState]);
  const [trayStacks, setTrayStacks] = useState<Record<string, { stacks: number }>>({});
  const relicCfg = useMemo(() => {
    const saved = relicCfgOf(optCfg.objective);
    return Object.keys(trayStacks).length ? { ...saved, relicLines: { ...(saved?.relicLines ?? {}), ...trayStacks } } : saved;
  }, [optCfg.objective, trayStacks]);
  const setStacks = (item: RelicItem, effectIndex: number, n: number) => {
    const key = relicLineKey(item.id, effectIndex);
    if (!chosen.has(item.id)) {
      setTrayStacks((t) => ({ ...t, [key]: { stacks: n } }));
      return;
    }
    setTrayStacks((t) => { const { [key]: _gone, ...rest } = t; return rest; });
    const lines = { ...(optCfg.objective.relicLines ?? {}), [key]: { ...(optCfg.objective.relicLines?.[key] ?? {}), stacks: n } };
    setOptimizerConfig(characterId, { ...optCfg, objective: { ...optCfg.objective, relicLines: lines } });
  };
  const baseDef = build.prepared.base.def;
  // One build read for the whole panel; recomputed only when the pieces, the card or the build change.
  const calc = useMemo(() => {
    const input: EstimateInput = {
      atk: f.atk,
      def: f.def,
      baseDef,
      critRate: f.critRate,
      critDmg: f.critDmg,
      elemental: f[elementStatFor(ch.attribute)] ?? 0,
      extraDmg: f.extraDmg ?? 0,
      dotDmg: f.dotDmg ?? 0,
      atkCoefficient: gd.formulas.damage.atkCoefficient,
      defBased: gd.formulas.damage.defBased,
      weaknessMultiplier: gd.formulas.damage.elementalAdvantage,
      critModel: gd.formulas.damage.critModel as EstimateInput['critModel'],
      shieldCoefficient: gd.formulas.shieldHeal.coefficient,
      additionalDefEfficiency: gd.formulas.shieldHeal.additionalDefEfficiency,
      egoType,
      hp: f.hp,
      enemyRate: enemy?.rate,
    };
    const cols = items.map((it) => estimateColumn(it, input, { ...kit, stacks: stacksProvider(it, characterId, relicCfg) }));
    // The stacking pieces' counters, one per stacking effect, and where a stacking piece starts to beat the other (exactly one stacking column).
    // A counter only for lines the resolver treats as stacking (relicLineState.maxStacks), the same ones the Optimizer lists.
    const stackers = items.flatMap((it, i) => (it.effects ?? []).flatMap((_, idx) => (relicLineState(characterId, it, idx, relicCfg)?.maxStacks ? [{ col: i, item: it, idx }] : [])));
    const stackerCols = [...new Set(stackers.map((s) => s.col))];
    const breakEven = stackerCols.length === 1 ? items.flatMap((it, i) => (i === stackerCols[0] ? [] : [stackBreakEven(items[stackerCols[0]], it, input, kit, characterId, relicCfg)])).filter((b): b is NonNullable<typeof b> => !!b) : [];
    return { cols, none: estimateColumn(null, input, kit), stackers, breakEven };
  }, [items, f, ch, gd, baseDef, kit, egoType, enemy, characterId, relicCfg]);
  const { cols, none, stackers, breakEven } = calc;
  // the owner (5.0.126 / 5.0.127): only rows the kit has AND the compared pieces change.
  const rows = ROW_ORDER.filter((key) => none.rows[key] !== undefined && cols.some((c) => c.marks[key] || Math.round(c.rows[key] ?? 0) !== Math.round(none.rows[key] ?? 0)));
  const sharedMath = cols.length > 1
    ? (cols[0]?.math ?? []).filter((line) => cols.every((column) => column.math.includes(line)))
    : [];
  const mathLines = (c: (typeof cols)[number]) => {
    const before = none.rows.normal;
    const after = c.rows.normal;
    const detail = c.math.filter((line) => !sharedMath.includes(line));
    return before === undefined || after === undefined ? detail : [...detail, `Hit with the piece: ${hitChange(before, after)}`];
  };
  const hasProcs = cols.some((c) => c.procs.length > 0);
  const hasStatuses = cols.some((c) => c.statuses.length > 0);
  const hasNotCounted = cols.some((c) => c.notCounted.length > 0);
  const showX = kit.card ? isX(kit.card) : false;
  const anyApprox = cols.some((c) => c.approx);
  const grid = { gridTemplateColumns: `120px repeat(${items.length}, minmax(0, 1fr))` };
  useEffect(() => {
    const card = kit.card ? `${cardLabel(kit.card)}${kit.card.epiphany ? ` (Epiphany ${kit.card.epiphany})` : ''}` : 'no damage card';
    const cell = (c: (typeof cols)[number], key: (typeof rows)[number]) => {
      const d = diffText(c.rows[key] ?? 0, none.rows[key] ?? 0);
      return `${fmt(c.rows[key] ?? 0)}${d ? ` (${d})` : ''}`;
    };
    report([
      `Estimated for ${ch.name}, card: ${card}${showX ? `, AP spent ${kit.ap}` : ''}${perEnemy ? `, ${kit.enemies} enemies` : ''} (${enemyText(enemy)}, estimate):`,
      `Applies: ${cols.map((c) => `${APPLIES_MARK[c.applies.status]} ${c.applies.text}`).join(' | ')}`,
      ...(showX ? [`X: ${cols.map((c) => `X = ${c.x}`).join(' | ')}`] : []),
      ...rows.map((key) => `${rowLabel(key, kit)}: ${cols.map((c) => cell(c, key)).join(' | ')}`),
      ...(hasProcs ? [`Triggered effects: ${cols.map((c) => c.procs.map((p) => `${p.label}${p.value !== null ? ` ${fmt(p.value)}` : ''}: ${p.detail}`).join(' ') || '-').join(' | ')}`] : []),
      ...(showMath ? [`Hit breakdown:\n${[...sharedMath, ...cols.map((c, i) => [items[i].name, ...mathLines(c)].join('\n'))].join('\n')}`] : []),
      ...(hasStatuses ? [`Status effects: ${cols.map((c) => c.statuses.map((st) => `${statusTitle(st)}${st.value !== null ? ` ${fmt(st.value)}` : ''}: ${st.detail}`).join(' ') || '-').join(' | ')}`] : []),
    ]);
  });
  return (
    <>
      {rows.length === 0 && !hasProcs && (
        <p className="small muted" style={{ margin: 0 }} data-testid="relic-damage-none">
          None of these pieces changes {ch.name}'s damage, shield or heal by a number the app can read, so there is nothing to estimate.
        </p>
      )}
      <div className="relic-tray-grid" style={grid} data-testid="relic-damage-table">
        {/* 5.0.128 (the owner's design): whether each piece's own effects count for this character and card, so no column sits silent. */}
        <div style={{ display: 'contents' }} data-testid="relic-damage-applies">
          <span className="small muted relic-tray-label" title="Whether the piece's own effects count for this character and card (its 5-star stat always counts)">
            Applies
          </span>
          {cols.map((c, i) => (
            <span
              key={items[i].id}
              data-col={i}
              className={`relic-tray-cell small relic-applies ${c.applies.status} ${over === i ? 'col-over' : ''}`}
              title={c.applies.detail || c.applies.text}
              data-testid={`relic-applies-${c.applies.status}`}
            >
              <span className="relic-applies-mark" aria-hidden>{APPLIES_MARK[c.applies.status]}</span> {c.applies.text}
            </span>
          ))}
        </div>
        {stackers.length > 0 && (
          <div style={{ display: 'contents' }} data-testid="relic-damage-stacks">
            <span className="small muted relic-tray-label" title="Stacking pieces count their effect once per stack. The same counter is in the Optimizer's Combat-only bonuses.">
              Stacks
            </span>
            {items.map((it, i) => (
              <span key={it.id} data-col={i} className={`relic-tray-cell small ${over === i ? 'col-over' : ''}`}>
                {stackers.filter((s) => s.col === i).map((s) => {
                  const st = relicLineState(characterId, it, s.idx, relicCfg);
                  if (!st || !st.maxStacks) return null;
                  const word = `${stackWord(it) ? `${stackWord(it)} ` : ''}stacks`;
                  // Fully buffed (the Optimizer's switch for this character) counts every stack: the counter is locked at the maximum.
                  const locked = !!relicCfg?.fullyBuffed;
                  return (
                    <span key={s.idx} className="row" style={{ gap: 4, flexWrap: 'wrap' }} data-testid="relic-stack-counter" title={locked ? 'Fully buffed is on for this character: every stack counts.' : st.stackNote}>
                      <button type="button" className="btn ghost sm" aria-label={`Fewer ${word}`} disabled={locked || st.stacks <= 0} onClick={() => setStacks(it, s.idx, st.stacks - 1)}>-</button>
                      <span className="num" aria-live="polite" data-testid="relic-stack-count">{st.stacks} of {st.maxStacks} {word}</span>
                      <button type="button" className="btn ghost sm" aria-label={`More ${word}`} disabled={locked || st.stacks >= st.maxStacks} onClick={() => setStacks(it, s.idx, st.stacks + 1)}>+</button>
                      {locked && <span className="tiny muted" data-testid="relic-stack-fully-buffed">Fully buffed</span>}
                    </span>
                  );
                })}
              </span>
            ))}
          </div>
        )}
        {showX && (
          <div style={{ display: 'contents' }} data-testid="relic-damage-x">
            <span className="small muted relic-tray-label" title="X-cost card: X is the AP spent, plus a piece's 'X is applied as X+N'">
              X
            </span>
            {cols.map((c, i) => (
              <span key={items[i].id} data-col={i} className={`relic-tray-cell ${over === i ? 'col-over' : ''}`}>
                X = {c.x}
              </span>
            ))}
          </div>
        )}
        {rows.map((key) => {
          const vals = cols.map((c) => c.rows[key] ?? 0);
          const best = Math.max(...vals);
          return (
            <div key={key} style={{ display: 'contents' }} data-testid={`relic-damage-${key}`}>
              <span className="small muted relic-tray-label" title="The +N / % next to each number compares with the same build without a relic in this slot">
                {rowLabel(key, kit)}
              </span>
              {cols.map((c, i) => {
                const diff = diffText(vals[i], none.rows[key] ?? 0);
                return (
                  <span key={items[i].id} data-col={i} className={`relic-tray-cell ${vals[i] === best && vals.some((v) => v !== best) ? 'ok-text' : ''} ${over === i ? 'col-over' : ''}`}>
                    {fmt(vals[i])}
                    {c.marks[key] && <span className="tiny faint" title="This piece's own effect changes this row"> *</span>}
                    {c.marks[key] && c.approx && <span className="tiny faint" title="The game's effect data and the piece's text give different numbers; the game data is used"> ~</span>}
                    {diff ? (
                      <span className={`tiny relic-diff ${diff.startsWith('+') ? 'up' : 'down'}`} data-testid="relic-diff"> {diff}</span>
                    ) : (
                      // 5.0.128: an unchanged number says so; the Applies row above says why.
                      <span className="tiny relic-diff faint" title={c.applies.status === 'never' || c.applies.status === 'none' ? c.applies.text : "This piece's effects do not change this row"} data-testid="relic-diff-zero"> +0</span>
                    )}
                  </span>
                );
              })}
            </div>
          );
        })}
        {hasProcs && (
          <div style={{ display: 'contents' }} data-testid="relic-damage-procs">
            <span className="small muted relic-tray-label" title="Effects a piece adds when something happens (Fixed Damage, Shield, Heal)">
              Triggered effects
            </span>
            {cols.map((c, i) => (
              <span key={items[i].id} data-col={i} className={`relic-tray-cell small ${over === i ? 'col-over' : ''}`}>
                {c.procs.length === 0 ? (
                  <span className="faint">-</span>
                ) : (
                  c.procs.map((p, j) => (
                    <span key={j} className={`relic-proc ${p.status === 'no' ? 'bad-text' : ''}`} style={{ display: 'block' }} title={p.detail} data-testid={`relic-proc-${p.status}`}>
                      {p.label}
                      {p.value !== null ? ` ${fmt(p.value)}` : ''}: {p.detail}
                    </span>
                  ))
                )}
              </span>
            ))}
          </div>
        )}
        {hasStatuses && (
          <div style={{ display: 'contents' }} data-testid="relic-damage-statuses">
            <span className="small muted relic-tray-label" title="Statuses a piece applies (Punishment, Vulnerable, Mark...), with their own numbers; hover one for the game's description">
              Status effects
            </span>
            {cols.map((c, i) => (
              <span key={items[i].id} data-col={i} className={`relic-tray-cell small ${over === i ? 'col-over' : ''}`}>
                {c.statuses.length === 0 ? (
                  <span className="faint">-</span>
                ) : (
                  c.statuses.map((st, j) => (
                    <span key={j} className={`relic-proc ${st.status === 'no' ? 'bad-text' : ''}`} style={{ display: 'block' }} title={`${st.name}: ${shownText(st)}`} data-testid={`relic-status-${st.status}`}>
                      {statusTitle(st)}
                      {st.value !== null ? ` ${fmt(st.value)}` : ''}: {st.detail}
                    </span>
                  ))
                )}
              </span>
            ))}
          </div>
        )}
        {showMath && (
          <div style={{ display: 'contents' }} data-testid="relic-damage-math">
            <span className="relic-math-rows tiny muted" style={{ gridColumn: '1 / -1' }} data-testid="relic-damage-inputs">
              {(() => {
                // Only the inputs the compared pieces use (2026-12-12): crit for crit effects, AP for X-cost cards or AP effects, stacks for stacking effects.
                const used = usedInputs(cols.flatMap((c) => c.applied), kit.card);
                // Stack rows come from the same applied effects (a stacking effect the card rejects is not listed).
                const appliedStackers = stackers.filter((st) => cols[st.col].applied.includes(items[st.col].effects![st.idx]));
                const rows: { label: string; value: string }[] = [{ label: 'Card', value: kit.card?.name ?? 'none' }];
                if (used.crit) rows.push({ label: 'Crit Chance', value: `${f.critRate.toFixed(1)}%` }, { label: 'Crit DMG', value: `${f.critDmg.toFixed(0)}%` });
                if (used.ap) rows.push({ label: 'Action Points spent', value: `${kit.ap} for X-cost cards` });
                if (used.stacks && appliedStackers.length) rows.push({ label: 'Stacks', value: appliedStackers.map((st) => `${items[st.col].name} ${relicLineState(characterId, items[st.col], st.idx, relicCfg)?.stacks ?? 0} of ${relicLineState(characterId, items[st.col], st.idx, relicCfg)?.maxStacks ?? 0}`).join(', ') });
                rows.push({ label: 'Measured on', value: `${ch.name}'s current build` });
                return [
                  ...rows.map((r) => <span key={r.label} className="relic-math-row"><span className="relic-math-label">{r.label}:</span> {r.value}</span>),
                  ...sharedMath.map((line) => <span key={line} className="relic-math-row">{line}</span>),
                ];
              })()}
            </span>
            <span className="small muted relic-tray-label" title="Inputs and result for each piece">
              Hit breakdown
            </span>
            {cols.map((c, i) => (
              <span key={items[i].id} data-col={i} className={`relic-tray-cell tiny mono relic-math ${over === i ? 'col-over' : ''}`}>
                {c.math.length ? mathLines(c).map((m, j) => <span key={j} style={{ display: 'block' }}>{m}</span>) : <span className="faint">-</span>}
              </span>
            ))}
          </div>
        )}
        {hasNotCounted && (
          <div style={{ display: 'contents' }} data-testid="relic-damage-not-counted">
            <span className="small muted relic-tray-label">Not counted</span>
            {cols.map((c, i) => (
              <span key={items[i].id} data-col={i} className={`relic-tray-cell tiny muted ${over === i ? 'col-over' : ''}`} title={c.notCounted.join('\n')}>
                {c.notCounted.length ? c.notCounted.join('; ') : '-'}
              </span>
            ))}
          </div>
        )}
      </div>
      {breakEven.length > 0 && (
        <p className="small" style={{ margin: 0 }} data-testid="relic-break-even" title="Average hit of the compared card (Hit and Critical hit mixed by Crit Chance), rounded as shown, at each stack count.">
          {breakEven.map((b) => b.text).join('. ')}.
        </p>
      )}
      <p className="tiny faint" style={{ margin: 0 }} data-testid="relic-damage-note">
        <button type="button" className="btn ghost sm relic-math-toggle" onClick={() => setShowMath(!showMath)} aria-pressed={showMath} data-testid="relic-damage-math-toggle">
          {showMath ? 'Hide the math' : 'Show the math'}
        </button>{' '}
        Uses {showMath ? '' : `${ch.name}'s current build and `}the game's card values ({enemyText(enemy)}). The estimate counts effects the character can trigger and card bonuses that apply to the selected card. Differences compare the same build with the slot empty. An asterisk marks a row changed by the piece.
        {hasStatuses ? ' Status effects are listed separately. Damage Amount does not change Fixed Damage.' : ''}
        {rows.some((r) => r === 'shield' || r === 'heal') ? ' Shield and Heal use base Defense plus half of bonus Defense, multiplied by 0.3 and the card percentage.' : ''}
        {anyApprox ? ' A tilde marks an estimate where the game data and effect text differ.' : ''}
      </p>
    </>
  );
}
