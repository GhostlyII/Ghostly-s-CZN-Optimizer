import { Check, ShieldCheck, Wrench } from 'lucide-react';
import { useUi } from '../../state/ui';
import type { ScannedPiece } from '../../state/scan';
import { plural } from '../format';
import { fmtElapsed, scanAccuracy, windowAdvice } from './readerMeta';
import '../styles/phase4.css';

/** Settings opens on this tab once (set by the Helpers hub, GR12). */
export const SETTINGS_TAB_ONCE = 'czno.settingsTabOnce';

/** GR8: what the helpers do and do not do, from the page's own descriptions. */
export function ReaderSafety() {
  return (
    <div className="reader-safety" data-testid="reader-safety">
      <ShieldCheck size={16} />
      <span className="small">
        <b>Safe by design:</b> it reads the screen and never clicks Equip, Upgrade or anything that changes the game. <b>Read as I click</b>: no input is sent to the game. <b>Click › for me</b>: only presses the › button to reach the next fragment. <b>Checker</b>: only clicks tabs, slots, back and the next portrait to read each character. To stop: touch the
        mouse or keyboard, or switch away from the game; it pauses.
      </span>
    </div>
  );
}

/** GR12: one place for the three helpers. Mark in game and Keep upgrading? live on Fragment Analysis. */
export function HelpersHub() {
  const go = useUi((s) => s.go);
  const openSettings = () => {
    try {
      sessionStorage.setItem(SETTINGS_TAB_ONCE, 'helpers');
    } catch {
      /* Settings then opens on its first tab */
    }
    go('settings');
  };
  return (
    <div className="helpers-hub" data-testid="helpers-hub">
      <Wrench size={14} />
      <span className="small muted">Helpers:</span>
      <span className="chip on">Game Reader (this page)</span>
      <button className="chip" onClick={() => go('assessment')} data-testid="hub-assessment" title="Mark in game and Keep upgrading? are on the Fragment Analysis page">
        Mark in game · Keep upgrading?
      </button>
      <button className="chip" onClick={openSettings} data-testid="hub-settings" title="Settings → Helpers: what each helper may do">
        Helper settings
      </button>
    </div>
  );
}

/** GR1: the tab label with a tick once that part has results. */
export function tabLabel(text: string, done: boolean) {
  return (
    <span className="reader-tab">
      {text}
      {done && <Check size={13} aria-label="has results" />}
    </span>
  );
}

/** GR2 / GR9 / GR10: elapsed time, the last piece's picture, the estimate before Start, and the accuracy counts. */
export function ScanProgress(props: { pieces: ScannedPiece[]; running: boolean; elapsedMs: number | null; mode: 'watch' | 'auto'; inventoryCount: number; done: boolean; client?: { width: number; height: number } }) {
  const win = windowAdvice(props.client);
  const last = props.pieces.length ? props.pieces[props.pieces.length - 1] : null;
  const acc = scanAccuracy(props.pieces);
  return (
    <div className="stack" style={{ gap: 6 }} data-testid="scan-progress">
      {props.elapsedMs !== null && (
        <div className="small" data-testid="scan-elapsed">
          {fmtElapsed(props.elapsedMs)} since Start{props.running && props.pieces.length > 0 && props.elapsedMs > 0 ? ` · about ${Math.max(1, Math.round((props.pieces.length / props.elapsedMs) * 60000))} pieces a minute` : ''}
        </div>
      )}
      {!props.pieces.length && props.mode === 'auto' && props.inventoryCount > 0 && (
        <div className="small muted" data-testid="scan-estimate">
          Estimate: your inventory has {plural(props.inventoryCount, 'piece')}; at about one a second, Click › for me takes about {fmtElapsed(props.inventoryCount * 1000)}.
        </div>
      )}
      {win && (
        <div className={`small ${win.ok ? 'muted' : 'warn-text'}`} data-testid="scan-window-size">
          {win.text}
        </div>
      )}
      {last?.snapshot && (
        <div className="row" style={{ gap: 8 }}>
          <img className="scan-last-thumb" src={last.snapshot} alt={`Last piece read, #${last.n}`} data-testid="scan-last-thumb" />
          <span className="small faint">Last piece read: #{last.n}</span>
        </div>
      )}
      {props.done && props.pieces.length > 0 && (
        <div className="small" data-testid="scan-accuracy">
          <b>How the read went:</b> {acc.ok} ok · {acc.corrected} corrected · {acc.toCheck} to check · {acc.unreadable} unreadable · {acc.saved} fixed by hand
          <span className="faint"> (retries are not counted by the reader)</span>
        </div>
      )}
    </div>
  );
}
