/**
 * "Keep upgrading?" overlay (Fragment Analysis phase 4, the owner 2026-10-25): which inventory piece the game's
 * Upgrade screen shows, and what one upgrade changed. Pure functions; the watch loop is state/upgradeWatch.ts.
 *
 * An upgrade (the owner's screenshots 171-180) raises the level by one, grows the main stat, and either adds the
 * 4th sub-stat line or adds a roll to one line. The app's copy of the piece may be several upgrades behind
 * (upgraded since the last sync), so a match allows any number of upgrades as long as nothing went down.
 */
import type { GameData } from '../gameData';
import { displayKey } from '../io/importer';
import type { Fragment, StatId } from '../types';
import type { FragmentDraft } from './rolls';

const EPS = 1e-6;

/** Rolls on a sub-stat: as recorded, else 1. */
const rollsOf = (s: { rolls?: number }) => s.rolls ?? 1;

/**
 * Could `now` be `f` after (now.level - f.level) upgrades? Same set, slot, rarity and main stat; level not
 * lower; every sub-stat of `f` still there and not smaller; at most as many new lines as upgrades; and when
 * both carry roll counts, the extra rolls add up to the upgrades.
 */
export function isUpgradeOf(gd: GameData, f: FragmentDraft, now: FragmentDraft): boolean {
  if (f.setId !== now.setId || f.slot !== now.slot || f.rarity !== now.rarity || f.mainStat.stat !== now.mainStat.stat) return false;
  const ups = now.level - f.level;
  if (ups < 0) return false;
  if (ups === 0) return displayKey(gd, f) === displayKey(gd, now);
  if (now.mainStat.value + EPS < f.mainStat.value) return false;
  for (const s of f.substats) {
    const t = now.substats.find((x) => x.stat === s.stat);
    if (!t || t.value + EPS < s.value) return false;
  }
  const added = now.substats.filter((t) => !f.substats.some((s) => s.stat === t.stat)).length;
  if (added > ups) return false;
  const known = f.substats.every((s) => s.rolls !== undefined) && now.substats.every((s) => s.rolls !== undefined);
  if (known) {
    const before = f.substats.reduce((a, s) => a + rollsOf(s), 0);
    const after = now.substats.reduce((a, s) => a + rollsOf(s), 0);
    if (after - before !== ups) return false;
  }
  return true;
}

export type PieceMatch = { piece: Fragment; upgrades: number } | { piece: null; reason: 'none' | 'several' };

/**
 * The inventory piece the Upgrade screen shows: an exact match first, else the piece it is an upgrade of with
 * the fewest upgrades in between. Several equally good candidates: no match (the app does not guess).
 * `hint` (the piece matched on the previous read) wins a tie, so a piece is followed from one upgrade to the next.
 */
export function matchUpgradePiece(gd: GameData, inventory: Fragment[], now: FragmentDraft, hint?: string | null): PieceMatch {
  const key = displayKey(gd, now);
  const exact = inventory.filter((f) => displayKey(gd, f) === key);
  if (exact.length) {
    const h = exact.find((f) => f.id === hint);
    if (h || exact.length === 1) return { piece: h ?? exact[0], upgrades: 0 };
    return { piece: null, reason: 'several' };
  }
  const cands = inventory.filter((f) => isUpgradeOf(gd, f, now)).map((f) => ({ piece: f, upgrades: now.level - f.level }));
  if (!cands.length) return { piece: null, reason: 'none' };
  const h = cands.find((c) => c.piece.id === hint);
  if (h) return h;
  const fewest = Math.min(...cands.map((c) => c.upgrades));
  const best = cands.filter((c) => c.upgrades === fewest);
  return best.length === 1 ? best[0] : { piece: null, reason: 'several' };
}

/** What changed between two reads of the same piece: the new or rolled sub-stats (for "Crit DMG +3.3%"). */
export function upgradeChanges(gd: GameData, before: FragmentDraft, after: FragmentDraft): { stat: StatId; delta: number; added: boolean }[] {
  const out: { stat: StatId; delta: number; added: boolean }[] = [];
  for (const t of after.substats) {
    const s = before.substats.find((x) => x.stat === t.stat);
    if (!s) out.push({ stat: t.stat, delta: t.value, added: true });
    else if (t.value - s.value > EPS) {
      const d = gd.statById[t.stat]?.decimals ?? 1;
      out.push({ stat: t.stat, delta: Math.round((t.value - s.value) * 10 ** d) / 10 ** d, added: false });
    }
  }
  return out;
}

/** The patch that brings the app's copy of a piece up to what the game shows (level, main stat, sub-stats). */
export function upgradePatch(now: FragmentDraft): Pick<Fragment, 'level' | 'mainStat' | 'substats'> {
  return { level: now.level, mainStat: { ...now.mainStat }, substats: now.substats.map((s) => ({ ...s })) };
}

/**
 * Next-roll ranges beside each sub-stat line (the owner, 2026-12-05): if the next upgrade rolls on line i, the new total is
 * `value + min` to `value + max` of that stat's roll for the piece's rarity. One entry per line in `draft.substats`; null
 * (nothing shown) unless the Upgrade screen shows 4 lines on a piece below max level (before that the next upgrade adds a
 * new line instead of rolling an existing one) and the stat has a roll table.
 */
export function nextRollRanges(gd: GameData, draft: FragmentDraft, screen: 'upgrade' | 'max' | 'panel' | null): (string | null)[] {
  const none = draft.substats.map(() => null);
  const maxLevel = gd.rarityById[draft.rarity]?.maxLevel;
  if (screen !== 'upgrade' || draft.substats.length !== 4 || maxLevel === undefined || draft.level >= maxLevel) return none;
  return draft.substats.map((s) => {
    const roll = gd.substatRolls[s.stat]?.[draft.rarity];
    if (!roll) return null;
    const decimals = roll.step > 0 && roll.step < 1 ? Math.min(3, Math.ceil(-Math.log10(roll.step) - 1e-9)) : 0;
    const f = 10 ** decimals;
    const text = (v: number) => (Math.round(v * f) / f).toFixed(decimals);
    const unit = gd.statById[s.stat]?.percent ? '%' : '';
    return `→ ${text(s.value + roll.min)}–${text(s.value + roll.max)}${unit}`;
  });
}

/** The reference rectangle (2560x1440) of the four line rows beside the Upgrade pop-up. */
export const LINES_REF = { left: 2165, top: 475, width: 380, height: 289 };

/** Where the lines window goes, in physical screen pixels: the reference rectangle scaled into the game's client area with the reader's rounding. */
export function linesRect(client: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const sx = client.width / 2560;
  const sy = client.height / 1440;
  const x = Math.round(LINES_REF.left * sx);
  const y = Math.round(LINES_REF.top * sy);
  const width = Math.min(Math.round(LINES_REF.width * sx), client.width - x);
  const height = Math.min(Math.round(LINES_REF.height * sy), client.height - y);
  return { x: client.x + x, y: client.y + y, width, height };
}
