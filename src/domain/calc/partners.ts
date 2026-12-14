import type { GameData } from '../gameData';
import type { CharacterState, PartnerDef, PartnerInstance, PartnerStats } from '../types';

/**
 * Partner card stats:
 *  - with the game's own tables (game-tables.json, every partner since October 2026): exact,
 *    start + level table[level] + ascension table[ascend];
 *  - otherwise (hub-czn data): floor(levelStatsL60 x level / 60) + fixedStats + ascension bonus,
 *    a linear estimate below level 60, with +1 ATK, +1 DEF, +5 HP (or +6 HP) per ascension;
 *  - % stats from statBonuses at the card's limit break (E0-E4).
 * Conditional passive effects ("+X% damage when ...") are shown as text and are NOT scored.
 */
/** Value at a limit break; unknown (null) entries fall back to the nearest known lower limit break. */
export function atLimitBreak(values: (number | null)[], lb: number): { value: number; known: boolean } {
  for (let i = lb; i >= 0; i--) {
    const v = values[i];
    if (v !== null && v !== undefined) return { value: v, known: i === lb };
  }
  return { value: 0, known: false };
}

export function partnerCardStats(def: PartnerDef, inst: Pick<PartnerInstance, 'level' | 'ascend' | 'limitBreak' | 'statOverride'>): { stats: PartnerStats; estimate: boolean; missingFlat: boolean; unknownLimitBreak: boolean } {
  // The player's own reading of the card wins over the game data.
  if (inst.statOverride) return { stats: { name: def.name, ...inst.statOverride, critRate: 0, critDmg: 0 }, estimate: false, missingFlat: false, unknownLimitBreak: false };
  // Exact card stats from the game's level and ascension tables, when present.
  if (def.growth) {
    const g = def.growth;
    const L = Math.max(1, Math.min(g.level.length - 1, inst.level));
    const A = Math.max(0, Math.min(g.ascend.length - 1, inst.ascend));
    const flat = (k: 0 | 1 | 2) => Math.round(g.start[k] + g.level[L][k] + g.ascend[A][k]);
    const lbG = Math.max(0, Math.min(4, inst.limitBreak));
    let unknown = false;
    const pctG = (stat: 'atkPct' | 'defPct' | 'hpPct') => {
      const b = def.statBonuses.find((x) => x.stat === stat);
      if (!b) return 0;
      const r = atLimitBreak(b.byLimitBreak, lbG);
      if (!r.known) unknown = true;
      return r.value;
    };
    const stats = { name: def.name, atk: flat(0), def: flat(1), hp: flat(2), atkPct: pctG('atkPct'), defPct: pctG('defPct'), hpPct: pctG('hpPct'), critRate: 0, critDmg: 0 };
    return { stats, estimate: unknown, missingFlat: false, unknownLimitBreak: unknown };
  }
  const level = Math.max(1, Math.min(60, inst.level));
  const asc = Math.max(0, Math.min(5, inst.ascend));
  const lb = Math.max(0, Math.min(4, inst.limitBreak));
  const scaled = def.levelStatsL60;
  const flat = (k: 'atk' | 'def' | 'hp') => (scaled ? Math.floor((scaled[k] * level) / 60) : 0) + def.fixedStats[k];
  const ascAtk = def.ascendHpOnly ? 0 : asc;
  const ascHp = def.ascendHpOnly ? asc * 6 : asc * 5;
  let unknownLimitBreak = false;
  const pct = (stat: 'atkPct' | 'defPct' | 'hpPct') => {
    const b = def.statBonuses.find((x) => x.stat === stat);
    if (!b) return 0;
    const r = atLimitBreak(b.byLimitBreak, lb);
    if (!r.known) unknownLimitBreak = true;
    return r.value;
  };
  return {
    stats: {
      name: def.name,
      atk: flat('atk') + ascAtk,
      def: flat('def') + ascAtk,
      hp: flat('hp') + ascHp,
      atkPct: pct('atkPct'),
      defPct: pct('defPct'),
      hpPct: pct('hpPct'),
      critRate: 0,
      critDmg: 0,
    },
    estimate: level < 60 || !scaled || unknownLimitBreak,
    missingFlat: !scaled,
    unknownLimitBreak,
  };
}

/** Passive text with the values for this limit break filled in. */
export function partnerPassiveText(def: PartnerDef, limitBreak: number): string {
  const lb = Math.max(0, Math.min(4, limitBreak));
  // The game's own wording for this Ego level, when the game tables have it.
  if (def.passiveText?.[lb]) return def.passiveText[lb];
  return def.passive.template.replace(/\{([^}]+)\}/g, (m, key: string) => {
    const vals = def.passive.values[key];
    if (!vals) return m;
    const r = atLimitBreak(vals, lb);
    const s = String(Number.isInteger(r.value) ? r.value : Math.round(r.value * 10) / 10);
    return r.known ? s : `${s}?`;
  });
}

export interface ResolvedPartner {
  mode: 'collection' | 'manual' | 'none';
  stats: PartnerStats;
  def: PartnerDef | null;
  instance: PartnerInstance | null;
  estimate: boolean;
  notes: string[];
}

