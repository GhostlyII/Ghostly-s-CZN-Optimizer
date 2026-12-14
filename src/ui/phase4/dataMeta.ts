import type { GameData } from '../../domain/gameData';
import { isRelicListed, relicData } from '../../domain/relics/relics';

export type DataTab = 'characters' | 'sets' | 'relics' | 'partners';

export interface DataHit {
  kind: 'Character' | 'Set' | 'Relic' | 'Partner';
  id: string;
  name: string;
  tab: DataTab;
}

/** GD7: one search over the data tabs (characters, sets, relics, partners). */
export function searchGameData(gd: Pick<GameData, 'characters' | 'sets' | 'partners'>, q: string, limit = 30): DataHit[] {
  const k = q.trim().toLowerCase();
  if (k.length < 2) return [];
  const hits: DataHit[] = [];
  for (const c of gd.characters) if (c.name.toLowerCase().includes(k)) hits.push({ kind: 'Character', id: c.id, name: c.name, tab: 'characters' });
  for (const s of gd.sets) if (s.name.toLowerCase().includes(k)) hits.push({ kind: 'Set', id: s.id, name: s.name, tab: 'sets' });
  for (const p of gd.partners) if (p.name.toLowerCase().includes(k)) hits.push({ kind: 'Partner', id: p.id, name: p.name, tab: 'partners' });
  for (const r of relicData.items) if (isRelicListed(r) && r.name.toLowerCase().includes(k)) hits.push({ kind: 'Relic', id: r.id, name: r.name, tab: 'relics' });
  return hits.slice(0, limit);
}

/** RFC 4180 style CSV text (GD12). */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const t = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function charactersCsv(gd: Pick<GameData, 'characters'>): string {
  return toCsv([
    ['id', 'name', 'rarity', 'class', 'attribute', 'faction', 'atk', 'def', 'hp'],
    ...gd.characters.map((c) => [c.id, c.name, c.rarity, c.class, c.attribute, c.faction, c.baseStats?.atk, c.baseStats?.def, c.baseStats?.hp]),
  ]);
}

export function setsCsv(gd: Pick<GameData, 'sets'>): string {
  return toCsv([['id', 'name', 'pieces', 'confidence', 'effect'], ...gd.sets.map((s) => [s.id, s.name, s.pieces, s.confidence, s.effectText.replace(/\s+/g, ' ')])]);
}

export function relicsCsv(): string {
  return toCsv([['id', 'name', 'slot', 'rarity', 'sortie only', 'joint operation only'], ...relicData.items.filter(isRelicListed).map((r) => [r.id, r.name, r.slot, r.rarity, r.sortieOnly ? 'yes' : 'no', r.jointOnly ? 'yes' : 'no'])]);
}

/** GD4: how sure each known gap is. "Assumed" and "Unknown" are the app's own wording from its limitations list. */
export type Certainty = 'Confirmed' | 'Assumed' | 'Unknown';

/** A very small Markdown reader (GD11): headings, bullet lines and paragraphs only. */
export type DocBlock = { kind: 'h'; level: number; text: string } | { kind: 'li'; text: string } | { kind: 'p'; text: string };
export function parseDoc(md: string): DocBlock[] {
  const out: DocBlock[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'p', text: para.join(' ') });
    para = [];
  };
  for (const raw of md.split(/\r?\n/)) {
    // Links print as their text only: [LIMITATIONS.md](LIMITATIONS.md) -> LIMITATIONS.md.
    const line = raw.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trimEnd();
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const li = /^\s*[-*]\s+(.*)$/.exec(line);
    if (h) { flush(); out.push({ kind: 'h', level: h[1].length, text: h[2] }); }
    else if (li) { flush(); out.push({ kind: 'li', text: li[1] }); }
    else if (!line.trim()) flush();
    else para.push(line.trim());
  }
  flush();
  return out;
}

const SEEN_KEY = 'czno.gameData.seenVersion';
/** GD10: remembers (per PC) which data version was last looked at, and says what that was. */
export function dataVersionSeen(current: string, storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): { previous: string | null; changed: boolean } {
  let previous: string | null = null;
  try {
    previous = storage?.getItem(SEEN_KEY) ?? null;
    storage?.setItem(SEEN_KEY, current);
  } catch {
    /* kept for this session only */
  }
  return { previous, changed: previous !== null && previous !== current };
}
