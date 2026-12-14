import keywordsJson from '@data/game/relic-keywords.json';

/**
 * The game's own description of the keywords in relic texts and what each status a piece applies does (5.0.129, the owner: "explain unique relic
 * effects and show if it changes damage results"). Built by import_relics.py from the game's tooltips with the status rows' numbers filled in.
 */
export interface KeywordInfo {
  name: string;
  text: string;
  /** The game's current wording when it differs from `text` (the owner, 2026-12-01); shown on screen. */
  gameText?: string;
  /** The status id when the keyword is a status (Punishment, Vulnerable...). */
  status: string | null;
}

export interface StatusPart {
  /** Card % (200 = 200% of Attack, or of the Defense-Based term when def). */
  value: number;
  fixed: boolean;
  def: boolean;
  extra: boolean;
  dot: boolean;
  noCrit: boolean;
}

export interface StatusInfo {
  name: string;
  text: string;
  gameText?: string;
  /** The damage the status deals when it triggers. */
  parts: StatusPart[];
  /** Vulnerable: the enemy takes +N% damage. */
  damageTaken?: number;
  /** Morale: +N% Damage Amount per stack. */
  damageAmountPerStack?: number;
  /** Counter Surge: raises another status's damage by value% per stack. */
  boosts?: { status: string; value: number };
}

const doc = keywordsJson as unknown as { keywords: Record<string, KeywordInfo>; statuses: Record<string, StatusInfo> };

export const keywordInfo = (keyword: string): KeywordInfo | undefined => doc.keywords[keyword.toLowerCase()];
export const statusInfo = (id: string): StatusInfo | undefined => doc.statuses[id];
/** Every keyword the game describes (5.0.131: card texts in the Cards tab can use any of them). */
export const allKeywords = (): string[] => Object.keys(doc.keywords);

// Compiled once per keyword (review 5.0.131: the Cards tab matches about 60 keywords on every card).
const PATTERN = new Map<string, RegExp>();
const patternOf = (k: string) => {
  let re = PATTERN.get(k);
  if (!re) {
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Short keywords ("AP") match the whole word only, so "apply" never lights up.
    re = new RegExp(k.length <= 3 ? `\\b${esc(k)}\\b` : `\\b${esc(k.replace(/(ed|e)$/i, ''))}\\w*`, 'i');
    PATTERN.set(k, re);
  }
  return re;
};

/**
 * A line's text split into plain parts and keyword parts (the first match of each keyword the line lists, in any word form:
 * "Exhausted" for exhaust, "activated" for activate). Keywords without a game description stay plain.
 */
export function keywordParts(text: string, keywords: readonly string[] | undefined, skip: readonly string[] = []): { text: string; info?: KeywordInfo }[] {
  const found: { start: number; end: number; info: KeywordInfo }[] = [];
  // 5.0.139: spans of created card names ("Shield Blast") never carry a keyword tip.
  const skipped = skip.map((n) => text.indexOf(n)).map((i, j) => (i < 0 ? null : { start: i, end: i + skip[j].length })).filter((s): s is { start: number; end: number } => !!s);
  for (const k of [...(keywords ?? [])].sort((a, b) => b.length - a.length)) {
    const info = keywordInfo(k);
    if (!info) continue;
    let hit: { start: number; end: number } | null = null;
    if (!skipped.length) {
      // No created card names to step around: the first match of the cached pattern is the hit (no new RegExp per call).
      const m = patternOf(k).exec(text);
      if (m) hit = { start: m.index, end: m.index + m[0].length };
    } else {
      const re = new RegExp(patternOf(k).source, 'gi');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const s = { start: m.index, end: m.index + m[0].length };
        if (!skipped.some((x) => s.start < x.end && s.end > x.start)) { hit = s; break; }
        if (m[0].length === 0) re.lastIndex++;
      }
    }
    if (!hit) continue;
    const { start, end } = hit;
    if (found.some((f) => start < f.end && end > f.start)) continue;
    found.push({ start, end, info });
  }
  found.sort((a, b) => a.start - b.start);
  const out: { text: string; info?: KeywordInfo }[] = [];
  let at = 0;
  for (const f of found) {
    if (f.start > at) out.push({ text: text.slice(at, f.start) });
    out.push({ text: text.slice(f.start, f.end), info: f.info });
    at = f.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
