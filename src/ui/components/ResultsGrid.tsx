import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Info } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { columnHeat, keyStatsOf, type ResultRow } from '../../domain/optimizer/resultRows';
import type { FinalStatId } from '../../domain/types';
import { useApp } from '../../state/store';
import { FINAL_LABEL, fmtFinal, fmtScore } from '../format';
import { SetBadge } from './common';

/** 5.0.137: the optimizer's results as one sortable, heat-coloured grid (replaces the list of result cards). */
export const ROW_H = 30;
/** Height of the sticky heading row; the rows start below it. */
export const HEAD_H = 32;

export interface GridColumn {
  key: string;
  label: string;
  tooltip: string;
  /** The number the column sorts by (null = not sortable / no value). */
  value?: (r: ResultRow) => number | null;
  /** The number the heat colour ranks: the value as shown (rounded to its display precision), so equal-looking cells share a strength. */
  heatValue?: (r: ResultRow) => number | null;
  /** Heat colour: the better a value, the stronger the one heat colour. */
  heat: boolean;
  better: 'high' | 'low' | null;
  width: string;
  align?: 'left' | 'right' | 'center';
  /** Stays in view on the left while the grid scrolls sideways. */
  sticky?: boolean;
  /** Where a sticky column stops, from the left edge (default 0): the column before it is as wide as this. */
  stickyLeft?: string;
}

export interface GridSort {
  /** 'rank' = the search order. */
  key: string;
  /** Better values first, or worse values first. */
  dir: 'best' | 'worst';
}

export const DEFAULT_SORT: GridSort = { key: 'rank', dir: 'best' };

/** The number inside a formatted cell text ("1,234", "52.9%", "12.50x"). */
function shown(text: string): number {
  return Number(text.replace(/[^\d.\-]/g, ''));
}

export function resultColumns(attribute: string, showHits: boolean, unit = '', showCv = false, layer: 'screen' | 'combat' = 'combat'): GridColumn[] {
  const hitTip = 'Estimated damage for one hit with a 100% damage multiplier and combat bonuses active, before enemy defense. Excludes Extra Attack and damage-over-time bonuses.';
  const cols: GridColumn[] = [
    { key: 'rank', label: '#', tooltip: "The search's rank by Score. Click to go back to this order.", value: (r) => r.rank, heat: false, better: null, width: '38px', align: 'center', sticky: true },
    // The tick sits right after #, so both stay in view on the left while the grid scrolls sideways (cells scroll under them).
    { key: 'tick', label: '', tooltip: 'Tick one result to compare it with your current build, or two to compare them with each other.', heat: false, better: null, width: '28px', align: 'center', sticky: true, stickyLeft: '38px' },
    { key: 'sets', label: 'Sets', tooltip: 'Set effects this build has, with how many pieces of each.', heat: false, better: null, width: 'minmax(250px, 1.6fr)' },
    { key: 'score', label: 'Score', tooltip: 'What the search maximizes, for the goal you chose. Higher is better.', value: (r) => r.score, heatValue: (r) => shown(fmtScore(r.score, unit)), heat: true, better: 'high', width: '68px', align: 'right' },
    {
      key: 'vs', label: 'vs now', tooltip: 'Score against the build worn now.', value: (r) => r.delta,
      heatValue: (r) => (r.deltaPct !== null ? Number(r.deltaPct.toFixed(1)) : Math.sign(r.delta) * shown(fmtScore(Math.abs(r.delta), unit))),
      heat: true, better: 'high', width: '64px', align: 'right',
    },
  ];
  for (const k of keyStatsOf(attribute)) {
    cols.push({ key: `stat-${k}`, label: FINAL_LABEL[k], tooltip: `${FINAL_LABEL[k]} of this build, ${layer === 'screen' ? 'Before combat (the character screen)' : 'In combat'}. Change it with the Stats switch above the results.`, value: (r) => r.stats[k] ?? null, heatValue: (r) => (r.stats[k] === undefined ? null : shown(fmtFinal(k, r.stats[k]))), heat: true, better: 'high', width: '60px', align: 'right' });
  }
  if (showCv) {
    cols.push({
      key: 'cv',
      label: 'Crit value',
      tooltip: "Measures Crit Chance and Crit DMG from the six fragments' substats only (2 × Crit Chance + Crit DMG, so Crit Chance counts double). It ignores the character. The Optimizer ranks results by Score.",
      value: (r) => r.buildCv,
      heatValue: (r) => (r.buildCv === null ? null : shown(r.buildCv.toFixed(1))),
      heat: true,
      better: 'high',
      width: '62px',
      align: 'right',
    });
  }
  if (showHits) {
    cols.push({ key: 'avgHit', label: 'Avg hit', tooltip: `Average hit, crits averaged by your crit chance. ${hitTip}`, value: (r) => r.avgHit, heatValue: (r) => (r.avgHit === null ? null : shown(fmtScore(r.avgHit, ''))), heat: true, better: 'high', width: '70px', align: 'right' });
    cols.push({ key: 'critHit', label: 'Crit hit', tooltip: `Crit hit: one hit that crits. ${hitTip}`, value: (r) => r.critHit, heatValue: (r) => (r.critHit === null ? null : shown(fmtScore(r.critHit, ''))), heat: true, better: 'high', width: '70px', align: 'right' });
  }
  cols.push({ key: 'goals', label: 'Goals', tooltip: 'Stat goals this build meets.', value: (r) => (r.goalsTotal > 0 ? r.goalsMet / r.goalsTotal : null), heat: true, better: 'high', width: '50px', align: 'center' });
  cols.push({ key: 'takes', label: 'Takes', tooltip: 'Pieces this build takes from other characters (fewer is better).', value: (r) => r.takes, heat: false, better: 'low', width: '50px', align: 'center' });
  cols.push({ key: 'info', label: '', tooltip: 'Details of this build.', heat: false, better: null, width: '30px', align: 'center' });
  return cols;
}

