import type { GameData } from '../gameData';
import type { Fragment, PartnerInstance, RarityId, SaveDataEntry, SlotId, StatId } from '../types';

/**
 * Reader for JSON files exported by hub-czn (github.com/sostenesfreitas/hub-czn, MIT), e.g. its
 * "memory_fragments_<date>.json" snapshots: { capture_time, inventory: { piece_items: [...] },
 * characters: { characters: [...], user } }. Field meanings follow hub-czn's own parser
 * (models/memory_fragment.py, optimizer.py): every piece has a unique numeric `id`, a `res_id`
 * whose digits encode slot (3rd digit), rarity (4th) and set (rest), and a `stat_list` with one
 * entry per roll (slot 0 + type 0 = main stat; other slots = sub-stats, one entry per roll).
 */

const STAT_CODES: Record<string, StatId> = {
  S_ATK_INC_ADD_OUT: 'atkFlat',
  S_ATK_INC_RATE_OUT: 'atkPct',
  S_DEF_INC_ADD_OUT: 'defFlat',
  S_DEF_INC_RATE_OUT: 'defPct',
  S_HP_INC_ADD_OUT: 'hpFlat',
  S_HP_INC_RATE_OUT: 'hpPct',
  S_CRI_INC_ADD: 'critRate',
  S_CRI_DMG_RATE_INC_ADD: 'critDmg',
  S_CHARGING_POWER_INC_ADD: 'egoRecovery',
  S_ADDI_ATK_DMG_RATE_INC_ADD: 'extraDmg',
  S_DOT_ATK_DMG_RATE_INC_ADD: 'dotDmg',
  S_RED_DMG_RATE_INC_ADD: 'passionDmg',
  S_GREEN_DMG_RATE_INC_ADD: 'orderDmg',
  S_BLUE_DMG_RATE_INC_ADD: 'justiceDmg',
  S_PURPLE_DMG_RATE_INC_ADD: 'voidDmg',
  S_ORANGE_DMG_RATE_INC_ADD: 'instinctDmg',
};
const SLOTS: Record<number, SlotId> = { 1: 'shock', 2: 'suppression', 3: 'denial', 4: 'ideal', 5: 'desire', 6: 'imagination' };
const RARITIES: Record<number, RarityId> = { 2: 'uncommon', 3: 'rare', 4: 'legendary' };

/** hub-czn's experience tables (empirical): levels derived from experience are estimates. */
const CHARACTER_EXP: [number, number][] = [[0, 1], [100, 2], [500, 5], [2000, 10], [8000, 15], [20000, 20], [40000, 25], [70000, 30], [100000, 35], [144000, 40], [200000, 45], [300000, 50], [481000, 55], [720000, 60]];
const PARTNER_EXP: [number, number][] = [[0, 1], [100, 2], [1000, 5], [4000, 10], [12000, 15], [20000, 20], [28000, 25], [36300, 30], [70000, 35], [110000, 40], [145000, 45], [181000, 50], [251000, 55], [360000, 60]];

/** The level a card's total EXP reaches, from the game's exact table (index = level); 60 at most. */
export function levelFromExactExp(exp: number, totals: number[], max = 60): number {
  let level = 1;
  for (let l = 2; l < totals.length && l <= max; l++) if (exp >= totals[l]) level = l;
  return level;
}

/** Fallback when the game's table is missing: an estimate between known points. */
export function levelFromExp(exp: number, table: [number, number][]): number {
  if (!(exp > 0)) return 1;
  let [prevExp, prevLvl] = table[0];
  for (const [minExp, lvl] of table) {
    if (exp < minExp) return prevLvl + Math.floor(((exp - prevExp) / (minExp - prevExp)) * (lvl - prevLvl));
    [prevExp, prevLvl] = [minExp, lvl];
  }
  return 60;
}

export interface HubCznParse {
  captureTime: string | null;
  fragments: { fragment: Fragment | null; errors: string[]; warnings: string[] }[];
  partners: PartnerInstance[];
  /** characterId -> partner gameUid */
  partnerAssignments: Record<string, string>;
  ownedCharacters: string[];
  /**
   * Per owned character: Ego level (the game's limit_break, E0-E6), level from experience, when it was obtained,
   * and (from account data that has them) the Affinity level and each Potential node's level.
   */
  characterProgress: Record<string, CharacterProgress>;
  /** 5.0.133: Save Data per character (account sync snapshots that carry it); undefined when the file has none. */
  saveData?: Record<string, SaveDataEntry[]>;
  /** True when the snapshot holds every save (read from the login data), so characters missing from it have none. */
  saveDataComplete?: boolean;
  messages: string[];
}

