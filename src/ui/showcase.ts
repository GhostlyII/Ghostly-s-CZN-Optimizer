import { pieceRank, rollQuality } from '../domain/calc/rolls';
import type { FinalStats, ScreenStats } from '../domain/calc/stats';
import type { GameData } from '../domain/gameData';
import { SLOT_IDS, type CharacterDef, type FinalStatId, type Fragment, type PartnerDef, type PartnerInstance, type SlotId } from '../domain/types';
import classCrops from '@data/game/class-crops.json';
import { fmtFinal, fmtGradePct, fmtStat, FINAL_LABEL, setColor, setInitials } from './format';

export interface ShowcaseInput {
  gd: GameData;
  character: CharacterDef;
  /** The class picture (or the player's own picture): page background, and the art in "class" mode. */
  portraitUrl: string | null;
  /** 'class' (default): the class picture, face centred; 'standing': the full-body standing art. */
  artMode?: ShowcaseArt;
  /** The player's framing of the class picture (Adjust image); none = the measured default. */
  framing?: ShowcaseFraming | null;
  /** True when the player's own picture replaces the class picture (no face position known). */
  userPortrait?: boolean;
  /** In combat (partner % passives and always-on set effects included). */
  finals: FinalStats;
  /** The game's Details page values; falls back to `finals` when absent. */
  screen?: ScreenStats;
  level?: number | null;
  ego?: number;
  /** Show the Ego (copies) numbers on the character and partner lines; absent = shown. */
  showEgo?: boolean;
  relics?: { slot: 'weapon' | 'armor' | 'accessory'; icon: string; name: string; star: number }[];
  /** Build rank as on the character page ("A-", 92.4). */
  rank?: { label: string; rank: string; percent: number; usefulRolls?: number | null; standardUsefulRolls?: number | null; pieceRatings?: Record<string, { label: string; rank: string }> } | null;
  equipped: Partial<Record<SlotId, Fragment>>;
  activeSets: { setId: string; pieces: number }[];
  partner: { def: PartnerDef; instance: PartnerInstance; statLine: string; passive: string } | { manualName: string; statLine: string } | null;
  score: { value: string; unit: string; profile: string };
  theme: 'dark' | 'light';
}

/** The character's second line: "Lv 60 · Ego 2 · Fire Striker", or without the Ego part. */
export function showcaseCharacterLine(level: number | null | undefined, ego: number | undefined, showEgo: boolean, attrName: string, clsName: string): string {
  return [level ? `Lv ${level}` : '', showEgo ? `Ego ${ego ?? 0}` : '', `${attrName} ${clsName}`].filter(Boolean).join(' · ');
}

/** The partner's line: "Lv 50 · Promotion 2 · Ego 3", or without the Ego part. */
export function showcasePartnerLine(level: number, ascend: number, limitBreak: number, showEgo: boolean): string {
  return [`Lv ${level}`, `Promotion ${ascend}`, showEgo ? `Ego ${limitBreak}` : ''].filter(Boolean).join(' · ');
}

export const SHOWCASE_SIZE = { width: 1600, height: 1000 };

/**
 * Where the face is across each character's class picture (0 = left edge, 1 = right edge), measured on
 * the bundled art (2026-10-18; Amir, Anika, Cassius and Orlea re-measured on the current art 2026-10-29). The showcase moves the picture so the face is in the middle of the
 * tall art panel. Characters missing here are centred.
 */
const FACE_X: Record<string, number> = {
  adelheid: 0.33, amir: 0.5, anika: 0.53, arabella: 0.42, beryl: 0.5, cassius: 0.62, chizuru: 0.4, diana: 0.55, fei: 0.52,
  haru: 0.52, heidemarie: 0.53, hilde: 0.5, hugo: 0.58, kayron: 0.5, khalipe: 0.53, lucas: 0.52, luke: 0.55, magna: 0.48,
  maribell: 0.52, 'mei-lin': 0.52, mika: 0.53, narja: 0.47, nia: 0.43, nine: 0.52, olga: 0.41, orlea: 0.52, owen: 0.6,
  rei: 0.47, renoa: 0.65, rin: 0.52, rita: 0.48, selena: 0.53, sereniel: 0.58, tenebria: 0.48, tiphera: 0.53, tressa: 0.53,
  veronica: 0.5, yuki: 0.52,
};

