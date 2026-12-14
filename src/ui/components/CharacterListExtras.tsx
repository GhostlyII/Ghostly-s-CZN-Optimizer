import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { characterSetup } from '../../domain/calc/accountRanks';
import type { BuildRank } from '../../domain/calc/buildRank';
import { conditionalFromSets } from '../../domain/calc/objectives';
import { rollWorth } from '../../domain/calc/scoreExplain';
import { computeBuildStats } from '../../domain/calc/stats';
import { CHARACTER_MAX_LEVEL, goalBars, levelWarning } from '../../domain/calc/pageViews';
import { partnerPassiveText } from '../../domain/calc/partners';
import { enabledConstraints } from '../../domain/optimizer/prepare';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { useStatView } from '../statView';
import { useOptimizerConfig } from '../hooks';
import { ScoreHelp } from './ScoreHelp';
import '../styles/phase1.css';

export function CharacterRankHelp({ characterId, rank, children }: { characterId: string; rank: BuildRank; children: ReactNode }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const [requested, setRequested] = useState(false);
  const rolls = useMemo(() => {
    if (!requested) return undefined;
    const worn = account.inventory.filter((f) => f.equippedBy === characterId);
    const { cfg, p } = characterSetup(gd, account, characterId);
    const stats = computeBuildStats(gd, p, worn);
    const objective = cfg.objective;
    const conditions = conditionalFromSets(stats.sets.active, objective);
    return rollWorth(gd, p, objective, stats.gearVec, conditions)
      .filter((r) => r.delta > 0 && r.deltaPct > 0)
      .slice(0, 3)
      .map((r) => ({ label: gd.statById[r.stat]?.label ?? r.stat, gain: `+${r.deltaPct.toFixed(2)}%` }));
  }, [requested, gd, account, characterId]);

  return (
    <span
      onFocus={() => setRequested(true)}
      onMouseEnter={() => setRequested(true)}
      onClick={(e) => { e.stopPropagation(); setRequested(true); }}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
    >
      <ScoreHelp rank={rank} rolls={rolls}>{children}</ScoreHelp>
    </span>
  );
}

/**
 * CH8: the selected character's stat goals as bars, current against the goal, with the shortfall coloured (the same numbers the build rank checks),
 * and the Growth Guide's sub-stat goal bar when the game data has one. Display only.
 */
export function GoalBars({ characterId, rank }: { characterId: string; rank: BuildRank | undefined }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const statView = useStatView();
  const config = useOptimizerConfig(characterId);
  const bars = useMemo(() => {
    // goalBars returns rows in enabled constraint order, but omits the basis and a range's upper bound.
    const constraints = enabledConstraints(config, statView);
    const seen = new Set<string>();
    return goalBars(gd, account, characterId, statView).flatMap((bar, index) => {
      const { basis, min, max } = constraints[index];
      const key = JSON.stringify([bar.stat, basis, min, max, bar.optional]);
      if (seen.has(key)) return [];
      seen.add(key);
      const layer = basis === 'screen' ? 'Before combat' : 'In combat';
      const bound = min !== undefined && max !== undefined
        ? `${min}–${max}`
        : bar.kind === 'min' ? `≥ ${bar.goal}` : `≤ ${bar.goal}`;
      return [{ ...bar, key, layer, bound }];
    });
  }, [gd, account, characterId, statView, config]);
  const game = rank?.gameBar ?? null;
  if (!bars.length && !game) return null;
  return (
    <div className="goal-bars" data-testid="list-goal-bars">
      <span className="toolbar-label">Goals</span>
      {game && (
        <div className={`goal-bar ${game.met ? 'ok' : 'short'}`} data-testid="goal-bar-game" title="The game's own sub-stat goal for this character (Growth Guide): rolls in its valid sub-stats across the worn pieces">
          <span className="goal-bar-label">Valid sub-stat rolls</span>
          <span className="goal-bar-track">
            <span className="goal-bar-fill" style={{ width: `${Math.min(100, (game.valid / Math.max(1, game.bar)) * 100)}%` }} />
          </span>
          <span className="goal-bar-num num">
            {game.valid} / {game.bar}
          </span>
        </div>
      )}
      {bars.map((b) => (
        <div key={b.key} className={`goal-bar ${b.ok ? 'ok' : b.optional ? 'short-optional' : 'short'}`} data-testid={`goal-bar-${b.stat}`}>
          <span className="goal-bar-label">{b.label} <span className="faint">({b.layer}{b.optional ? ', for S' : ''})</span></span>
          <span className="goal-bar-track">
            <span className="goal-bar-fill" style={{ width: `${Math.round(b.fill * 100)}%` }} />
          </span>
          <span className="goal-bar-num num">
            {b.value} / {b.bound}
          </span>
        </div>
      ))}
    </div>
  );
}

