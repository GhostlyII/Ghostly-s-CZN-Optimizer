import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import { UPGRADE_SUB_TOPS } from '../../domain/ocr/fragmentScreen';
import { LINES_REF } from '../../domain/calc/upgradeWatch';
import type { LinesPayload } from '../../state/upgradeWatch';

/**
 * The next-roll lines window (index.html?overlayLines=1): click-through and transparent, sized to the right of the Upgrade pop-up.
 * Each row sits at the height of the game's sub-stat line (same reference layout as the reader, as a share of the window height);
 * a null row, and the empty 4th line, stay blank.
 */
export function OverlayLinesPage() {
  const [p, setP] = useState<LinesPayload | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    void invoke<LinesPayload | null>('overlay_lines_state').then((v) => v && setP(v)).catch(() => undefined);
    void listen<LinesPayload>('overlay-lines:update', (e) => setP(e.payload)).then((u) => (off = u));
    return () => off?.();
  }, []);
  return (
    <div className="overlay-lines" data-testid="overlay-lines">
      {UPGRADE_SUB_TOPS.map((top, i) => {
        const text = p?.ranges?.[i] ?? null;
        return (
          <div key={top} className="overlay-lines-row" style={{ top: `${((top - LINES_REF.top) / LINES_REF.height) * 100}%`, height: `${(62 / LINES_REF.height) * 100}%` }} data-testid={`overlay-lines-row-${i}`}>
            {text && <span className="overlay-lines-pill">{text}</span>}
          </div>
        );
      })}
    </div>
  );
}
