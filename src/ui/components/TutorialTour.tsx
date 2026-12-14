import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { isEscSkip, TOUR_STEPS, useTour } from '../tour';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 6;
const BUBBLE_W = 360;

/** The first element matching one of the selectors that is on screen, as a box, and which selector matched (or null). */
function findTarget(selectors: string[] | undefined): { box: Box; index: number } | null {
  const list = selectors ?? [];
  for (let i = 0; i < list.length; i++) {
    const el = document.querySelector(list[i]);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return { box: { top: r.top, left: r.left, width: r.width, height: r.height }, index: i };
  }
  return null;
}

/** How long a step waits for its own spot before it settles for a fallback (the sidebar link) while its page renders. */
const SETTLE_MS = 350;

/** Where the bubble goes: right of the target when it fits, else below, else above; always inside the window. */
function bubblePosition(target: Box | null, bubbleH: number): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampLeft = (x: number) => Math.max(12, Math.min(x, vw - BUBBLE_W - 12));
  const clampTop = (y: number) => Math.max(12, Math.min(y, vh - bubbleH - 12));
  if (!target) return { top: clampTop((vh - bubbleH) / 2), left: clampLeft((vw - BUBBLE_W) / 2) };
  const right = target.left + target.width + PAD + 14;
  if (right + BUBBLE_W + 12 <= vw) return { top: clampTop(target.top), left: right };
  const below = target.top + target.height + PAD + 14;
  if (below + bubbleH + 12 <= vh) return { top: below, left: clampLeft(target.left) };
  return { top: clampTop(target.top - bubbleH - PAD - 14), left: clampLeft(target.left) };
}

/**
 * The first-run tutorial (5.0.134): a highlighted spot on the page and a bubble with Back / Next / Skip tutorial. Esc pressed
 * three times within 1.5 s skips it; one Esc does nothing (and is kept from closing anything underneath while the tour runs).
 */
