import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ScanLine } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { OverlayPayload } from '../../state/upgradeWatch';

const ADVICE: Record<NonNullable<OverlayPayload['advice']>, { label: string; cls: string }> = {
  upgrade: { label: 'Upgrade', cls: 'ok' },
  stop: { label: 'Stop', cls: 'bad' },
  max: { label: 'Max', cls: 'info' },
};

/**
 * The "Keep upgrading?" overlay window (index.html?overlay=1): shows what the main window sends. Scan reads the
 * game screen once; drag anywhere else to move it (the spot is remembered); Ctrl+Shift+U hides and shows it.
 */
export function OverlayPage() {
  const [p, setP] = useState<OverlayPayload | null>(null);
  const [scanFailed, setScanFailed] = useState(false);
  useEffect(() => {
    let off: (() => void) | undefined;
    void invoke<OverlayPayload | null>('overlay_state').then((v) => v && setP(v)).catch(() => undefined);
    void listen<OverlayPayload>('overlay:update', (e) => {
      setScanFailed(false);
      setP(e.payload);
    }).then((u) => (off = u));
    return () => off?.();
  }, []);
  const drag = (e: React.MouseEvent) => {
    if (e.button === 0) void getCurrentWindow().startDragging().catch(() => undefined);
  };
  const reading = !!p?.reading;
  const scan = () => {
    setScanFailed(false);
    void invoke('overlay_scan').catch(() => setScanFailed(true));
  };
  const line = scanFailed ? 'Could not start a scan. Try Scan again.' : p?.line;
  const scanButton = (
    <button
      className="btn sm primary overlay-scan"
      disabled={reading}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={scan}
      title="Read the game screen now (after each upgrade)"
      data-testid="overlay-scan"
    >
      <ScanLine size={13} /> {reading ? 'Reading…' : 'Scan'}
    </button>
  );
  const a = p?.advice ? ADVICE[p.advice] : null;
  const advice = a && (
    <span className={`badge ${a.cls} overlay-advice`}>
      {a.label}
      {p?.chance != null ? ` ${Math.round(p.chance * 100)}%` : ''}
    </span>
  );
  const grade = <span className={`overlay-grade ${p?.grade ? '' : 'none'}`}>{p?.grade ?? '–'}</span>;
  if (p?.compact)
    return (
      <div className={`upgrade-overlay compact ${reading ? 'reading' : ''}`} onMouseDown={drag} title={`${p.title}\n${p.line}${p.change ? `\n${p.change}` : ''}`} data-testid="upgrade-overlay">
        {grade}
        {advice}
        <span className="overlay-line overlay-one">{line}</span>
        {scanButton}
      </div>
    );
  return (
    <div className={`upgrade-overlay ${reading ? 'reading' : ''}`} onMouseDown={drag} data-testid="upgrade-overlay">
      <div className="overlay-head">
        {grade}
        <div className="overlay-head-text">
          <div className="overlay-title">{p?.title || 'Keep upgrading?'}</div>
          {p?.gradeNote && <div className="overlay-grade-note" data-testid="overlay-grade-note">{p.gradeNote}</div>}
          {advice}
        </div>
        {scanButton}
      </div>
      <div className="overlay-line">{line ?? 'Open a piece in the game, then press Scan.'}</div>
      {p?.change && <div className="overlay-change">{p.change}</div>}
      {p?.unknownPiece && <div className="overlay-note">Not in your app data: judged as a new piece.</div>}
    </div>
  );
}