/**
 * Save Data from an account sync snapshot (5.0.133): { saves: [{ id, char_res_id, name, point, bookmark_slot, lock, equip_datas }],
 * slots: { char_res_id: { slot: save id } } }. Saves of unknown characters are left out.
 */
export function parseSaveData(gd: GameData, block: unknown): Record<string, SaveDataEntry[]> | undefined {
  if (!block || typeof block !== 'object') return undefined;
  const b = block as Raw;
  if (!Array.isArray(b.saves)) return undefined;
  const slots = (b.slots && typeof b.slots === 'object' ? b.slots : {}) as Record<string, unknown>;
  const out: Record<string, SaveDataEntry[]> = {};
  for (const s of b.saves as unknown[]) {
    if (!s || typeof s !== 'object') continue;
    const r = s as Raw;
    const ch = gd.characterByGameId[num(r.char_res_id)];
    if (!ch || r.id === undefined || r.id === null) continue;
    const id = String(r.id);
    const charSlots = (slots[String(r.char_res_id)] ?? {}) as Record<string, unknown>;
    const relics = (Array.isArray(r.equip_datas) ? (r.equip_datas as unknown[]) : [])
      .filter((e): e is Raw => !!e && typeof e === 'object' && typeof (e as Raw).res_id === 'string')
      .map((e) => ({ id: e.res_id as string, star: Math.max(1, Math.min(5, Math.round(num(e.star_grade, 5)))) }))
      .slice(0, 10);
    (out[ch.id] ??= []).push({
      id,
      name: typeof r.name === 'string' ? r.name.slice(0, 200) : '',
      score: num(r.point),
      favorite: Math.max(0, Math.min(9, Math.round(num(r.bookmark_slot)))),
      locked: r.lock === true,
      relics,
      slots: Object.entries(charSlots).filter(([, v]) => String(v) === id).map(([k]) => num(k)).filter((n) => n > 0).sort((a, c) => a - c),
    });
  }
  return out;
}

type Raw = Record<string, unknown>;
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

export interface CharacterProgress {
  ego: number;
  level: number | null;
  ownedAt: string | null;
  /** Affinity level and its ATK/DEF/HP bonus from the game's tables. */
  affinityLevel?: number;
  affection?: { atk: number; def: number; hp: number };
  potentialLevels?: Record<string, number>;
  /** Promotion step (the game's ascend) and whether Protos Synchronization is on (synchro_time set). */
  promotion?: number;
  synchronized?: boolean;
}

/**
 * The character's Potential levels from the game's potential_node_ids: each id is game id + node ("5" + "1" =
 * node 5-1) + level (2 digits), e.g. 10035004 = node 5 at level 4. Ranks the account has not unlocked are 0.
 */
export function potentialLevelsFromNodes(gd: GameData, characterId: string, gameId: number, raw: unknown): Record<string, number> {
  const ids = Array.isArray(raw) ? raw.map(String) : String(raw ?? '').replace(/[[\]\s]/g, '').split(',').filter(Boolean);
  const gid = String(gameId);
  const found: Record<string, number> = {};
  for (const id of ids) {
    if (id.length !== gid.length + 4 || !id.startsWith(gid)) continue;
    const major = id[gid.length];
    const minor = id[gid.length + 1];
    found[minor === '0' ? major : `${major}-${minor}`] = Number(id.slice(-2));
  }
  const out: Record<string, number> = {};
  for (const p of gd.characterById[characterId]?.potentials ?? []) if (p.stat || p.rank === '7') out[p.rank] = found[p.rank] ?? 0;
  return out;
}

/** True when the object looks like a hub-czn snapshot (or its bare inventory response). */
export function isHubCzn(obj: Raw): boolean {
  const inv = obj.inventory as Raw | undefined;
  return Array.isArray(obj.piece_items) || (!!inv && typeof inv === 'object' && Array.isArray(inv.piece_items));
}