export const SETS_MIN_PX = 180;
export const SETS_MAX_PX = 460;
/** Width of the longest sets text: 18 px icon + gaps per set, about 6.4 px per character of "Name ×N" at 11 px, 16 px per " · ", plus the cell padding. Clamped to 180-460 px. */
export function setsColumnWidth(rows: { name: string; count: number }[][]): number {
  let longest = 0;
  for (const sets of rows) {
    const w = sets.reduce((n, s) => n + 18 + 6 + (s.name.length + 3) * 6.4, 0) + Math.max(0, sets.length - 1) * 16 + 12;
    if (w > longest) longest = w;
  }
  return Math.min(SETS_MAX_PX, Math.max(SETS_MIN_PX, Math.ceil(longest)));
}

/** 5.0.138: icon, name and ×count for every set, separated by " · ", on one line (the full list is also in the cell's title). */
function SetsCell({ sets }: { sets: ResultRow['sets'] }) {
  const gd = useApp((s) => s.gd);
  const title = sets.map((s) => `${gd.setById[s.setId]?.name ?? s.setId} ×${s.count}`).join(' · ');
  return (
    <div role="gridcell" className="rg-sets" title={title || undefined}>
      {sets.map((s, i) => (
        <span key={s.setId}>
          {i > 0 && <span className="faint rg-sets-sep"> · </span>}
          <SetBadge setId={s.setId} count={s.count} />
        </span>
      ))}
      {sets.length === 0 && <span className="faint">-</span>}
    </div>
  );
}

/** True when this sort runs from small to large (the column's better direction decides: fewer Takes first, higher stats first). */
export function isAscending(col: GridColumn | undefined, sort: GridSort): boolean {
  if (sort.key === 'rank') return true;
  return (col?.better === 'low') === (sort.dir === 'best');
}

/** Rows in display order for a sort (the search order for '#'; ties and empty values keep the search order). */
export function sortedRows(rows: ResultRow[], cols: GridColumn[], sort: GridSort): ResultRow[] {
  const col = cols.find((c) => c.key === sort.key);
  if (!col || !col.value || sort.key === 'rank') return rows;
  const val = col.value;
  const sign = isAscending(col, sort) ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x === null && y === null) return a.index - b.index;
    if (x === null) return 1;
    if (y === null) return -1;
    return x === y ? a.index - b.index : sign * (x - y);
  });
}

export function nextSort(cur: GridSort, key: string): GridSort {
  if (key === 'rank') return DEFAULT_SORT;
  if (cur.key === key) return { key, dir: cur.dir === 'best' ? 'worst' : 'best' };
  return { key, dir: 'best' };
}