/**
 * The showcase picture (the owner, 2026-10-29): the whole class picture (portrait_character_class, framed and
 * zoomed), the standing art, or one of the two Collapse poses.
 */
export type ShowcaseArt = 'class' | 'closeup' | 'standing' | 'collapse' | 'collapse2';
export const SHOWCASE_ART: ShowcaseArt[] = ['class', 'closeup', 'standing', 'collapse', 'collapse2'];
export const SHOWCASE_ART_LABEL: Record<ShowcaseArt, string> = { class: 'Class', closeup: 'Close up', standing: 'Standing', collapse: 'Collapse', collapse2: 'Collapse 2' };

/**
 * Framing of the class picture ("Adjust image"): x/y = the point of the whole class picture put in the
 * middle of the panel (0-1 across/down), zoom 1 = the picture's height fills the panel. `v` is the
 * FRAMING_DEFAULTS version it was saved under: when a new version changes the defaults, older saved
 * framings are ignored and the new defaults apply (the owner, 2026-10-29).
 */
export interface ShowcaseFraming {
  x: number;
  y: number;
  zoom: number;
  v?: number;
}
/** Raise whenever the default framing changes. 3 = 5.0.87/5.0.88: zoom 100%, face centred sideways. */
export const FRAMING_DEFAULTS = 3;
export const FRAMING_ZOOM = { min: 1, max: 6 };

/** Where the game's close-up (crop_02) sits in each whole class picture (scripts/data-extraction/locate_class_crops.py). */
const CROPS = classCrops as Record<string, { box: number[]; faceX?: number }>;

/** A framing of the game's close-up (crop_02) as a framing of the whole class picture. */
export function fromCloseup(characterId: string, f: { x: number; y: number; zoom: number }): ShowcaseFraming {
  const c = CROPS[characterId];
  if (!c) return { ...f, v: FRAMING_DEFAULTS };
  const [bx, by, bw, bh] = c.box;
  const zoom = Math.min(FRAMING_ZOOM.max, Math.max(FRAMING_ZOOM.min, f.zoom / bh));
  return { x: bx + f.x * bw, y: by + f.y * bh, zoom: Math.round(zoom * 100) / 100, v: FRAMING_DEFAULTS };
}

/**
 * The framing used until the player adjusts it: zoom 100% (the whole picture's height, the owner 2026-10-29),
 * moved sideways so the character's face (from the game's close-up) is in the middle.
 */
export function defaultFraming(characterId: string, userPortrait = false): ShowcaseFraming {
  if (userPortrait) return { x: 0.5, y: 0.35, zoom: 1, v: FRAMING_DEFAULTS };
  const c = CROPS[characterId];
  if (!c) return { x: 0.5, y: 0.5, zoom: 1, v: FRAMING_DEFAULTS };
  const face = fromCloseup(characterId, { x: c.faceX ?? FACE_X[characterId] ?? 0.5, y: 0.5, zoom: 1 });
  return { ...face, zoom: 1 };
}

/** SC1 "Close up": a tighter, face-centred crop of the same class picture. Fixed (it ignores a saved Class framing) and kept modest so the art is not blown up much past its real size. */
export const CLOSEUP_ZOOM = 1.5;
export function closeupFraming(characterId: string): ShowcaseFraming {
  return { ...defaultFraming(characterId), zoom: CLOSEUP_ZOOM };
}

/** A saved framing, or null when it was saved under older defaults (then the current default applies). */
export function framingOf(saved: ShowcaseFraming | null | undefined): ShowcaseFraming | null {
  return saved && saved.v === FRAMING_DEFAULTS ? saved : null;
}

const ATTR_COLORS: Record<string, string> = { passion: '#ff6b5b', order: '#3fd08f', justice: '#4da3ff', void: '#a974ff', instinct: '#f2a63c' };
const RARITY_COLORS: Record<string, string> = { legendary: '#f3b74c', rare: '#4f8fff', uncommon: '#5cc77d' };
const RANK_COLORS: Record<string, string> = { zero: '#ff7ad9', wtf: '#c77dff', sss: '#ffcf4a', ss: '#ffb84a', s: '#ff9f4a', a: '#c78bff', b: '#6aa8ff', c: '#5fd3a0', d: '#a8b0c0', e: '#8a93a6', f: '#7a8296' };