export function parseHubCzn(gd: GameData, obj: Raw, now: string): HubCznParse {
  const partnerTable = (rarity: number) => gd.gameTables?.levelExp?.partner[String(rarity)];
  const inv = (obj.inventory as Raw | undefined) ?? obj;
  // Captures are outside data: anything that is not a list counts as empty (bug hunt, 2026-10-24).
  const pieces = Array.isArray(inv.piece_items) ? (inv.piece_items as unknown[]) : [];
  const charBlock = (obj.characters as Raw | undefined) ?? {};
  const charItems = ((Array.isArray(charBlock) ? charBlock : Array.isArray(charBlock?.characters) ? charBlock.characters : []) as unknown[]).filter((c): c is Raw => !!c && typeof c === 'object');
  const messages: string[] = [];
  const unknownSets = new Map<number, number>();
  const unknownChars = new Set<number>();

  const fragments = pieces.map((p) => {
    const raw = (p ?? {}) as Raw;
    const errors: string[] = [];
    const warnings: string[] = [];
    const gid = String(raw.id ?? '');
    const res = String(raw.res_id ?? '');
    if (!gid || res.length < 5) return { fragment: null, errors: ['Missing id or res_id.'], warnings };
    const slot = SLOTS[Number(res[2])];
    const rarity = RARITIES[Number(res[3])];
    const setGameId = Number(res.slice(4));
    const set = gd.setByGameId[setGameId];
    if (!slot) errors.push(`Unknown slot digit in res_id ${res}.`);
    if (!rarity) errors.push(Number(res[3]) === 1 ? 'Common-rarity fragments are not supported.' : `Unknown rarity digit in res_id ${res}.`);
    if (!set) {
      errors.push(`Unknown set id ${setGameId} (res_id ${res}); add it to data/game/assets.json if it is a new set.`);
      unknownSets.set(setGameId, (unknownSets.get(setGameId) ?? 0) + 1);
    }
    let main: { stat: StatId; value: number } | null = null;
    const subs = new Map<number, { stat: StatId; value: number; rolls: number }>();
    for (const e of (Array.isArray(raw.stat_list) ? (raw.stat_list as unknown[]) : []).filter((x): x is Raw => !!x && typeof x === 'object')) {
      const stat = STAT_CODES[String(e.stat)];
      if (!stat) {
        errors.push(`Unknown stat code ${String(e.stat)}.`);
        continue;
      }
      const value = num(e.value);
      const s = num(e.slot);
      if (s === 0 && num(e.type) === 0) main = { stat, value };
      else {
        const cur = subs.get(s);
        if (cur && cur.stat !== stat) errors.push(`Sub-stat slot ${s} mixes ${cur.stat} and ${stat}.`);
        else subs.set(s, cur ? { ...cur, value: Math.round((cur.value + value) * 1000) / 1000, rolls: cur.rolls + 1 } : { stat, value, rolls: 1 });
      }
    }
    if (!main) errors.push('No main stat in stat_list.');
    const charGameId = num(raw.char_res_id);
    const owner = charGameId ? gd.characterByGameId[charGameId] : null;
    if (charGameId && !owner) {
      unknownChars.add(charGameId);
      warnings.push(`Equipped on an unknown character (game id ${charGameId}); imported as unequipped.`);
    }
    if (errors.length || !slot || !rarity || !set || !main) return { fragment: null, errors, warnings };
    const fragment: Fragment = {
      id: `hubczn-${gid}`,
      gameUid: gid,
      slot,
      setId: set.id,
      rarity,
      level: num(raw.level),
      mainStat: main,
      substats: [...subs.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v),
      locked: raw.lock === true || raw.lock === 1,
      favorite: false,
      equippedBy: owner?.id ?? null,
      reservedFor: null,
      tags: [],
      notes: '',
      source: { kind: 'import', at: now },
      createdAt: now,
      updatedAt: now,
    };
    return { fragment, errors, warnings };
  });

  const partners: PartnerInstance[] = [];
  const partnerAssignments: Record<string, string> = {};
  const ownedCharacters: string[] = [];
  const characterProgress: HubCznParse['characterProgress'] = {};
  const partnerByInstance = new Map<string, PartnerInstance>();
  // Accounts hold hundreds of untouched duplicate cards (enhancement fodder). Keep every card that is
  // equipped or has been levelled, plus one copy of each partner otherwise owned only as fresh copies.
  const assignedUids = new Set(charItems.filter((c) => gd.characterByGameId[num(c.res_id)]).map((c) => String(c.partner_id ?? c.partner ?? '')));
  const progressed = (c: Raw) => num(c.exp) > 0 || num(c.ascend) > 0 || num(c.limit_break) > 0;
  const keptTypes = new Set<string>();
  const partnerCards = charItems.filter((c) => gd.partnerByGameId[num(c.res_id)] && String(c.id ?? ''));
  for (const c of partnerCards) if (assignedUids.has(String(c.id)) || progressed(c)) keptTypes.add(gd.partnerByGameId[num(c.res_id)].id);
  let skippedCopies = 0;
  for (const c of partnerCards) {
    const pdef = gd.partnerByGameId[num(c.res_id)];
    const uid = String(c.id);
    if (!assignedUids.has(uid) && !progressed(c)) {
      if (keptTypes.has(pdef.id)) {
        skippedCopies++;
        continue;
      }
      keptTypes.add(pdef.id);
    }
    const ascend = Math.max(0, Math.min(5, num(c.ascend)));
    const inst: PartnerInstance = {
      id: `hubczn-partner-${uid}`,
      gameUid: uid,
      partnerId: pdef.id,
      // Exact EXP table from the game files (2026-10-23: the estimate gave 59 for maxed partners).
      level: Math.min(partnerTable(pdef.rarity) ? levelFromExactExp(num(c.exp), partnerTable(pdef.rarity)!) : levelFromExp(num(c.exp), PARTNER_EXP), (ascend + 1) * 10),
      ascend,
      limitBreak: Math.max(0, Math.min(4, num(c.limit_break))),
      locked: false,
      notes: '',
      createdAt: now,
      updatedAt: now,
    };
    partners.push(inst);
    partnerByInstance.set(uid, inst);
  }
  const lowLevel: string[] = [];
  const unknownPartners = new Set<number>();
  for (const c of charItems) {
    const ch = gd.characterByGameId[num(c.res_id)];
    if (!ch) {
      // Partner cards carry their own instance `id`; combatants do not.
      if (!gd.partnerByGameId[num(c.res_id)] && num(c.res_id)) (c.id !== undefined ? unknownPartners : unknownChars).add(num(c.res_id));
      continue;
    }
    ownedCharacters.push(ch.id);
    const pid = String(c.partner_id ?? c.partner ?? '');
    if (pid && pid !== '0' && partnerByInstance.has(pid)) partnerAssignments[ch.id] = pid;
    const charTable = gd.gameTables?.levelExp?.character[String(ch.rarity)];
    const lvl = charTable ? levelFromExactExp(num(c.exp), charTable) : levelFromExp(num(c.exp), CHARACTER_EXP);
    const created = num(c.createAt);
    const affinityExp = gd.gameTables?.affinityExp;
    const affinityLevel = c.friendship_exp !== undefined && affinityExp ? levelFromExactExp(num(c.friendship_exp), affinityExp, 40) : null;
    const bonus = affinityLevel !== null ? gd.gameTables?.affinity[affinityLevel] : undefined;
    characterProgress[ch.id] = {
      ego: Math.max(0, Math.min(6, num(c.limit_break))),
      level: c.exp !== undefined ? lvl : null,
      ownedAt: created > 0 ? new Date(created * 1000).toISOString() : null,
      // Account sync data carries the exact Affinity EXP and the unlocked Potential nodes (2026-10-23).
      ...(affinityLevel !== null && bonus ? { affinityLevel, affection: { atk: bonus[0], def: bonus[1], hp: bonus[2] } } : {}),
      ...(c.ascend !== undefined ? { promotion: Math.max(0, Math.min(5, num(c.ascend))) } : {}),
      ...('synchro_time' in c ? { synchronized: num(c.synchro_time) > 0 } : {}),
      ...(c.potential_node_ids !== undefined ? { potentialLevels: potentialLevelsFromNodes(gd, ch.id, num(c.res_id), c.potential_node_ids) } : {}),
    };
    if (c.exp !== undefined && lvl < 60) lowLevel.push(`${ch.name} (${charTable ? '' : '~'}Lv ${lvl})`);
  }
  if (unknownSets.size) messages.push(`Fragments from unknown set ids (${[...unknownSets.entries()].map(([id, n]) => `${id}: ${n}`).join(', ')}) are listed as invalid.`);
  if (unknownChars.size) messages.push(`Unknown character ids (newer than this app's data): ${[...unknownChars].join(', ')}.`);
  if (unknownPartners.size) messages.push(`Unknown partner ids (newer than this app's data): ${[...unknownPartners].join(', ')}. Characters using them are imported without a partner.`);
  if (partners.length) messages.push(`${partners.length} partner card(s) found. ${gd.gameTables?.levelExp ? "Partner levels come from their EXP with the game's own table." : "Partner levels are estimated from their EXP with hub-czn's table."}`);
  if (skippedCopies) messages.push(`${skippedCopies} untouched duplicate partner card(s) (level 1, never upgraded, not equipped) were left out; one copy of each partner is kept.`);
  if (lowLevel.length) messages.push(`Below level 60: ${lowLevel.join(', ')}. The calculator uses level-60 base stats; enter actual base stats on those characters' pages.`);
  const saveData = parseSaveData(gd, obj.savedata);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const saveCount = saveData ? Object.values(saveData).reduce((n, l) => n + l.length, 0) : 0;
  if (saveData) messages.push(`Save Data: ${plural(saveCount, 'save')} for ${plural(Object.keys(saveData).length, 'character')} (their relics count before combat for stat goals).`);
  const saveDataComplete = !!saveData && (obj.savedata as Raw).complete === true;
  return { captureTime: typeof obj.capture_time === 'string' ? obj.capture_time : null, fragments, partners, partnerAssignments, ownedCharacters, characterProgress, ...(saveData ? { saveData, saveDataComplete } : {}), messages };
}