/** The "vs now" text of a result ("+3.2%", "−1.5%", or the score change when there is no percent); "now" for the worn build. One function for the grid and the Details tile. */
export function vsNowText(r: Pick<ResultRow, 'same' | 'delta' | 'deltaPct'>, unit: string): string {
  if (r.same) return 'now';
  const sign = r.delta >= 0 ? '+' : '−';
  return r.deltaPct !== null ? `${sign}${Math.abs(r.deltaPct).toFixed(1)}%` : `${sign}${fmtScore(Math.abs(r.delta), unit)}`;
}

function cellText(key: string, r: ResultRow, unit: string): ReactNode {
  if (key === 'rank') return r.rank;
  if (key === 'score') return fmtScore(r.score, unit);
  if (key === 'vs') return vsNowText(r, unit);
  if (key.startsWith('stat-')) return fmtFinal(key.slice(5) as FinalStatId, r.stats[key.slice(5) as FinalStatId]);
  if (key === 'cv') return r.buildCv === null ? '-' : r.buildCv.toFixed(1);
  if (key === 'avgHit') return r.avgHit === null ? '-' : fmtScore(r.avgHit, '');
  if (key === 'critHit') return r.critHit === null ? '-' : fmtScore(r.critHit, '');
  if (key === 'goals') return r.goalsTotal > 0 ? `${r.goalsMet}/${r.goalsTotal}` : '-';
  if (key === 'takes') return r.takes > 0 ? r.takes : '-';
  return null;
}