const PALETTE = {
  dark: { bg0: '#07080c', panel: 'rgba(16,18,28,0.74)', panel2: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.12)', text: '#f1f3f8', muted: '#a7afc0', faint: '#727b8f', leader: 'rgba(255,255,255,0.16)', good: '#4fc58b', warn: '#f0b44c', shade: 'rgba(5,6,10,0.78)' },
  light: { bg0: '#eef0f5', panel: 'rgba(255,255,255,0.80)', panel2: 'rgba(0,0,0,0.035)', border: 'rgba(0,0,0,0.10)', text: '#151821', muted: '#4c5466', faint: '#7a8295', leader: 'rgba(0,0,0,0.16)', good: '#1f9a62', warn: '#b67b10', shade: 'rgba(240,242,247,0.70)' },
};

function loadImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines) break;
    } else line = next;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = fit(ctx, `${lines[maxLines - 1]}…`, maxWidth);
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draw an image "contain"-fitted into a box; `maxUpscale` keeps small icons from blurring. */
function drawContain(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, maxUpscale = Infinity) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const s = Math.min(w / img.naturalWidth, h / img.naturalHeight, maxUpscale);
  const dw = img.naturalWidth * s;
  const dh = img.naturalHeight * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

/** Draw an image filling a box (cropping the overflow); `focusX`/`focusY` 0-1 pick which part stays. */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, focusY = 0.5, focusX = 0.5) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * s;
  const dh = img.naturalHeight * s;
  ctx.drawImage(img, x + (w - dw) * focusX, y + (h - dh) * focusY, dw, dh);
}

