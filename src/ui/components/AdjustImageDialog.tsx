import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { defaultFraming, FRAMING_DEFAULTS, FRAMING_ZOOM, framingOf, type ShowcaseFraming } from '../showcase';
import { Modal, NumberInput } from './common';
import { useShowcaseImage } from './ShowcaseDialog';

type Key = 'x' | 'y' | 'zoom';
/** Slider rows: label, key, shown min/max (percent), and how a shown value maps to the framing. */
const ROWS: [string, Key, number, number][] = [
  ['Left / right', 'x', 0, 100],
  ['Up / down', 'y', 0, 100],
  ['Zoom', 'zoom', FRAMING_ZOOM.min * 100, FRAMING_ZOOM.max * 100],
];

/**
 * Adjust image (the owner, 2026-10-29): frame a character's class picture on the showcase (position and
 * zoom) with a live preview. Saved per character and shared by all profiles, so every later showcase
 * view of that character (List view, Showcase PNG) uses it; Reset returns to the measured default.
 */
export function AdjustImageDialog({ characterId, theme, onClose }: { characterId: string; theme: 'dark' | 'light'; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const name = gd.characterById[characterId]?.name ?? characterId;
  const saved = useApp((s) => s.account.settings.showcaseFraming?.[characterId]);
  const userPortrait = useApp((s) => !!s.portraits[characterId]);
  const updateSettings = useApp((s) => s.updateSettings);
  const toast = useUi((s) => s.toast);
  const fallback = defaultFraming(characterId, userPortrait);
  const [draft, setDraft] = useState<ShowcaseFraming>(framingOf(saved) ?? fallback);
  const { url, error } = useShowcaseImage(characterId, theme, 'class', draft);
  const set = (k: Key, shown: number) => setDraft({ ...draft, v: FRAMING_DEFAULTS, [k]: k === 'zoom' ? Math.min(FRAMING_ZOOM.max, Math.max(FRAMING_ZOOM.min, shown / 100)) : Math.min(1, Math.max(0, shown / 100)) });
  const write = (f: ShowcaseFraming | null) => {
    // Framings saved under older defaults are dropped here (they are already ignored when drawing).
    const all = Object.fromEntries(Object.entries(useApp.getState().account.settings.showcaseFraming ?? {}).filter(([, v]) => framingOf(v)));
    if (f) all[characterId] = f;
    else delete all[characterId];
    updateSettings({ showcaseFraming: all });
  };

  return (
    <Modal
      title={`Adjust ${name}'s showcase picture`}
      onClose={onClose}
      size="wide"
      testId="adjust-image-dialog"
      footer={
        <>
          <button
            className="btn ghost"
            title="Back to the app's default framing for this character"
            onClick={() => {
              setDraft(fallback);
              write(null);
              toast(`${name}'s picture is back to the default framing.`, 'success');
            }}
            data-testid="adjust-image-reset"
          >
            <RotateCcw size={14} /> Reset
          </button>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={() => {
              write(draft);
              toast(`Saved ${name}'s picture framing.`, 'success');
              onClose();
            }}
            data-testid="adjust-image-save"
          >
            Save
          </button>
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        Move and zoom the class picture. The framing is kept for {name} in every showcase (List view and Showcase PNG) and in all profiles. The standing art is not affected.
      </p>
      <div className="stack tight" style={{ marginBottom: 10 }}>
        {ROWS.map(([label, key, min, max]) => {
          const shown = Math.round(draft[key] * 100);
          return (
            <div key={key} className="row" style={{ gap: 8 }}>
              <span className="small" style={{ width: 110 }}>{label}</span>
              <input type="range" min={min} max={max} step={1} value={shown} onChange={(e) => set(key, Number(e.target.value))} style={{ width: 260 }} aria-label={label} data-testid={`adjust-image-${key}`} />
              <NumberInput size="sm" width={64} min={min} max={max} value={shown} onChange={(v) => v !== null && set(key, Math.round(v))} ariaLabel={`${label} value`} testId={`adjust-image-${key}-value`} />
              <span className="small muted">%</span>
            </div>
          );
        })}
      </div>
      {error ? <p className="small warn-text">{error}</p> : url ? <img src={url} alt="" style={{ width: '100%', borderRadius: 8 }} data-testid="adjust-image-preview" /> : <p className="muted">Rendering…</p>}
    </Modal>
  );
}
