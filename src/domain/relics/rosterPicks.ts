import { adviseRelics, advisorCharacter, type AdviseOptions } from './advisor';
import { allCharacterPlay } from './characterPlay';
import type { AdvisorBuilds } from './kitGain';
import { shownText } from '../gameText';
import { relicCategoryLabels, relicStatsByStar, RARITY_LABEL, SLOT_LABEL, STAT_LABEL, type RelicItem } from './relics';

/**
 * Same advice as relicPicksByPiece (advisor.ts) but by character id, so the Relics page can keep the pieces suggested for characters the player owns
 * (Q34, the owner 2026-11-27: "suggested for my roster"). Display only; it never changes the advice.
 */
export function relicPickIdsByPiece(validStatsOf: (characterId: string) => string[] | null, opts: AdviseOptions = {}, roleOf: (characterId: string) => string | null = () => null, buildOf: (characterId: string) => AdvisorBuilds | null = () => null, includeFallbacks = false): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const id of Object.keys(allCharacterPlay())) {
    const c = advisorCharacter(id, validStatsOf(id), roleOf(id), buildOf(id), !!opts.countWeakness, opts.epiphanyOf?.(id));
    if (!c) continue;
    for (const slot of adviseRelics(c, opts)) {
      // 1.7: a marked fallback is not a suggestion: the "Suggested for my roster" filter counts regular picks only.
      // `includeFallbacks` (the Suggested tab's search) also lists the marked fallbacks, so a search finds every character whose strip shows the piece.
      if (!slot.pick || (slot.pick.fallback && !includeFallbacks)) continue;
      out.set(slot.pick.item.id, [...(out.get(slot.pick.item.id) ?? []), id]);
    }
  }
  return out;
}

/** Pieces suggested for at least one owned character, in the list's order. */
export function suggestedForRoster<T extends { id: string }>(items: T[], picks: Map<string, string[]>, owned: ReadonlySet<string>): T[] {
  return items.filter((i) => (picks.get(i.id) ?? []).some((c) => owned.has(c)));
}

export interface CompareRow {
  label: string;
  a: string;
  b: string;
  /** Both sides read the same. */
  same: boolean;
}

export interface CompareMatrixRow {
  label: string;
  cells: string[];
  /** Every column reads the same. */
  same: boolean;
}

/** Most pieces the Relics compare tray holds side by side. */
export const MAX_COMPARE = 4;

/**
 * Rows for up to MAX_COMPARE pieces side by side: what each is, its stat at 5 stars and its effects (Self or Team as the page marks them).
 * The tray compares pieces of one slot only (`sameSlotOk`), so a slot row never differs inside it.
 */
export function relicCompareMatrix(items: RelicItem[]): CompareMatrixRow[] {
  // 5.0.133: where the piece is found (Chaos worlds, General or Sortie) replaces the Season and Sortie only rows.
  const found = (i: RelicItem) => relicCategoryLabels(i).join(', ');
  const five = (i: RelicItem) => {
    const s = relicStatsByStar(i.slot, i.rarity)[4] ?? relicStatsByStar(i.slot, i.rarity).at(-1)!;
    return `${STAT_LABEL[s.stat]} ${s.value}${s.exact ? '' : '*'}`;
  };
  const effects = (i: RelicItem) => i.lines.map((l) => `${l.scope === 'team' ? 'Team' : 'Self'}: ${shownText(l)}${l.condition ? ` (${l.condition})` : ''}${l.frequency ? ` · ${l.frequency}` : ''}`).join('\n');
  const rows: [string, (i: RelicItem) => string][] = [
    ['Slot', (i) => SLOT_LABEL[i.slot]],
    ['Rarity', (i) => RARITY_LABEL[i.rarity]],
    ['Found in', found],
    ['Stat at 5 stars', five],
    ['Effects', effects],
  ];
  return rows.map(([label, f]) => {
    const cells = items.map(f);
    return { label, cells, same: cells.every((c) => c === cells[0]) };
  });
}

/** Whether `next` may join the tray: the same slot as the pieces already there. */
export function sameSlotOk(current: RelicItem[], next: RelicItem): boolean {
  return current.every((i) => i.slot === next.slot);
}

/** Side-by-side rows for two pieces (kept for the two-piece callers and tests). */
export function relicCompareRows(a: RelicItem, b: RelicItem): CompareRow[] {
  return relicCompareMatrix([a, b]).map((r) => ({ label: r.label, a: r.cells[0], b: r.cells[1], same: r.same }));
}