export function TutorialTour() {
  const { open, step, next, back, end, mandatory } = useTour();
  const go = useUi((s) => s.go);
  const empty = useApp((s) => s.account.inventory.length === 0);
  const [target, setTarget] = useState<Box | null>(null);
  const [bubbleH, setBubbleH] = useState(180);
  // Hidden until the step's own spot is on screen (or SETTLE_MS passed), so the bubble never flashes at the sidebar
  // fallback and then jumps to the real spot (the owner 2026-12-13).
  const [settled, setSettled] = useState(false);
  const bubble = useRef<HTMLDivElement>(null);
  const escs = useRef<number[]>([]);
  const current = TOUR_STEPS[step];

  // Open the step's page.
  useEffect(() => {
    if (open && current?.page) go(current.page);
  }, [open, step, current, go]);

  // Follow the highlighted element (pages render, scroll and resize after the step opens).
  useEffect(() => {
    if (!open) return;
    const same = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);
    const started = Date.now();
    let done = false;
    setSettled(false);
    const selectors = empty && current?.targetsEmpty ? current.targetsEmpty : current?.targets;
    const measure = () => {
      const found = findTarget(selectors);
      // Only a sidebar-link fallback waits (the page's own spot may still be rendering); any on-page spot shows at once.
      const sidebarFallback = !!found && found.index > 0 && (selectors?.[found.index] ?? '').includes('"nav-');
      if (!done && sidebarFallback && Date.now() - started < SETTLE_MS) return;
      done = true;
      setSettled(true);
      const next = found?.box ?? null;
      setTarget((prev) => (same(prev, next) ? prev : next));
    };
    measure();
    const fast = window.setInterval(() => { if (!done) measure(); }, 50);
    const id = window.setInterval(measure, 250);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(id);
      window.clearInterval(fast);
      window.removeEventListener('resize', measure);
    };
  }, [open, current, empty]);

  useLayoutEffect(() => {
    if (bubble.current) setBubbleH(bubble.current.offsetHeight);
  });

  // Focus goes back where it was when the tour ends (Settings button, Quick Search ...).
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    return () => {
      if (before && document.contains(before)) before.focus();
    };
  }, [open]);

  // Keys: Esc x3 skips; arrows and Enter move. Captured first so nothing underneath reacts while the tour runs.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA|SUMMARY|A|BUTTON)$/.test(el.tagName)) && !el.closest('.tour-bubble');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        // Quick Search would open under the tour.
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Pre-1.0 (the desktop shell tutorial review): the keyboard stays in the bubble. Tab cycles its buttons; Space / Enter outside it do nothing.
      const isEl = el instanceof Element;
      const inBubble = isEl && !!el.closest('.tour-bubble');
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const btns = Array.from(bubble.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? []);
        if (!btns.length) return;
        const i = btns.indexOf(el as HTMLButtonElement);
        const n = i < 0 ? (e.shiftKey ? btns.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length;
        btns[n].focus();
        return;
      }
      if ((e.key === ' ' || e.key === 'Enter') && !inBubble && isEl && el !== document.body) {
        e.preventDefault();
        e.stopPropagation();
        bubble.current?.querySelector<HTMLButtonElement>('[data-testid="tour-next"]')?.focus();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const now = Date.now();
        escs.current = [...escs.current.filter((t) => now - t <= 3000), now];
        // Release 1.0 (the owner): the first-run tour cannot be skipped, also not with Esc.
        if (!mandatory && isEscSkip(escs.current)) {
          escs.current = [];
          end();
        }
      } else if (!typing && (e.key === 'ArrowRight' || (e.key === 'Enter' && el?.tagName !== 'BUTTON'))) {
        e.preventDefault();
        e.stopPropagation();
        next();
      } else if (!typing && e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        back();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, next, back, end, mandatory]);

  if (!open || !current) return null;
  const pos = bubblePosition(target, bubbleH);
  const last = step === TOUR_STEPS.length - 1;
  return (
    <div className="tour-layer" data-testid="tour">
      {target && settled ? (
        (() => {
          // Four dim panels around the spot (works the same in both themes; a spread shadow did not show in Light).
          const t = Math.max(0, target.top - PAD);
          const l = Math.max(0, target.left - PAD);
          const b = target.top + target.height + PAD;
          const r = target.left + target.width + PAD;
          return (
            <>
              <div className="tour-dim" style={{ top: 0, left: 0, right: 0, height: t }} />
              <div className="tour-dim" style={{ top: b, left: 0, right: 0, bottom: 0 }} />
              <div className="tour-dim" style={{ top: t, left: 0, width: l, height: b - t }} />
              <div className="tour-dim" style={{ top: t, left: r, right: 0, height: b - t }} />
              <div className="tour-spot" style={{ top: t, left: l, width: r - l, height: b - t }} data-testid="tour-spot" />
            </>
          );
        })()
      ) : (
        <div className="tour-dim" style={{ inset: 0 }} />
      )}
      <div ref={bubble} className="tour-bubble" role="dialog" aria-modal="true" aria-labelledby="tour-title" style={{ top: pos.top, left: pos.left, width: BUBBLE_W, visibility: settled ? undefined : 'hidden' }} data-testid={`tour-step-${current.id}`}>
        <div className="tiny muted" data-testid="tour-count">
          Step {step + 1} of {TOUR_STEPS.length}
        </div>
        <h3 id="tour-title" style={{ margin: '4px 0 6px' }}>
          {current.title}
        </h3>
        <p className="small" style={{ margin: 0 }}>
          {empty && current.bodyEmpty ? current.bodyEmpty : current.body}
        </p>
        {last && empty && (
          <div className="row" style={{ marginTop: 10, gap: 6 }}>
            <button className="btn primary sm" onClick={(e) => { if (e.detail > 1) return; end(); go('import'); }} data-testid="tour-go-import">
              Go to Import / Export
            </button>
          </div>
        )}
        <div className="row" style={{ marginTop: 12, gap: 6 }}>
          {!mandatory && (
            <button className="btn ghost sm" onClick={end} data-testid="tour-skip">
              Skip tutorial
            </button>
          )}
          <span style={{ marginLeft: 'auto' }} />
          {step > 0 && (
            <button className="btn sm" onClick={(e) => { if (e.detail > 1) return; back(); }} data-testid="tour-back">
              Back
            </button>
          )}
          <button className="btn primary sm" onClick={(e) => { if (e.detail > 1) return; next(); }} autoFocus data-testid="tour-next">
            {last ? 'Finish' : step === 0 ? 'Start the tour' : 'Next'}
          </button>
        </div>
        {step === 0 && !mandatory && (
          <div className="tiny faint" style={{ marginTop: 8 }}>
            Esc three times skips the tour.
          </div>
        )}
      </div>
    </div>
  );
}