export function ResultsGrid(props: {
  /** Rows in display order. */
  rows: ResultRow[];
  /** All rows in search order (heat is measured over every row, whatever the sort). */
  allRows: ResultRow[];
  columns: GridColumn[];
  sort: GridSort;
  onSort(key: string): void;
  /** Selected row, by r.index. */
  selected: number | null;
  onSelect(index: number): void;
  ticked: number[];
  onTick(index: number): void;
  unit: string;
  /** Closest runs (no build met the goals): the # column ranks by distance to the goals. */
  closest?: boolean;
  /** Changes with every new run; the grid scrolls back to the top. */
  resetKey?: string;
  /** The "i" cell at the end of a row: select that row and open its Details. */
  onDetails?(index: number): void;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const gdSets = useApp((s) => s.gd.setById);
  // 5.0.138: the Sets column is as wide as the longest sets text of the rows (names are never cut inside the cap).
  const setsPx = useMemo(() => setsColumnWidth(props.allRows.map((r) => r.sets.map((s) => ({ name: gdSets[s.setId]?.name ?? s.setId, count: s.count })))), [props.allRows, gdSets]);
  const cols = useMemo(() => props.columns.map((c) => (c.key === 'sets' ? { ...c, width: `${setsPx}px` } : c)), [props.columns, setsPx]);
  const template = cols.map((c) => c.width).join(' ');
  // Smallest width that fits every column; narrower windows scroll inside the grid, never the page.
  const minWidth = cols.reduce((n, c) => n + (/^\d+px$/.test(c.width) ? parseInt(c.width, 10) : parseInt(/minmax\((\d+)px/.exec(c.width)?.[1] ?? '100', 10)), 0) + cols.length * 4 + 16;
  // The rows start below the sticky heading (scrollMargin), and a row scrolled to must not end up under it (scrollPaddingStart).
  const v = useVirtualizer({ count: props.rows.length, getScrollElement: () => parentRef.current, estimateSize: () => ROW_H, overscan: 10, scrollMargin: HEAD_H, scrollPaddingStart: HEAD_H, scrollPaddingEnd: 2 });
  // Heat per column, computed once per set of rows (not per render, not per cell).
  const heat = useMemo(() => {
    const out: Record<string, (number | null)[]> = {};
    for (const c of cols) {
      const f = c.heatValue ?? c.value;
      if (c.heat && f) out[c.key] = columnHeat(props.allRows.map(f), c.better ?? 'high');
    }
    return out;
  }, [cols, props.allRows]);
  const pos = props.selected === null ? -1 : props.rows.findIndex((r) => r.index === props.selected);
  useEffect(() => {
    if (pos < 0) return;
    try {
      v.scrollToIndex(pos, { align: 'auto' });
    } catch {
      /* no layout (tests) */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos]);
  useEffect(() => {
    if (parentRef.current) parentRef.current.scrollTop = 0;
  }, [props.resetKey]);
  // Before the grid has a measured height (first paint, or no layout at all) show the first rows instead of none.
  let items = v.getVirtualItems().map((i) => ({ index: i.index, start: i.start - HEAD_H }));
  if (items.length === 0) items = props.rows.slice(0, 30).map((_, index) => ({ index, start: index * ROW_H }));
  const rankTip = props.closest ? "# is the search's rank (it counts how far each build is from your stat goals). Click to go back to this order." : undefined;
  return (
    <div ref={parentRef} className="rg-scroll" data-testid="opt-results-grid" role="grid" aria-label="Optimizer results" aria-rowcount={props.rows.length + 1}>
      <div className="rg-inner" style={{ minWidth }}>
        <div className="rg-head" role="row" style={{ gridTemplateColumns: template, height: HEAD_H }}>
          {cols.map((c) => {
            const sortable = !!c.value && c.key !== 'tick';
            const on = props.sort.key === c.key;
            const asc = isAscending(c, props.sort);
            return (
              <div
                key={c.key}
                role="columnheader"
                aria-sort={on ? (asc ? 'ascending' : 'descending') : undefined}
                className={`rg-th ${sortable ? 'sortable' : ''} ${on ? 'on' : ''} ${c.sticky ? 'rg-sticky' : ''}`}
                style={{ textAlign: c.align ?? 'left', ...(c.stickyLeft ? { left: c.stickyLeft } : {}) }}
                title={c.key === 'rank' && rankTip ? rankTip : c.tooltip}
                data-testid={`result-col-${c.key}`}
                onClick={sortable ? () => props.onSort(c.key) : undefined}
              >
                {sortable ? (
                  <button type="button" className="rg-th-btn" aria-label={`Sort by ${c.label}`}>
                    {c.label}
                    {on && c.key !== 'rank' && (asc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </button>
                ) : (
                  c.label
                )}
              </div>
            );
          })}
        </div>
        <div style={{ height: v.getTotalSize() || props.rows.length * ROW_H, position: 'relative' }}>
          {items.map((vr) => {
            const r = props.rows[vr.index];
            if (!r) return null;
            const sel = props.selected === r.index;
            return (
              <div
                key={r.index}
                role="row"
                aria-selected={sel}
                aria-rowindex={vr.index + 2}
                data-testid="result-row"
                data-result-index={r.index}
                className={`rg-row ${sel ? 'kb-on' : ''} ${r.missing ? 'rg-missing' : ''}`}
                style={{ gridTemplateColumns: template, height: ROW_H, transform: `translateY(${vr.start}px)` }}
                onClick={() => props.onSelect(r.index)}
              >
                {cols.map((c) => {
                  const style: React.CSSProperties = { textAlign: c.align ?? 'left' };
                  let best = false;
                  const level = heat[c.key]?.[r.index] ?? null;
                  if (level !== null) {
                    style.background = `color-mix(in srgb, var(--heat) ${Math.round(level * 45)}%, transparent)`;
                    best = level === 1;
                  }
                  if (c.key === 'tick') {
                    return (
                      <div key={c.key} role="gridcell" className={c.sticky ? 'rg-sticky' : undefined} style={c.stickyLeft ? { ...style, left: c.stickyLeft } : style} onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={props.ticked.includes(r.index)} onChange={() => props.onTick(r.index)} aria-label={`Compare result ${r.rank}`} title={c.tooltip} data-testid={`opt-compare-tick-${r.index}`} />
                      </div>
                    );
                  }
                  if (c.key === 'sets') return <SetsCell key={c.key} sets={r.sets} />;
                  if (c.key === 'info') {
                    return (
                      <div key={c.key} role="gridcell" style={style} onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="rg-info" aria-label={`Details of result ${r.rank}`} title="Show the details of this build below the grid" data-testid="result-row-details" onClick={() => props.onDetails?.(r.index)}>
                          <Info size={14} />
                        </button>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={c.key}
                      role="gridcell"
                      className={`rg-td num ${best ? 'rg-best' : ''} ${c.sticky ? 'rg-sticky' : ''} ${c.key === 'takes' && r.takes > 0 ? 'warn-text' : ''}`}
                      style={style}
                      data-heat={level === null ? undefined : level.toFixed(2)}
                    >
                      {cellText(c.key, r, props.unit)}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
