import type { GameData } from '../gameData';
import { SLOT_IDS, type Fragment, type SlotId, type StatId } from '../types';

/**
 * What changes between the build a character wears and a proposed build, piece by piece (Q30/Q32/Q38).
 * Shared by the "In: ... Out: ..." line, the "Copy as text" formatter and the "will click" line, so they always agree.
 * A slot counts as changed when the piece differs by id; an empty proposed slot means the current piece comes out.
 */
export type SlotPieces = Partial<Record<SlotId, Fragment | null | undefined>>;

export interface SlotSwap {
  slot: SlotId;
  /** The piece that goes on (null: the slot ends up empty). */
  in: Fragment | null;
  /** The piece that comes off (null: the slot was empty). */
  out: Fragment | null;
}

export interface BuildDifference {
  swaps: SlotSwap[];
  /** True when nothing changes. */
  same: boolean;
}

export function buildDifference(current: SlotPieces, proposed: SlotPieces): BuildDifference {
  const swaps: SlotSwap[] = [];
  for (const slot of SLOT_IDS) {
    const cur = current[slot] ?? null;
    const next = proposed[slot] ?? null;
    if ((cur?.id ?? null) === (next?.id ?? null)) continue;
    swaps.push({ slot, in: next, out: cur });
  }
  return { swaps, same: swaps.length === 0 };
}

/** A stat value as the game shows it: one decimal and % for percent stats, whole numbers otherwise. */
export function statValueText(gd: GameData, stat: StatId, v: number): string {
  const def = gd.statById[stat];
  if (!def) return String(v);
  if (def.percent) return `${v.toFixed(1)}%`;
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
}

export function statLabelText(gd: GameData, stat: StatId): string {
  return gd.statById[stat]?.label ?? String(stat);
}

/** "Black Wing IV (+5, Crit Chance 24.5%)": enough to find the piece in the game list; never an id. */
export function pieceText(gd: GameData, f: Fragment): string {
  const set = gd.setById[f.setId]?.name ?? f.setId;
  const slot = gd.slotById[f.slot]?.numeral ?? f.slot;
  return `${set} ${slot} (+${f.level}, ${statLabelText(gd, f.mainStat.stat)} ${statValueText(gd, f.mainStat.stat, f.mainStat.value)})`;
}

export interface InOutText {
  in: string;
  out: string;
  /** "In: ... Out: ..." in one line, or "No change" when nothing differs. */
  line: string;
}

export function inOutText(gd: GameData, diff: BuildDifference): InOutText {
  if (diff.same) return { in: '', out: '', line: 'No change: already worn.' };
  const list = (pick: (s: SlotSwap) => Fragment | null) => {
    const names = diff.swaps.map(pick).filter((f): f is Fragment => !!f).map((f) => pieceText(gd, f));
    return names.length ? names.join('; ') : 'nothing';
  };
  const inText = list((s) => s.in);
  const outText = list((s) => s.out);
  return { in: inText, out: outText, line: `In: ${inText}. Out: ${outText}.` };
}

/**
 * One line before "Equip in game": what the helper will click for this build. The wording follows the helper's own
 * consent text: the game's filter (Reset, then the build's sets, Apply), each slot of the build, the pieces in the list,
 * Equip or Change on the ones not worn yet, and the game's swap confirmation. Nothing is added that the helper does not do.
 */
export function equipClickLine(gd: GameData, proposed: SlotPieces, diff: BuildDifference): string {
  const pieces = SLOT_IDS.filter((s) => proposed[s]);
  if (pieces.length === 0) return 'Equip in game would click nothing: this build has no pieces.';
  if (diff.same) return 'Equip in game has nothing to change: every piece of this build is already worn.';
  const slots = pieces.map((s) => gd.slotById[s]?.numeral ?? s).join(', ');
  const sets = [...new Set(pieces.map((s) => gd.setById[proposed[s]!.setId]?.name ?? proposed[s]!.setId))];
  const change = diff.swaps.filter((s) => s.in).length;
  return `Equip in game will click: the game's filter (Reset, then ${sets.join(', ')}, Apply), slots ${slots} and the matching pieces in the list, Equip or Change on ${change} of them, and the game's swap confirmation. It never clicks Remove, Dismantle, Craft or Upgrade.`;
}