function monogram(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string) {
  roundRect(ctx, x, y, size, size, size * 0.18);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `800 ${Math.round(size * 0.36)}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + size / 2, y + size / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/** Upgrade marks like the game's "+N": one › per upgrade, two as », capped for space. */
function upgradeMarks(upgrades: number): string {
  if (upgrades <= 0) return '';
  return '»'.repeat(Math.floor(upgrades / 2)) + (upgrades % 2 ? '›' : '');
}

/** Renders the showcase and returns a PNG data URL. The canvas is drawn at `scale` for high-DPI output. */
export async function renderShowcase(input: ShowcaseInput, scale = 2): Promise<string> {
  const { gd, character: ch } = input;
  const P = PALETTE[input.theme];
  const dark = input.theme === 'dark';
  const { width: W, height: H } = SHOWCASE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available.');
  ctx.scale(scale, scale);
  const font = (weight: number, size: number) => `${weight} ${size}px "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`;
  const accent = ATTR_COLORS[ch.attribute] ?? '#e8456f';

  // Images
  const portrait = await loadImage(input.portraitUrl);
  const pieceImgs = new Map<SlotId, HTMLImageElement | null>();
  await Promise.all(
    SLOT_IDS.map(async (s) => {
      const f = input.equipped[s];
      pieceImgs.set(s, f ? await loadImage(gameUrl(gd.assets.sets[f.setId]?.pieces[s])) : null);
    }),
  );
  const relics = await Promise.all((input.relics ?? []).map(async (r) => ({
    ...r, image: await loadImage(gameUrl(r.icon ? `relics/${r.icon}.webp` : null)),
  })));
  const relicHeight = relics.length ? 100 : 0;
  const partnerImg = input.partner && 'def' in input.partner ? await loadImage(gameUrl(gd.assets.partners[input.partner.def.id]?.portrait)) : null;
  const partnerStanding = input.partner && 'def' in input.partner ? await loadImage(gameUrl(gd.assets.partners[input.partner.def.id]?.standing)) : null;
  const standingImg = input.artMode === 'standing' ? await loadImage(gameUrl(gd.assets.characters[ch.id]?.standing)) : null;
  const setIcons = new Map<string, HTMLImageElement | null>();
  await Promise.all(input.activeSets.map(async (a) => setIcons.set(a.setId, await loadImage(gameUrl(gd.assets.sets[a.setId]?.icon)))));
  const attrIcon = await loadImage(gameUrl(gd.assets.attributes?.[ch.attribute]));
  const classIcon = await loadImage(gameUrl(gd.assets.classes?.[ch.class]));

  // ---- Background: the character's art, blurred and shaded, with a glow in the attribute colour.
  ctx.fillStyle = P.bg0;
  ctx.fillRect(0, 0, W, H);
  if (portrait && portrait.naturalWidth >= 200) {
    ctx.save();
    ctx.filter = 'blur(26px)';
    drawCover(ctx, portrait, -40, -40, W + 80, H + 80, 0.25);
    ctx.restore();
  }
  ctx.fillStyle = P.shade;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.32, H * 0.15, 20, W * 0.32, H * 0.15, W * 0.75);
  glow.addColorStop(0, `${accent}55`);
  glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const panel = (x: number, y: number, w: number, h: number, r = 18) => {
    roundRect(ctx, x, y, w, h, r);
    ctx.fillStyle = P.panel;
    ctx.fill();
    ctx.strokeStyle = P.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  const right = (text: string, x: number, y: number) => ctx.fillText(text, x - ctx.measureText(text).width, y);
  const centre = (text: string, x: number, y: number) => ctx.fillText(text, x - ctx.measureText(text).width / 2, y);

  const M = 24;
  // ---- Left: the character's art over the class picture (blurred, for colour), partner below.
  const AX = M;
  const AW = 470;
  const AH = H - 2 * M;
  const PH = 236; // partner block
  const standing = input.artMode === 'standing' ? standingImg : null;
  ctx.save();
  roundRect(ctx, AX, M, AW, AH, 18);
  ctx.clip();
  // Semi-transparent: the blurred class picture behind the whole showcase gives the panel its colour.
  ctx.fillStyle = 'rgba(10,11,18,0.55)';
  ctx.fillRect(AX, M, AW, AH);
  const artH = AH - PH - 12 - relicHeight;
  if (standing) {
    // The full-body standing art fills the height above the partner block (sides may be cut).
    const k = artH / standing.naturalHeight;
    const dw = standing.naturalWidth * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(standing, AX + (AW - dw) / 2, M + 8, dw, artH);
  } else if (portrait && portrait.naturalWidth >= 200) {
    // Class picture filling the height above the partner block (times the zoom), moved so the framing
    // point (the face, measured per character, or the player's own framing) is in the middle, fading
    // out at its lower edge. The picture always covers the panel.
    // Collapse poses are shown whole (height fills the panel, centred); the class picture is framed.
    const collapse = !input.userPortrait && (input.artMode === 'collapse' || input.artMode === 'collapse2');
    const f = collapse ? { x: 0.5, y: 0.5, zoom: 1 } : input.artMode === 'closeup' && !input.userPortrait ? closeupFraming(ch.id) : (framingOf(input.framing) ?? defaultFraming(ch.id, !!input.userPortrait));
    const k = (artH / portrait.naturalHeight) * f.zoom;
    const dw = portrait.naturalWidth * k;
    const dh = portrait.naturalHeight * k;
    const x = Math.min(AX, Math.max(AX + AW - dw, AX + AW / 2 - f.x * dw));
    const y = Math.min(0, Math.max(artH - dh, artH / 2 - f.y * dh));
    const layer = document.createElement('canvas');
    layer.width = AW * scale;
    layer.height = artH * scale;
    const lc = layer.getContext('2d')!;
    lc.scale(scale, scale);
    lc.imageSmoothingQuality = 'high';
    lc.drawImage(portrait, x - AX, y, dw, dh);
    lc.globalCompositeOperation = 'destination-in';
    const mask = lc.createLinearGradient(0, artH - 90, 0, artH);
    mask.addColorStop(0, 'rgba(0,0,0,1)');
    mask.addColorStop(1, 'rgba(0,0,0,0)');
    lc.fillStyle = mask;
    lc.fillRect(0, 0, AW, artH);
    ctx.drawImage(layer, AX, M, AW, artH);
  } else if (portrait) drawContain(ctx, portrait, AX, M + 60, AW, AW, 2);
  else monogram(ctx, ch.name.slice(0, 2), AX + AW / 2 - 80, M + 200, 160, setColor(ch.id));
  ctx.restore();
  roundRect(ctx, AX, M, AW, AH, 18);
  ctx.strokeStyle = P.border;
  ctx.stroke();

  // Partner block (light text on a dark plate, readable on any art), with the partner's own art.
  const PY = M + AH - PH - relicHeight;
  roundRect(ctx, AX + 10, PY, AW - 20, PH - 10, 14);
  ctx.fillStyle = 'rgba(6,7,12,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();
  if (input.partner && 'def' in input.partner) {
    const pd = input.partner.def;
    const IW = 150;
    const IH = PH - 30;
    ctx.save();
    roundRect(ctx, AX + 20, PY + 10, IW, IH, 12);
    ctx.clip();
    ctx.fillStyle = '#161925';
    ctx.fillRect(AX + 20, PY + 10, IW, IH);
    if (partnerStanding) drawCover(ctx, partnerStanding, AX + 20, PY + 10, IW, IH, 0.05);
    else if (partnerImg) drawContain(ctx, partnerImg, AX + 20, PY + 10 + (IH - IW) / 2, IW, IW);
    else monogram(ctx, pd.name.slice(0, 2), AX + 20, PY + 10 + (IH - IW) / 2, IW, '#5b6378');
    ctx.restore();
    const TX = AX + 20 + IW + 16;
    const TW = AX + AW - 24 - TX;
    ctx.fillStyle = '#9aa3b5';
    ctx.font = font(700, 12);
    ctx.fillText('PARTNER', TX, PY + 30);
    ctx.fillStyle = '#f1f3f8';
    ctx.font = font(750, 22);
    ctx.fillText(fit(ctx, pd.name, TW), TX, PY + 56);
    ctx.fillStyle = '#c9cfdb';
    ctx.font = font(600, 14);
    ctx.fillText(fit(ctx, showcasePartnerLine(input.partner.instance.level, input.partner.instance.ascend, input.partner.instance.limitBreak, input.showEgo !== false), TW), TX, PY + 78);
    ctx.fillText(fit(ctx, input.partner.statLine, TW), TX, PY + 98);
    ctx.fillStyle = '#e3e7ef';
    ctx.font = font(650, 13);
    ctx.fillText(fit(ctx, pd.passive.name, TW), TX, PY + 122);
    ctx.fillStyle = '#a7afc0';
    ctx.font = font(500, 12);
    wrap(ctx, input.partner.passive, TW, 5).forEach((l, k) => ctx.fillText(l, TX, PY + 141 + k * 16));
  } else {
    ctx.fillStyle = '#c9cfdb';
    ctx.font = font(600, 16);
    ctx.fillText(input.partner ? fit(ctx, `Partner: ${input.partner.manualName || 'manual stats'} · ${input.partner.statLine}`, AW - 48) : 'No partner equipped', AX + 28, PY + PH / 2);
  }

  if (relics.length) {
    const top = PY + PH;
    const width = (AW - 36) / 3;
    ctx.save();
    ctx.textAlign = 'center';
    for (const [column, slot] of (['weapon', 'armor', 'accessory'] as const).entries()) {
      const relic = relics.find((r) => r.slot === slot);
      if (!relic) continue;
      const x = AX + 10 + column * (width + 8);
      roundRect(ctx, x, top, width, relicHeight - 10, 10);
      ctx.fillStyle = '#171b25';
      ctx.fill();
      if (relic.image) drawContain(ctx, relic.image, x + width / 2 - 20, top + 2, 40, 40);
      ctx.font = font(650, 12);
      ctx.fillStyle = '#f1f3f8';
      wrap(ctx, relic.name, width - 8, 2).forEach((line, i) => ctx.fillText(line, x + width / 2, top + 55 + i * 13));
      ctx.fillStyle = '#f4cb74';
      ctx.fillText('★'.repeat(Math.max(0, Math.min(5, relic.star))), x + width / 2, top + 84);
    }
    ctx.restore();
  }

  // ---- Middle: name, stats, build rank, sets.
  const MX = AX + AW + 16;
  const MW = 420;
  panel(MX, M, MW, AH);
  const cx = MX + MW / 2;
  // Attribute icon · stars · class icon
  if (attrIcon) drawContain(ctx, attrIcon, MX + 24, M + 22, 34, 34);
  if (classIcon) {
    ctx.save();
    if (!dark) ctx.filter = 'invert(0.85)';
    drawContain(ctx, classIcon, MX + MW - 58, M + 22, 34, 34);
    ctx.restore();
  }
  ctx.fillStyle = '#f3c24c';
  ctx.font = font(700, 22);
  centre('★'.repeat(ch.rarity), cx, M + 48);
  ctx.fillStyle = P.text;
  ctx.font = font(750, 40);
  centre(fit(ctx, ch.name, MW - 40), cx, M + 104);
  ctx.fillStyle = P.muted;
  ctx.font = font(600, 17);
  const attrName = gd.attributes.find((a) => a.id === ch.attribute)?.name ?? ch.attribute;
  const clsName = gd.classes.find((c) => c.id === ch.class)?.name ?? ch.class;
  centre(fit(ctx, showcaseCharacterLine(input.level, input.ego, input.showEgo !== false, attrName, clsName), MW - 40), cx, M + 132);

  // Stats with dotted leaders (the game's Details page values).
  const sc = input.screen;
  const rows: [string, string][] = [
    ['ATK', sc ? String(sc.atk.total) : fmtFinal('atk', input.finals.atk)],
    ['DEF', sc ? String(sc.def.total) : fmtFinal('def', input.finals.def)],
    ['HP', sc ? String(sc.hp.total) : fmtFinal('hp', input.finals.hp)],
    [FINAL_LABEL.critRate, fmtFinal('critRate', sc ? sc.critRate : input.finals.critRate)],
    [FINAL_LABEL.critDmg, fmtFinal('critDmg', sc ? sc.critDmg : input.finals.critDmg)],
    [FINAL_LABEL.egoRecovery, fmtFinal('egoRecovery', sc ? sc.egoRecovery : input.finals.egoRecovery)],
    [FINAL_LABEL.extraDmg, fmtFinal('extraDmg', sc ? sc.extraDmg : input.finals.extraDmg)],
    [FINAL_LABEL.dotDmg, fmtFinal('dotDmg', sc ? sc.dotDmg : input.finals.dotDmg)],
    [FINAL_LABEL[`${ch.attribute}Dmg` as FinalStatId], fmtFinal(`${ch.attribute}Dmg` as FinalStatId, input.finals[`${ch.attribute}Dmg` as FinalStatId])],
  ];
  let sy = M + 182;
  for (const [label, value] of rows) {
    ctx.font = font(500, 18);
    ctx.fillStyle = P.muted;
    ctx.fillText(label, MX + 28, sy);
    const lw = ctx.measureText(label).width;
    ctx.font = font(700, 18);
    const vw = ctx.measureText(value).width;
    ctx.strokeStyle = P.leader;
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    ctx.moveTo(MX + 36 + lw, sy - 5);
    ctx.lineTo(MX + MW - 36 - vw, sy - 5);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = P.text;
    right(value, MX + MW - 28, sy);
    sy += 33;
  }

  // Build rank: one line, as Fribbels' showcases do ("97% · S+"), with a small caption.
  const RY = sy + 12;
  const cxRank = MX + MW / 2;
  ctx.textAlign = 'center';
  if (input.rank) {
    ctx.fillStyle = RANK_COLORS[input.rank.rank] ?? P.text;
    ctx.font = font(800, 40);
    ctx.fillText(`${fmtGradePct(input.rank.percent)} · ${input.rank.label}`, cxRank, RY + 58);
    ctx.fillStyle = P.muted;
    ctx.font = font(600, 18);
    ctx.fillText(input.rank.usefulRolls != null ? `${input.rank.usefulRolls} useful rolls` : 'Build rank', cxRank, RY + 90);
    if (input.rank.usefulRolls != null) {
      ctx.font = font(600, 16);
      ctx.fillText(`Recommended build: ${input.rank.standardUsefulRolls ?? 36}`, cxRank, RY + 112);
    }
  } else {
    ctx.fillStyle = P.muted;
    ctx.font = font(600, 16);
    ctx.fillText('No build rank yet (no pieces equipped)', cxRank, RY + 62);
  }
  ctx.textAlign = 'left';

  // Set effects
  let ty = RY + 146;
  ctx.fillStyle = P.faint;
  ctx.font = font(700, 13);
  ctx.fillText('SET EFFECTS', MX + 28, ty);
  ty += 14;
  if (!input.activeSets.length) {
    ctx.fillStyle = P.muted;
    ctx.font = font(500, 15);
    ctx.fillText('None active', MX + 28, ty + 22);
  }
  for (const a of input.activeSets.slice(0, 3)) {
    const icon = setIcons.get(a.setId);
    if (icon) drawContain(ctx, icon, MX + 26, ty + 4, 36, 36);
    else monogram(ctx, setInitials(gd.setById[a.setId]?.name ?? a.setId), MX + 26, ty + 4, 36, setColor(a.setId));
    ctx.fillStyle = P.text;
    ctx.font = font(650, 16);
    ctx.fillText(fit(ctx, `${gd.setById[a.setId]?.name ?? a.setId} (${a.pieces})`, MW - 110), MX + 74, ty + 20);
    ctx.fillStyle = P.muted;
    ctx.font = font(500, 13);
    ctx.fillText(fit(ctx, (gd.setById[a.setId]?.effectText ?? '').replace(/\n/g, ' '), MW - 110), MX + 74, ty + 38);
    ty += 52;
  }

  // In combat (partner % passives and set effects applied)
  const CY = M + AH - 96;
  // One line that travels with the PNG (no hover notes in an image): what the two piece numbers mean.
  if (input.rank?.pieceRatings) {
    ctx.fillStyle = P.faint;
    ctx.font = font(500, 12.5);
    centre(fit(ctx, 'Grade measures fit for this build. Roll quality measures how high the rolls landed.', MW - 40), cx, CY - 30);
  }
  ctx.fillStyle = P.faint;
  ctx.font = font(700, 13);
  ctx.fillText('IN COMBAT', MX + 28, CY);
  const combat: FinalStatId[] = ['atk', 'critRate', 'critDmg'];
  combat.forEach((s, i) => {
    const x = MX + 28 + i * ((MW - 56) / 3);
    ctx.fillStyle = P.muted;
    ctx.font = font(500, 13);
    ctx.fillText(FINAL_LABEL[s], x, CY + 24);
    ctx.fillStyle = P.text;
    ctx.font = font(750, 20);
    ctx.fillText(fmtFinal(s, input.finals[s]), x, CY + 50);
  });
  ctx.fillStyle = P.faint;
  ctx.font = font(500, 11.5);
  centre(fit(ctx, `Ghostly’s CZN Optimizer · game data ${gd.meta.dataVersion} · unofficial fan tool · art © its owners`, MW - 40), cx, M + AH - 16);

  // ---- Right: six piece cards (2 x 3).
  const GX = MX + MW + 16;
  const GW = W - M - GX;
  const gap = 14;
  const CW = (GW - gap) / 2;
  const CH = (AH - 2 * gap) / 3;
  SLOT_IDS.forEach((slot, i) => {
    const x = GX + (i % 2) * (CW + gap);
    const y = M + Math.floor(i / 2) * (CH + gap);
    panel(x, y, CW, CH, 16);
    const f = input.equipped[slot];
    const slotDef = gd.slotById[slot];
    if (!f) {
      ctx.fillStyle = P.faint;
      ctx.font = font(700, 14);
      ctx.fillText(`${slotDef.numeral}  ${slotDef.name.toUpperCase()}`, x + 20, y + 32);
      ctx.font = font(500, 16);
      centre('Empty', x + CW / 2, y + CH / 2 + 6);
      return;
    }
    // Rarity line along the top
    ctx.save();
    roundRect(ctx, x, y, CW, CH, 16);
    ctx.clip();
    ctx.fillStyle = RARITY_COLORS[f.rarity] ?? P.border;
    ctx.fillRect(x, y, CW, 4);
    ctx.restore();
    const img = pieceImgs.get(slot);
    roundRect(ctx, x + 16, y + 18, 68, 68, 14);
    ctx.fillStyle = P.panel2;
    ctx.fill();
    if (img) drawContain(ctx, img, x + 18, y + 20, 64, 64);
    else monogram(ctx, setInitials(gd.setById[f.setId]?.name ?? f.setId), x + 20, y + 22, 60, setColor(f.setId));
    ctx.fillStyle = P.faint;
    ctx.font = font(700, 15);
    ctx.fillText(`${slotDef.numeral}  ${slotDef.name.toUpperCase()}`, x + 98, y + 36);
    ctx.fillStyle = P.text;
    // Long set names (Executioner's Tool) shrink a little to fit beside the +level badge.
    const setName = gd.setById[f.setId]?.name ?? f.setId;
    const setRoom = CW - 98 - 78;
    let setSize = 18;
    ctx.font = font(650, setSize);
    while (setSize > 14 && ctx.measureText(setName).width > setRoom) ctx.font = font(650, --setSize);
    ctx.fillText(fit(ctx, setName, setRoom), x + 98, y + 58);
    // +level pill
    const lvl = `+${f.level}`;
    ctx.font = font(800, 17);
    const lw = ctx.measureText(lvl).width + 18;
    roundRect(ctx, x + CW - 16 - lw, y + 18, lw, 28, 14);
    ctx.fillStyle = dark ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.08)';
    ctx.fill();
    ctx.fillStyle = RARITY_COLORS[f.rarity] ?? P.warn;
    ctx.fillText(lvl, x + CW - 16 - lw + 9, y + 38);
    // Main stat
    ctx.fillStyle = P.text;
    ctx.font = font(750, 24);
    const mainValue = fmtStat(gd, f.mainStat.stat, f.mainStat.value);
    right(mainValue, x + CW - 18, y + 84);
    // The stat name gets the room the value leaves (long ones like "Justice DMG%" shrink a little).
    const room = CW - 18 - ctx.measureText(mainValue).width - 14 - 98;
    const mainLabel = gd.statById[f.mainStat.stat].label;
    let size = 24;
    while (size > 17 && ctx.measureText(mainLabel).width > room) ctx.font = font(750, --size);
    ctx.fillText(fit(ctx, mainLabel, room), x + 98, y + 84);
    ctx.strokeStyle = P.border;
    ctx.beginPath();
    ctx.moveTo(x + 18, y + 104);
    ctx.lineTo(x + CW - 18, y + 104);
    ctx.stroke();
    // Sub-stats with upgrade marks
    const subTop = y + 138;
    const step = Math.min(34, (CH - 138 - 48) / 4);
    f.substats.slice(0, 4).forEach((s, k) => {
      const yy = subTop + k * step;
      ctx.fillStyle = P.muted;
      ctx.font = font(560, 19);
      ctx.fillText(fit(ctx, gd.statById[s.stat].label, CW - 170), x + 20, yy);
      const marks = upgradeMarks((s.rolls ?? 1) - 1);
      if (marks) {
        ctx.fillStyle = accent;
        ctx.font = font(800, 18);
        ctx.fillText(marks, x + CW - 128, yy);
      }
      ctx.fillStyle = P.text;
      ctx.font = font(700, 19);
      right(fmtStat(gd, s.stat, s.value), x + CW - 20, yy);
    });
    // Roll quality and the piece's grade for this character (general grade only without a rank).
    const fy = y + CH - 18;
    const rq = rollQuality(gd, f);
    const forChar = input.rank?.pieceRatings?.[f.id];
    const general = pieceRank(gd, f);
    const pr = forChar ? { rank: forChar.rank, text: forChar.label } : general ? { rank: general.rank, text: general.rank.toUpperCase() } : null;
    // the owner 2026-12-13 (with the desktop shell): the grade is the verdict and leads; roll quality is a quieter second line, so "86 (SSS+)"
    // is never read as one score. Grade = fit for this build; roll quality = how high the rolls landed.
    const gy = fy - 26;
    ctx.font = font(600, 16);
    ctx.fillStyle = P.faint;
    ctx.fillText(forChar ? 'Grade for this build' : 'Grade', x + 20, gy);
    if (pr) {
      ctx.font = font(800, 20);
      const gw = ctx.measureText(pr.text).width;
      ctx.fillStyle = RANK_COLORS[pr.rank] ?? P.text;
      right(pr.text, x + CW - 20, gy);
      ctx.fillRect(x + CW - 20 - gw - 10, gy - 16, 3, 18);
    } else {
      ctx.font = font(700, 18);
      ctx.fillStyle = P.faint;
      right('-', x + CW - 20, gy);
    }
    ctx.font = font(500, 14.5);
    ctx.fillStyle = P.faint;
    ctx.fillText('Roll quality', x + 20, fy);
    const rqText = rq.score !== null ? `${Math.round(rq.score)}${rq.exact ? '' : '~'}/100` : '-';
    ctx.font = font(600, 15);
    ctx.fillStyle = P.muted;
    right(rqText, x + CW - 20, fy);
  });

  return canvas.toDataURL('image/png');
}

function gameUrl(path: string | null | undefined): string | null {
  return path ? `game/${path}` : null;
}
