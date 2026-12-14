import { ImagePlus, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import type { Appearance } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { NumberInput, Seg, Toggle, gameImageUrl } from './common';
import { SearchSelect } from './SearchSelect';

/** Settings → Adjust background image: label, setting, range. */
const ADJUST_ROWS = [
  ['Zoom', 'zoom', 100, 300],
  ['Across (X)', 'posX', 0, 100],
  ['Down (Y)', 'posY', 0, 100],
] as const;

/** Accent presets; the first is the app's own colour. */
export const ACCENTS: { name: string; color: string | null }[] = [
  { name: 'Crimson', color: null },
  { name: 'Violet', color: '#8b5cf6' },
  { name: 'Azure', color: '#3b82f6' },
  { name: 'Teal', color: '#14b8a6' },
  { name: 'Emerald', color: '#22c55e' },
  { name: 'Amber', color: '#f59e0b' },
  { name: 'Rose', color: '#ec4899' },
];

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((channel) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Dark text on light accents, white text on dark ones. */
export function textOn(hex: string): '#ffffff' | '#111318' {
  return luminance(rgbOf(hex)) > 0.36 ? '#111318' : '#ffffff';
}

/** Keep the chosen hue and cap luminance for AA on Eye-saver surfaces and accent-tinted states. */
export function eyeSaverAccent(hex: string): string {
  const rgb = rgbOf(hex);
  if (luminance(rgb) <= 0.052) return hex;
  let dark = 0;
  let light = 1;
  for (let step = 0; step < 8; step++) {
    const scale = (dark + light) / 2;
    if (luminance(rgb.map((c) => Math.floor(c * scale))) <= 0.052) dark = scale;
    else light = scale;
  }
  return '#' + rgb.map((c) => Math.floor(c * dark).toString(16).padStart(2, '0')).join('');
}

/**
 * The picture's main vivid colour, for "Change accent automatically": hues of the clearly coloured
 * pixels (not grey, not near black or white) are counted, weighted by how colourful they are, and the
 * strongest hue's average colour is returned, made a little brighter so it works as an accent.
 */
export async function vividColour(url: string): Promise<string | null> {
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = url;
  });
  if (!img) return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, 64, 64);
  const d = ctx.getImageData(0, 0, 64, 64).data;
  const bins = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255;
    const g = d[i + 1] / 255;
    const b = d[i + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    if (sat < 0.35 || l < 0.2 || l > 0.85 || d[i + 3] < 200) continue;
    let h = max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
    h = (h * 60 + 360) % 360;
    const bin = bins[Math.floor(h / 15)];
    const w = sat * (1 - Math.abs(l - 0.55));
    bin.w += w;
    bin.r += d[i] * w;
    bin.g += d[i + 1] * w;
    bin.b += d[i + 2] * w;
  }
  const best = bins.reduce((x, y) => (y.w > x.w ? y : x));
  if (best.w <= 0) return null;
  const lift = (v: number) => Math.round(Math.min(255, (v / best.w) * 1.12));
  return `#${[best.r, best.g, best.b].map((v) => lift(v).toString(16).padStart(2, '0')).join('')}`;
}

/** The custom background picture, loaded once from the data folder. */
let customCache: string | null | undefined;
let customLoading: Promise<void> | null = null;
const customListeners = new Set<() => void>();
const subscribeCustom = (listener: () => void) => {
  customListeners.add(listener);
  return () => { customListeners.delete(listener); };
};
const customSnapshot = () => customCache ?? null;
function setCustomBackground(value: string | null) {
  customCache = value;
  for (const listener of customListeners) listener();
}
function useCustomBackground(active: boolean): [string | null, (v: string | null) => void] {
  const img = useSyncExternalStore(subscribeCustom, customSnapshot, customSnapshot);
  useEffect(() => {
    if (!active || customCache !== undefined || customLoading || !window.czno) return;
    customLoading = window.czno.background.get().then((value) => {
      // An image selected while the disk read was pending takes precedence.
      if (customCache === undefined) setCustomBackground(value);
    }).catch(() => undefined).finally(() => { customLoading = null; });
  }, [active]);
  return [img, setCustomBackground];
}

