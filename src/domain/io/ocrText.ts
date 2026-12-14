import type { GameData } from '../gameData';
import type { RarityId, SlotId, StatId } from '../types';
import { resolveRarity, resolveSlot, resolveStat } from './names';

/**
 * Parse text that the player copied from a screenshot (e.g. Windows Snipping Tool "Text actions")
 * into a fragment draft. This is a best-effort reader: every field it fills is reported with a
 * confidence flag and the result is always shown in the editor for review before saving.
 */
export interface OcrDraft {
  slot: SlotId | null;
  setId: string | null;
  rarity: RarityId | null;
  level: number | null;
  mainStat: { stat: StatId; value: number } | null;
  substats: { stat: StatId; value: number }[];
  uncertain: string[];
  unreadLines: string[];
}

const LINE_STAT = /^(.*?)[\s:]*([+-]?\d+(?:[.,]\d+)?)\s*(%?)\s*$/;

export function parseFragmentText(gd: GameData, text: string): OcrDraft {
  const out: OcrDraft = { slot: null, setId: null, rarity: null, level: null, mainStat: null, substats: [], uncertain: [], unreadLines: [] };
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[|•·]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const stats: { stat: StatId; value: number; line: string }[] = [];
  for (const line of lines) {
    const lower = line.toLowerCase();
    // Level like "+5" or "Lv. 5"
    const lv = /(?:^|\s)\+(\d)\b|lv\.?\s*(\d)/i.exec(line);
    if (out.level === null && lv && !/%/.test(line) && line.length < 12) {
      out.level = Number(lv[1] ?? lv[2]);
      continue;
    }
    if (!out.setId) {
      const set = gd.sets.find((s) => [s.name, ...s.aliases].some((a) => a.length > 4 && lower.includes(a.toLowerCase())));
      if (set) {
        out.setId = set.id;
        continue;
      }
    }
    if (!out.rarity) {
      const r = gd.rarities.find((x) => lower.includes(x.name.toLowerCase()));
      if (r) {
        out.rarity = r.id;
        continue;
      }
    }
    if (!out.slot) {
      const word = gd.slots.find((s) => new RegExp(`\\b${s.name}\\b`, 'i').test(line));
      if (word) {
        out.slot = word.id;
        continue;
      }
      const numeral = /\b(VI|IV|V|III|II|I)\b/.exec(line);
      if (numeral && line.length <= 6) {
        out.slot = resolveSlot(gd, numeral[1]);
        continue;
      }
    }
    const m = LINE_STAT.exec(line);
    if (m && m[1]) {
      const name = `${m[1].trim()}${m[3]}`;
      let stat = resolveStat(gd, name) ?? resolveStat(gd, m[1].trim());
      if (stat && m[3] === '%' && stat.endsWith('Flat')) stat = stat.replace('Flat', 'Pct') as StatId;
      const value = Number(m[2].replace(',', '.'));
      if (stat && Number.isFinite(value)) {
        stats.push({ stat, value: Math.abs(value), line });
        continue;
      }
    }
    if (!out.rarity) {
      const r = resolveRarity(gd, line);
      if (r) {
        out.rarity = r;
        continue;
      }
    }
    out.unreadLines.push(line);
  }
  if (stats.length) {
    // The main stat is listed first on fragment panels; slots I-III have a known main stat.
    let mainIdx = 0;
    if (out.slot) {
      const allowed = gd.slotById[out.slot].mainStats;
      const idx = stats.findIndex((s) => allowed.includes(s.stat));
      if (idx >= 0) mainIdx = idx;
      else out.uncertain.push('main stat');
    } else {
      out.uncertain.push('slot');
      const inferred = gd.slots.find((s) => s.fixedMainStat && s.mainStats[0] === stats[0].stat);
      if (inferred) out.slot = inferred.id;
    }
    out.mainStat = { stat: stats[mainIdx].stat, value: stats[mainIdx].value };
    out.substats = stats.filter((_, i) => i !== mainIdx).slice(0, 4).map((s) => ({ stat: s.stat, value: s.value }));
    if (stats.length - 1 > 4) out.uncertain.push('more than 4 sub-stats were read');
  } else out.uncertain.push('no stats found');
  if (!out.setId) out.uncertain.push('set');
  if (!out.rarity) out.uncertain.push('rarity');
  if (out.level === null) out.uncertain.push('level');
  return out;
}
