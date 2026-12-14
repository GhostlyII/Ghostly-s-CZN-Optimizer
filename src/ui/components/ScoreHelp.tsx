import { fmtGradePct } from '../format';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BuildRank } from '../../domain/calc/buildRank';
import { RankHasScoreHelp, useFloating } from './common';
import '../styles/round1p0C.css';

/**
 * Round 1.0 C1: wraps a score (or rank badge) in a small help button. It opens a card "How to raise this" that only explains the
 * grade (what holds it back, the next grade, the best next rolls). It never changes the search.
 * Opens on click, or on hover after a short delay; Escape and a click outside close it.
 */
/** Only one help card is open at a time: opening one tells the others to close. */
const OPEN_EVENT = 'score-help-open';
let nextHelpId = 0;

export function ScoreHelp(props: { rank: BuildRank; children: ReactNode; rolls?: { label: string; gain: string }[]; testId?: string }) {
  const { rank } = props;
  const [open, setOpen] = useState(false);
  const id = useRef(++nextHelpId);
  const byHover = useRef(false);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const style = useFloating(anchor, panel, open, 'below', 'start');
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const clearLeave = () => {
    if (leave.current) clearTimeout(leave.current);
    leave.current = null;
  };
  const openCard = (hover: boolean) => {
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id.current }));
    byHover.current = hover;
    setOpen(true);
  };
  useEffect(() => () => { clear(); clearLeave(); }, []);
  useEffect(() => {
    const onOther = (e: Event) => {
      if ((e as CustomEvent<number>).detail !== id.current) setOpen(false);
    };
    window.addEventListener(OPEN_EVENT, onOther);
    return () => window.removeEventListener(OPEN_EVENT, onOther);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !panel.current?.contains(t) && !(t as Element | null)?.closest?.('.ss-list')) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        anchor.current?.focus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);
  const hoverIn = () => {
    clear();
    clearLeave();
    if (!open) timer.current = setTimeout(() => openCard(true), 450);
  };
  // Leaving cancels a pending hover-open and closes a card that hover opened (after a short delay, so the pointer can move onto the card).
  // A click-opened card stays until Escape, a click outside or another card opening.
  const hoverOut = () => {
    clear();
    clearLeave();
    if (open && byHover.current) leave.current = setTimeout(() => setOpen(false), 200);
  };

  const unmet = rank.unmetRequired.length + rank.unmetOptional.length;
  const rolls = (props.rolls ?? []).slice(0, 3);
  const zeroMissing = rank.percent >= 150 || rank.nextAt === 150 ? rank.zero.missing : [];
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="score-help-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={props.testId ?? 'score-help'}
        onClick={() => {
          clear();
          clearLeave();
          if (open && !byHover.current) setOpen(false);
          else openCard(false);
        }}
        onMouseEnter={hoverIn}
        onMouseLeave={hoverOut}
      >
        <RankHasScoreHelp.Provider value>{props.children}</RankHasScoreHelp.Provider>
      </button>
      {open &&
        createPortal(
          <div ref={panel} className="card tight popover-panel score-help-panel" role="dialog" aria-label="How to raise this" data-testid="score-help-panel" onMouseEnter={clearLeave} onMouseLeave={hoverOut} style={{ ...style, zIndex: 60, boxShadow: 'var(--shadow)' }}>
            <div className="stack tight">
              <b>How to raise this <span className="muted">· {rank.label}</span></b>
              <div className="small" data-testid="score-help-grade">
                Build grade {fmtGradePct(rank.percent)}{rank.usefulRolls != null && ` · ${rank.usefulRolls} useful rolls`}
              </div>
              <div className="small" data-testid="score-help-holding">
                <span className="muted">Holding it back</span>
                {unmet === 0 ? (
                  <div>All goals met.</div>
                ) : (
                  <ul className="score-help-list">
                    {[...new Set(rank.unmetRequired)].map((u) => (
                      <li key={`r-${u}`}>{u} (needed for A)</li>
                    ))}
                    {[...new Set(rank.unmetOptional)].map((u) => (
                      <li key={`o-${u}`}>{u} (needed for S)</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="small" data-testid="score-help-next">
                {rank.nextAt === 150 && rank.percent >= 150 && zeroMissing.length
                  ? 'Meet the ZERO requirements below.'
                  : rank.nextAt != null ? `Next grade at ${rank.nextAt}%` : unmet === 0 ? 'Top grade reached.' : 'Meet the goals above to go higher.'}
              </div>
              {zeroMissing.length > 0 && (
                <div className="small" data-testid="score-help-zero">
                  <span className="muted">Still needed for ZERO</span>
                  <ul className="score-help-list">
                    {zeroMissing.map((requirement) => <li key={requirement}>{requirement}</li>)}
                  </ul>
                </div>
              )}
              {rolls.length > 0 && (
                <div className="small" data-testid="score-help-rolls">
                  Best next rolls: {rolls.map((r) => `${r.label} ${r.gain}`).join(', ')}
                </div>
              )}
              <div className="tiny faint">This only explains the grade; it does not change the search.</div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