/** CH10: a warning when the saved level or promotion is below the maximum, with a field and one button to correct the level. */
export function LevelWarning({ characterId }: { characterId: string }) {
  const st = useApp((s) => s.account.characters[characterId]);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const toast = useUi((s) => s.toast);
  const [draft, setDraft] = useState(String(CHARACTER_MAX_LEVEL));
  if (!st?.owned) return null;
  const warn = levelWarning(st.level, st.promotion);
  if (!warn) return null;
  const n = Math.round(Number(draft));
  const valid = Number.isFinite(n) && n >= 1 && n <= CHARACTER_MAX_LEVEL;
  return (
    <div className="toolbar-row level-warn" data-testid="list-level-warning">
      <span className="small warn-text">Saved {warn}. If the game shows more, update it:</span>
      <input className="input sm order-num num" inputMode="numeric" value={draft} onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Level" data-testid="list-level-input" />
      <button
        className="btn sm"
        disabled={!valid}
        onClick={() => {
          updateCharacter(characterId, { level: n });
          toast(`Level set to ${n}.`, 'success');
        }}
        data-testid="list-level-update"
      >
        Update level
      </button>
    </div>
  );
}

/** Where the partner popover sits: left 0 when it fits, else shifted left so its right edge stays 8 px inside the area. */
export function partnerPopoverPlacement(areaLeft: number, areaRight: number, wrapLeft: number, panelWidth: number): { left: number; maxWidth: number } {
  const maxWidth = Math.max(0, Math.min(420, areaRight - areaLeft - 16));
  const width = Math.min(panelWidth, maxWidth);
  let left = 0;
  if (wrapLeft + width > areaRight - 8) left = areaRight - 8 - width - wrapLeft;
  left = Math.max(left, areaLeft + 8 - wrapLeft);
  return { left: Math.min(left, 0), maxWidth };
}

/**
 * The collection partner's full passive: a button in the List toolbar (next to Picture) that opens a left-aligned popover under it.
 * Enter or a click toggles it; Escape, a click outside and a change of character close it. Nothing without a collection partner.
 */
export function PartnerPassive({ characterId }: { characterId: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const gd = useApp((s) => s.gd);
  const inst = useApp((s) => {
    const id = s.account.characters[characterId]?.partnerInstanceId;
    return id ? s.account.partners.find((p) => p.id === id) ?? null : null;
  });
  const def = inst ? gd.partnerById[inst.partnerId] : null;
  useEffect(() => setOpen(false), [characterId]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: PointerEvent | MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node) && !(e.target as Element | null)?.closest?.('.ss-list')) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const el = panel.current;
      const w = wrap.current;
      if (!el || !w) return;
      // The List scrolls inside the main content area (next to the sidebar, with its own scrollbar): measure that area, not the window.
      const main = w.closest('#main, .main') as HTMLElement | null;
      let areaLeft = 0;
      let areaRight = document.documentElement.clientWidth || window.innerWidth;
      if (main && main.clientWidth > 0) {
        areaLeft = main.getBoundingClientRect().left;
        areaRight = areaLeft + main.clientWidth; // clientWidth leaves out the container's scrollbar
      }
      el.style.left = '0px';
      el.style.maxWidth = `${Math.max(0, Math.min(420, areaRight - areaLeft - 16))}px`;
      const { left, maxWidth } = partnerPopoverPlacement(areaLeft, areaRight, w.getBoundingClientRect().left, el.getBoundingClientRect().width);
      el.style.maxWidth = `${maxWidth}px`;
      el.style.left = `${left}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
  if (!inst || !def) return null;
  const text = partnerPassiveText(def, inst.limitBreak);
  return (
    <span className="list-partner-passive" ref={wrap} data-testid="list-partner-passive">
      <button type="button" className={`btn sm ${open ? 'primary' : ''}`} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        Partner passive
      </button>
      {open && (
        <div id={panelId} ref={panel} className="char-popover list-partner-popover small" role="region" aria-label="Partner passive">
          <p>
            <b>{def.passive.name}</b> · {text}
          </p>
        </div>
      )}
    </span>
  );
}