/** Applies the accent colour and draws the background picture behind the whole app. */
export function AppBackground() {
  const theme = useApp((s) => s.account.settings.theme);
  const a = useApp((s) => s.account.settings.appearance);
  const gd = useApp((s) => s.gd);
  const [custom] = useCustomBackground(a.background === 'custom');
  const url =
    a.background === 'character' && a.backgroundCharacter
      ? gameImageUrl(gd.assets.characters[a.backgroundCharacter]?.class ?? gd.assets.characters[a.backgroundCharacter]?.full ?? gd.assets.characters[a.backgroundCharacter]?.wide)
      : a.background === 'custom'
        ? custom
        : null;

  useEffect(() => {
    // Remembered for the start-up screen, which shows before the settings are loaded (public/boot.js).
    try {
      if (a.accent) localStorage.setItem('czno.bootAccent', a.accent);
      else localStorage.removeItem('czno.bootAccent');
    } catch {
      /* the start-up screen stays green */
    }
    const root = document.documentElement;
    if (a.accent) {
      const accent = theme === 'eye-saver' ? eyeSaverAccent(a.accent) : a.accent;
      root.style.setProperty('--accent', accent);
      root.style.setProperty('--on-accent', textOn(accent));
      root.dataset.accent = 'custom';
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--on-accent');
      delete root.dataset.accent;
    }
  }, [a.accent, theme]);

  // "Change accent automatically": the accent follows the picture's main colour.
  const updateSettings = useApp((s) => s.updateSettings);
  useEffect(() => {
    if (!a.autoAccent || !url) return;
    let alive = true;
    void vividColour(url).then((colour) => {
      const now = useApp.getState().account.settings.appearance;
      if (alive && colour && now.accent !== colour) updateSettings({ appearance: { ...now, accent: colour } });
    });
    return () => {
      alive = false;
    };
  }, [a.autoAccent, url, updateSettings]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('has-bg', !!url);
    root.classList.toggle('glass', !!url && a.glass);
    root.style.setProperty('--panel-opacity', `${a.panelOpacity ?? 88}%`);
    return () => {
      root.classList.remove('has-bg', 'glass');
      root.style.removeProperty('--panel-opacity');
    };
  }, [url, a.glass, a.panelOpacity]);

  if (!url) return null;
  return (
    <div className="app-bg" aria-hidden data-testid="app-background">
      <div
        className="app-bg-img"
        style={{
          backgroundImage: `url("${url}")`,
          backgroundPosition: `${a.posX}% ${a.posY}%`,
          transform: a.zoom > 100 ? `scale(${a.zoom / 100})` : undefined,
          transformOrigin: `${a.posX}% ${a.posY}%`,
          filter: a.blur ? `blur(${a.blur}px)` : undefined,
        }}
      />
      <div className="app-bg-dim" style={{ opacity: a.dim / 100 }} />
    </div>
  );
}

