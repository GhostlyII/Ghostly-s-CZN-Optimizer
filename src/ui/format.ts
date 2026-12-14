import type { GameData } from '../domain/gameData';
import type { FinalStatId, StatId } from '../domain/types';

export const FINAL_LABEL: Record<FinalStatId, string> = {
  atk: 'ATK',
  def: 'DEF',
  hp: 'HP',
  critRate: 'Crit Chance',
  critDmg: 'Crit DMG',
  egoRecovery: 'Ego Recovery',
  extraDmg: 'Extra DMG%',
  dotDmg: 'DoT DMG%',
  passionDmg: 'Passion DMG%',
  orderDmg: 'Order DMG%',
  justiceDmg: 'Justice DMG%',
  voidDmg: 'Void DMG%',
  instinctDmg: 'Instinct DMG%',
};

export const FINAL_IS_PCT: Record<FinalStatId, boolean> = {
  atk: false,
  def: false,
  hp: false,
  critRate: true,
  critDmg: true,
  egoRecovery: false,
  extraDmg: true,
  dotDmg: true,
  passionDmg: true,
  orderDmg: true,
  justiceDmg: true,
  voidDmg: true,
  instinctDmg: true,
};

const trim = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);

export function fmtNum(v: number, decimals = 1): string {
  if (!Number.isFinite(v)) return '-';
  return trim(v.toFixed(decimals));
}

/** Value of a fragment stat as shown in game (whole numbers for flat stats, one decimal + % otherwise). */
export function fmtStat(gd: GameData, stat: StatId, v: number): string {
  const def = gd.statById[stat];
  if (!def) return String(v);
  return def.percent ? `${v.toFixed(1)}%` : fmtNum(v, Number.isInteger(v) ? 0 : 1);
}

export function fmtFinal(stat: FinalStatId, v: number, precise = false): string {
  if (!Number.isFinite(v)) return '-';
  if (FINAL_IS_PCT[stat]) return `${v.toFixed(1)}%`;
  return precise ? v.toFixed(1) : Math.round(v).toLocaleString();
}

export function fmtDiff(stat: FinalStatId, d: number): string {
  if (Math.abs(d) < 1e-9) return '±0';
  const sign = d > 0 ? '+' : '−';
  const a = Math.abs(d);
  return FINAL_IS_PCT[stat] ? `${sign}${a.toFixed(1)} pts` : `${sign}${a < 10 ? a.toFixed(1) : Math.round(a).toLocaleString()}`;
}

export function fmtScore(v: number, unit: string): string {
  if (!Number.isFinite(v)) return '-';
  if (unit.startsWith('x of')) return `${v.toFixed(3)}x`;
  if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString();
  return v.toFixed(Math.abs(v) >= 100 ? 1 : 2);
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const days = Math.round(s / 86400);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * The note under Settings > Backups (the owner, 2026-11-20): when the newest backup of any kind was made, and that automatic
 * backups sit on this same drive, so a copy kept somewhere else is the only protection against losing the disk.
 */
export function backupSafetyNote(backups: { createdAt: string }[]): string {
  const newest = backups.map((b) => b.createdAt).sort().at(-1);
  const when = newest ? `Newest backup: ${fmtAgo(newest)}.` : 'No backup has been made yet.';
  return `${when} Backups are saved on this same drive, so a disk failure would take them too: use Import / Export > Full backup to keep a copy somewhere else, such as a USB drive or a cloud folder.`;
}

export function plural(n: number, word: string, pl = `${word}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? word : pl}`;
}

/** Stable colour for a set sigil derived from its id. */
export function setColor(setId: string): string {
  let h = 0;
  for (let i = 0; i < setId.length; i++) h = (h * 31 + setId.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 55% 42%)`;
}

export function setInitials(name: string): string {
  const words = name.replace(/'s\b/g, '').split(/\s+/).filter((w) => !['of', 'the', 'and', 'a', 'to'].includes(w.toLowerCase()));
  return (words.length >= 2 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}

/**
 * Every build or piece grade percentage the UI shows (game round C8, the owner 2026-12-05): two decimals, cut off toward zero, never rounded up, so
 * 112.999 reads "112.99%" and is never "113%" before it reaches the 113 threshold. Thresholds ("SSS at 113%") keep their own text.
 */
export function fmtGradePct(percent: number): string {
  const v = Number.isFinite(percent) ? percent : 0;
  // A tiny nudge so a value stored as 99.28999999999999 still reads 99.29 (a float artefact, not a real fraction).
  const cut = Math.trunc(v * 100 + (v >= 0 ? 1e-7 : -1e-7)) / 100;
  return `${cut.toFixed(2)}%`;
}
