/**
 * 5.0.133 calmer look: the one-line form of a stat goal's note in the Optimizer, the first sentence after the
 * "Potential 7 stat goal (...)." label (the whole note stays behind an info tip). Very high upper limits say so.
 */
export function shortGoalNote(note: string): string {
  const rest = note.replace(/^(Potential 7 stat goal|Prydwen stat goal)( \([^)]*\))?\.\s*/, '');
  const first = /^[^"]*?\.(\s|$)/.exec(rest)?.[0]?.trim() ?? rest;
  const short = first.length > 90 ? `${first.slice(0, 88)}…` : first;
  return /very high/i.test(rest) ? `${short} Very high: few builds reach it.` : short;
}