/** Settings → Appearance: accent colour and background. */
export function AppearanceSettings() {
  const defaultAccent = useApp((s) => s.account.settings.theme === 'eye-saver' ? '#6C3A26' : '#e8456f');
  const a = useApp((s) => s.account.settings.appearance);
  const gd = useApp((s) => s.gd);
  const updateSettings = useApp((s) => s.updateSettings);
  const toast = useUi((s) => s.toast);
  const [custom, setCustom] = useCustomBackground(a.background === 'custom');
  const set = (patch: Partial<Appearance>) => updateSettings({ appearance: { ...a, ...patch } });
  const owned = useApp((s) => s.account.characters);
  const withArt = gd.characters.filter((c) => gd.assets.characters[c.id]?.class || gd.assets.characters[c.id]?.full || gd.assets.characters[c.id]?.wide).sort((x, y) => x.name.localeCompare(y.name));

  const pickPicture = async () => {
    if (!window.czno) return;
    try {
      const res = await window.czno.files.openImages(false);
      const file = res.files[0];
      if (res.canceled || !file) return;
      const saved = await window.czno.background.set(file.dataUrl);
      if (!saved.ok) return toast(saved.error ?? 'The picture could not be saved.', 'error');
      setCustom(file.dataUrl);
      set({ background: 'custom' });
    } catch (error) {
      toast(`The picture could not be loaded: ${String(error)}`, 'error');
    }
  };
  const removePicture = async () => {
    await window.czno?.background.remove();
    setCustom(null);
    set({ background: 'none' });
  };

  return (
    <div className="stack" data-testid="appearance-settings">
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="small" style={{ width: 110 }}>Accent color</span>
        <div className="row wrap" style={{ gap: 6 }} role="radiogroup" aria-label="Accent color">
          {ACCENTS.map((p) => (
            <button
              key={p.name}
              type="button"
              role="radio"
              aria-checked={a.accent === p.color}
              title={p.name}
              className={`swatch ${a.accent === p.color ? 'on' : ''}`}
              style={{ background: p.color ?? defaultAccent }}
              onClick={() => set({ accent: p.color, autoAccent: false })}
              data-testid={`accent-${p.name.toLowerCase()}`}
            />
          ))}
          <label className={`swatch custom ${a.accent && !ACCENTS.some((p) => p.color === a.accent) ? 'on' : ''}`} title="Your own color" style={{ background: a.accent && !ACCENTS.some((p) => p.color === a.accent) ? a.accent : undefined }}>
            <input type="color" value={a.accent ?? defaultAccent} onChange={(e) => set({ accent: e.target.value, autoAccent: false })} aria-label="Your own accent color" data-testid="accent-custom" />
            <span aria-hidden>+</span>
          </label>
        </div>
      </div>

      {a.background !== 'none' && (
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="small" style={{ width: 110 }} />
          <Toggle checked={a.autoAccent} onChange={(v) => set({ autoAccent: v })} label="Change accent automatically (match the background)" testId="accent-auto" />
        </div>
      )}
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="small" style={{ width: 110 }}>Background</span>
        <Seg
          size="sm"
          value={a.background}
          onChange={(v) => {
            if (v === 'custom' && !custom) void pickPicture();
            else set({ background: v, backgroundCharacter: v === 'character' ? a.backgroundCharacter ?? Object.keys(owned).find((id) => owned[id]?.owned && gd.assets.characters[id]?.full) ?? withArt[0]?.id ?? null : a.backgroundCharacter });
          }}
          options={[
            { value: 'none', label: 'None' },
            { value: 'character', label: 'Character art' },
            ...(window.czno ? [{ value: 'custom' as const, label: 'My picture' }] : []),
          ]}
          testId="background-seg"
        />
      </div>
      {a.background === 'character' && (
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="small" style={{ width: 110 }}>Character</span>
          <SearchSelect size="sm" options={withArt.map((c) => ({ value: c.id, label: c.name }))} value={a.backgroundCharacter ?? ''} onChange={(v) => set({ backgroundCharacter: v })} ariaLabel="Background character" testId="background-character" />
        </div>
      )}
      {a.background === 'custom' && (
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="small" style={{ width: 110 }}>Picture</span>
          <button className="btn sm" title="Choose another background picture" onClick={() => void pickPicture()}>
            <ImagePlus size={13} /> Choose another
          </button>
          <button className="btn sm ghost" title="Remove your background picture" onClick={() => void removePicture()}>
            <Trash2 size={13} /> Remove
          </button>
          <span className="tiny faint">Kept in your data folder, never uploaded.</span>
        </div>
      )}
      {a.background !== 'none' && (
        <>
          <label className="row" style={{ gap: 8 }}>
            <span className="small" style={{ width: 110 }}>Dim</span>
            <input type="range" min={0} max={95} step={1} value={a.dim} onChange={(e) => set({ dim: Number(e.target.value) })} style={{ width: 200 }} data-testid="background-dim" />
            <span className="small muted">{a.dim}%</span>
          </label>
          <label className="row" style={{ gap: 8 }}>
            <span className="small" style={{ width: 110 }}>Blur</span>
            <input type="range" min={0} max={20} step={1} value={a.blur} onChange={(e) => set({ blur: Number(e.target.value) })} style={{ width: 200 }} data-testid="background-blur" />
            <span className="small muted">{a.blur} px</span>
          </label>
          <Toggle checked={a.glass} onChange={(v) => set({ glass: v })} label="See-through panels" />
          {a.glass && (
            <label className="row" style={{ gap: 8 }}>
              <span className="small" style={{ width: 110 }}>Panel opacity</span>
              <input type="range" min={60} max={100} step={1} value={a.panelOpacity ?? 88} onChange={(e) => set({ panelOpacity: Number(e.target.value) })} style={{ width: 200 }} data-testid="panel-opacity" />
              <span className="small muted">{a.panelOpacity ?? 88}%</span>
            </label>
          )}
          <details className="bg-adjust" data-testid="background-adjust">
            <summary className="small" style={{ cursor: 'pointer' }}>Adjust background image</summary>
            <div className="stack tight" style={{ marginTop: 8 }}>
              {ADJUST_ROWS.map(([label, key, min, max]) => (
                <div key={key} className="row" style={{ gap: 8 }}>
                  <span className="small" style={{ width: 110 }}>{label}</span>
                  <input type="range" min={min} max={max} step={1} value={a[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} style={{ width: 200 }} data-testid={`background-${key}`} aria-label={label} />
                  <NumberInput size="sm" width={64} min={min} max={max} value={a[key]} onChange={(v) => v !== null && set({ [key]: Math.min(max, Math.max(min, Math.round(v))) })} ariaLabel={`${label} value`} testId={`background-${key}-value`} />
                  <span className="small muted">%</span>
                </div>
              ))}
              <div>
                <button className="btn sm ghost" title="Reset background zoom and position" onClick={() => set({ zoom: 100, posX: 50, posY: 20 })}>
                  <RotateCcw size={13} /> Reset position
                </button>
              </div>
            </div>
          </details>
        </>
      )}
      {(a.accent || a.background !== 'none') && (
        <div>
          <button className="btn sm ghost" onClick={() => set({ accent: null, background: 'none', dim: 72, blur: 4, glass: true, zoom: 100, posX: 50, posY: 20, autoAccent: false })} data-testid="appearance-reset" title="Restore the default appearance">
            <RotateCcw size={13} /> Back to the standard look
          </button>
        </div>
      )}
    </div>
  );
}
