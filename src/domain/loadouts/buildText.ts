import type { GameData } from '../gameData';
import { SLOT_IDS, type Fragment, type SlotId } from '../types';
import { inOutText, statLabelText, statValueText, type BuildDifference, type SlotPieces } from './buildDifference';

export interface BuildTextInput {
  characterName: string;
  /** 1-based place in the results. */
  rank: number;
  /** The score as shown ("123.4"), the unit ("kit damage") and the change against the current build ("+8.2 (+6.6%)"), if any. */
  scoreText: string;
  unit: string;
  deltaText: string | null;
  /** True when the character already wears this build. */
  same: boolean;
  /** True for the "closest builds" results that miss a stat goal. */
  closest?: boolean;
  sets: { name: string; count: number }[];
  pieces: SlotPieces;
  difference: BuildDifference;
  /** Key final stats as shown on the cards, already formatted. */
  stats: { label: string; value: string }[];
  /** Stat goals met / total, or null when there are none. */
  goals: { met: number; total: number } | null;
  /** The partner the score assumes, when it is not the equipped one. */
  partnerNote?: string | null;
}

function pieceLine(gd: GameData, slot: SlotId, f: Fragment): string {
  const set = gd.setById[f.setId]?.name ?? f.setId;
  const main = `${statLabelText(gd, f.mainStat.stat)} ${statValueText(gd, f.mainStat.stat, f.mainStat.value)}`;
  const subs = f.substats.map((s) => `${statLabelText(gd, s.stat)} ${statValueText(gd, s.stat, s.value)}`).join(', ');
  return `${gd.slotById[slot]?.numeral ?? slot} ${set} +${f.level}: ${main}${subs ? ` (${subs})` : ''}`;
}

/**
 * A result as plain text for Discord (Q32): bold title, one line per piece, key stats, goals, what changes.
 * Only game-visible facts: never an id, a game uid, a note, a tag or the name of another character's wearer.
 */
export function buildAsText(gd: GameData, i: BuildTextInput): string {
  const lines: string[] = [];
  lines.push(`**${i.characterName} - build #${i.rank}**${i.closest ? ' (closest, misses a stat goal)' : ''}`);
  lines.push(`Score: ${i.scoreText} ${i.unit}${i.same ? ' (already worn)' : i.deltaText ? ` (${i.deltaText} vs current)` : ''}`);
  if (i.sets.length) lines.push(`Sets: ${i.sets.map((s) => `${s.name} ${s.count}pc`).join(', ')}`);
  if (i.partnerNote) lines.push(`Scored with: ${i.partnerNote}`);
  lines.push('');
  for (const slot of SLOT_IDS) {
    const f = i.pieces[slot];
    lines.push(f ? `- ${pieceLine(gd, slot, f)}` : `- ${gd.slotById[slot]?.numeral ?? slot}: empty`);
  }
  if (i.stats.length) {
    lines.push('');
    lines.push(`Stats: ${i.stats.map((s) => `${s.label} ${s.value}`).join(' | ')}`);
  }
  if (i.goals) lines.push(`Stat goals met: ${i.goals.met}/${i.goals.total}`);
  if (!i.same) {
    lines.push('');
    lines.push(inOutText(gd, i.difference).line);
  }
  return lines.join('\n');
}