const NO_PARTNER_STATS: PartnerStats = { name: '', atk: 0, def: 0, hp: 0, atkPct: 0, defPct: 0, hpPct: 0, critRate: 0, critDmg: 0 };

/** Whether the character has manual partner stats (used when no partner card is equipped). */
export const hasManualPartnerStats = (p: PartnerStats) => !!(p.name || p.atk || p.def || p.hp || p.atkPct || p.defPct || p.hpPct || p.critRate || p.critDmg);
const hasManual = hasManualPartnerStats;

/**
 * The character state to calculate with for a partner choice, never written back (review 5.0.98 F1):
 * undefined keeps the saved setup (the equipped card, else the manual stats); null calculates without any
 * partner, neither a card nor the manual stats (the saved manual stats stay untouched); an instance id
 * calculates as if that owned card were equipped.
 */
export function withPartnerChoice(st: CharacterState, choice: string | null | undefined): CharacterState {
  if (choice === undefined) return st;
  if (choice === null) return { ...st, partnerInstanceId: null, partner: { ...NO_PARTNER_STATS } };
  return { ...st, partnerInstanceId: choice };
}

/** The partner stats a character's calculations use. */
export function resolvePartner(gd: GameData, st: CharacterState, partners: PartnerInstance[] | undefined): ResolvedPartner {
  const inst = st.partnerInstanceId ? partners?.find((p) => p.id === st.partnerInstanceId) ?? null : null;
  const def = inst ? gd.partnerById[inst.partnerId] ?? null : null;
  if (inst && def) {
    const r = partnerCardStats(def, inst);
    const notes: string[] = [];
    if (inst.statOverride) notes.push('Stats entered by you (Edit stats).');
    else if (r.missingFlat) notes.push(`${def.name}'s flat ATK/DEF/HP are not in the game data; only the % bonus is counted.`);
    if (r.unknownLimitBreak) notes.push(`${def.name}'s values at Ego Manifestation E${inst.limitBreak} are not known yet; the nearest known lower level is used (marked "?").`);
    notes.push(
      gd.partnerConditionals?.[def.id]?.length
        ? 'Its combat-only Crit bonus counts in scores at how often it applies (Optimizer → Combat-only bonuses); other conditional effects are described but not included in the numbers.'
        : 'Conditional passive effects are described but not included in the numbers.',
    );
    return { mode: 'collection', stats: r.stats, def, instance: inst, estimate: r.estimate, notes };
  }
  if (hasManual(st.partner)) return { mode: 'manual', stats: { ...st.partner }, def: null, instance: null, estimate: false, notes: ['Manual partner stats.'] };
  return { mode: 'none', stats: { ...NO_PARTNER_STATS }, def: null, instance: null, estimate: false, notes: [] };
}

/** Characters (other than `exceptCharacterId`) that have this partner instance equipped. */
export function partnerHolders(characters: Record<string, CharacterState>, instanceId: string, exceptCharacterId?: string): string[] {
  return Object.values(characters)
    .filter((c) => c.partnerInstanceId === instanceId && c.characterId !== exceptCharacterId)
    .map((c) => c.characterId);
}

/** The same partner from the same source listed twice shows once. */
function dedupeRecs<T extends { partnerId: string; source: string }>(recs: T[]): T[] {
  const seen = new Set<string>();
  return recs.filter((r) => {
    const k = `${r.source}|${r.partnerId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** One chip per partner: a partner that is both ranked and a class pick (or listed by two sources) shows once, carrying every note. */
export function mergeRecChips<T extends { partnerId: string; source: string; kind: string; rank?: number; note: string }>(
  recs: T[],
  sourceLabel: Record<string, string> = {},
): { partnerId: string; label: string; title: string }[] {
  const out = new Map<string, { partnerId: string; parts: string[]; titles: string[] }>();
  for (const r of recs) {
    const e = out.get(r.partnerId) ?? { partnerId: r.partnerId, parts: [], titles: [] };
    const src = sourceLabel[r.source];
    const kind = r.kind === 'signature' ? 'signature' : r.kind === 'ranked' ? `#${r.rank}` : 'class pick';
    // Each guide keeps its own rank ("Prydwen #2 · Sproot #2"); a repeat inside the same guide is dropped.
    const part = [src, kind].filter(Boolean).join(' ');
    if (part && !e.parts.includes(part)) e.parts.push(part);
    const title = src ? `${src}: ${r.note}` : r.note;
    if (!e.titles.includes(title)) e.titles.push(title);
    out.set(r.partnerId, e);
  }
  return [...out.values()].map((e) => ({ partnerId: e.partnerId, label: e.parts.join(' · '), title: e.titles.join(' | ') }));
}

/** At most six chips, Prydwen's first; room is kept for up to two of Sproot's so the cross-check is never cut off (the owner, 2026-11-20). */
export function shownRecs<T extends { partnerId: string; source: string }>(recs: T[]): T[] {
  const list = dedupeRecs(recs);
  const prydwen = list.filter((r) => r.source === 'prydwen-character-pages');
  const rest = list.filter((r) => r.source !== 'prydwen-character-pages').slice(0, 2);
  return [...prydwen.slice(0, 6 - rest.length), ...rest];
}
