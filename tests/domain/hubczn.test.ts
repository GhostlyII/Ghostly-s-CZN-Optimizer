import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { rollQuality } from '@/domain/calc/rolls';
import { applyFilter, emptyFilter, sortFragments } from '@/domain/inventory/filter';
import { levelFromExp } from '@/domain/io/hubczn';
import { applyImport, planImport } from '@/domain/io/importer';
import { emptyAccount, parseAccount } from '@/persistence/schema';
import type { Fragment } from '@/domain/types';

const gd = bundledGameData();

/**
 * A recorded-format fixture: the shape of a hub-czn "memory_fragments_*.json" snapshot
 * (fields as read by hub-czn's own parser). Values are made up; ids are game resource ids.
 */
function snapshot(overrides: { level?: number; drop?: boolean; extraSet?: number } = {}) {
  const pieces: unknown[] = [
    {
      id: 900001,
      res_id: 3314009, // slot 1 (Shock), rarity 4 (Legendary), set 9 (Black Wing)
      level: overrides.level ?? 5,
      lock: true,
      char_res_id: 1041, // Renoa
      stat_list: [
        { stat: 'S_ATK_INC_ADD_OUT', slot: 0, type: 0, value: 22 },
        { stat: 'S_CRI_INC_ADD', slot: 1, type: 1, value: 2.0 },
        { stat: 'S_CRI_INC_ADD', slot: 1, type: 3, value: 2.0 },
        { stat: 'S_CRI_DMG_RATE_INC_ADD', slot: 2, type: 1, value: 4.0 },
        { stat: 'S_CRI_DMG_RATE_INC_ADD', slot: 2, type: 3, value: 4.0 },
        { stat: 'S_CRI_DMG_RATE_INC_ADD', slot: 2, type: 3, value: 4.0 },
        { stat: 'S_ATK_INC_RATE_OUT', slot: 3, type: 1, value: 1.3 },
        { stat: 'S_HP_INC_ADD_OUT', slot: 4, type: 2, value: 12 },
        { stat: 'S_HP_INC_ADD_OUT', slot: 4, type: 3, value: 12 },
      ],
    },
    {
      id: 900002,
      res_id: 3344006, // slot 4 (Ideal), legendary, set 6 (Conqueror's Aspect)
      level: 0,
      lock: false,
      char_res_id: 0,
      stat_list: [
        { stat: 'S_CRI_INC_ADD', slot: 0, type: 0, value: 4.5 },
        { stat: 'S_ATK_INC_ADD_OUT', slot: 1, type: 1, value: 5 },
        { stat: 'S_DEF_INC_ADD_OUT', slot: 2, type: 1, value: 3 },
        { stat: 'S_HP_INC_RATE_OUT', slot: 3, type: 1, value: 0.8 },
      ],
    },
  ];
  if (overrides.drop) pieces.pop();
  if (overrides.extraSet) pieces.push({ id: 900003, res_id: Number(`3324${String(overrides.extraSet).padStart(3, '0')}`), level: 0, lock: false, char_res_id: 0, stat_list: [{ stat: 'S_DEF_INC_ADD_OUT', slot: 0, type: 0, value: 12 }] });
  return {
    capture_time: '2026-10-12T12:00:00',
    inventory: { res: 'ok', piece_items: pieces },
    characters: {
      res: 'ok',
      user: { nickname: 'test' },
      characters: [
        { id: 501, res_id: 1041, exp: 720000, ascend: 5, limit_break: 0, partner_id: 777, createAt: '1778198400' },
        { id: 777, res_id: 20030, exp: 360000, ascend: 5, limit_break: 2 }, // Kiara partner card
        { id: 502, res_id: 1004, exp: 144000, ascend: 3, limit_break: 3, partner_id: 0 },
      ],
    },
  };
}

function importText(account = emptyAccount(), snap = snapshot()) {
  const res = planImport(gd, account, JSON.stringify(snap), 'memory_fragments_20261012.json');
  if (!res.ok) throw new Error(res.error);
  return res.plan;
}

describe('hub-czn export import', () => {
  it('brings in each owned character\'s Ego level, level and the date it was obtained', () => {
    const plan = importText();
    expect(plan.characterProgress?.renoa).toEqual({ ego: 0, level: 60, promotion: 5, ownedAt: '2026-05-08T00:00:00.000Z' });
    expect(plan.characterProgress?.luke).toMatchObject({ ego: 3, ownedAt: null });
    const { account } = applyImport(emptyAccount(), plan, { mode: 'merge', identical: 'add', importEquipment: true });
    expect(account.characters.luke).toMatchObject({ owned: true, ego: 3 });
    expect(account.characters.renoa).toMatchObject({ ego: 0, level: 60, ownedAt: '2026-05-08T00:00:00.000Z' });
  });

  it('reads pieces with exact roll counts, stable ids, lock and owner', () => {
    const plan = importText();
    expect(plan.format).toBe('hub-czn');
    expect(plan.counts).toMatchObject({ new: 2, invalid: 0 });
    const shock = plan.items[0].incoming;
    expect(shock).toMatchObject({ id: 'hubczn-900001', gameUid: '900001', slot: 'shock', setId: 'black-wing', rarity: 'legendary', level: 5, locked: true, equippedBy: 'renoa' });
    expect(shock.mainStat).toEqual({ stat: 'atkFlat', value: 22 });
    expect(shock.substats).toEqual([
      { stat: 'critRate', value: 4, rolls: 2 },
      { stat: 'critDmg', value: 12, rolls: 3 },
      { stat: 'atkPct', value: 1.3, rolls: 1 },
      { stat: 'hpFlat', value: 24, rolls: 2 },
    ]);
    // Every roll was the maximum, and the counts are known exactly.
    expect(rollQuality(gd, shock)).toMatchObject({ score: 100, exact: true, rolls: 8 });
    expect(rollQuality(gd, plan.items[1].incoming)).toMatchObject({ score: 0, exact: true });
  });

  it('imports partner cards and the equipped-partner assignment', () => {
    const plan = importText();
    expect(plan.partners).toHaveLength(1);
    expect(plan.partners![0].incoming).toMatchObject({ partnerId: 'kiara', level: 60, ascend: 5, limitBreak: 2, gameUid: '777' });
    expect(plan.partnerAssignments).toEqual({ renoa: '777' });
    expect(plan.messages.join(' ')).toContain('Below level 60: Luke');
    const { account, summary } = applyImport(emptyAccount(), plan, { mode: 'merge', identical: 'skip', importEquipment: true });
    expect(account.partners).toHaveLength(1);
    expect(account.characters.renoa.partnerInstanceId).toBe(account.partners[0].id);
    expect(account.characters.renoa.owned).toBe(true);
    expect(account.characters.luke.owned).toBe(true);
    expect(summary.messages.join(' ')).toContain('equipped-partner assignment');
    // Without "apply equipped" the assignment is left alone.
    const noEq = applyImport(emptyAccount(), plan, { mode: 'merge', identical: 'skip', importEquipment: false }).account;
    expect(noEq.characters.renoa.partnerInstanceId ?? null).toBeNull();
    // The result is a valid saved document.
    expect(parseAccount(JSON.parse(JSON.stringify(account))).ok).toBe(true);
  });

  it('re-importing the same export changes nothing and never duplicates pieces or partners', () => {
    const first = applyImport(emptyAccount(), importText(), { mode: 'merge', identical: 'skip', importEquipment: true }).account;
    const plan2 = importText(first);
    expect(plan2.counts).toMatchObject({ new: 0, update: 0, unchanged: 2 });
    expect(plan2.partners!.every((p) => p.status === 'unchanged')).toBe(true);
    const second = applyImport(first, plan2, { mode: 'merge', identical: 'add', importEquipment: true }).account;
    expect(second.inventory).toHaveLength(2);
    expect(second.partners).toHaveLength(1);
  });

  it('updates changed pieces by game id and keeps pieces missing from a partial export', () => {
    const first = applyImport(emptyAccount(), importText(), { mode: 'merge', identical: 'skip', importEquipment: true }).account;
    const withManual = { ...first, inventory: [...first.inventory, { ...first.inventory[1], id: 'manual-1', gameUid: undefined, source: { kind: 'manual' as const, at: first.inventory[1].createdAt } }] };
    const plan = importText(withManual, snapshot({ level: 5, drop: true }));
    expect(plan.counts).toMatchObject({ unchanged: 1 });
    const res = applyImport(withManual, plan, { mode: 'merge', identical: 'skip', importEquipment: true }).account;
    expect(res.inventory.map((f) => f.id).sort()).toEqual(['hubczn-900001', 'hubczn-900002', 'manual-1']);
  });

  it('flags pieces of unknown sets as invalid instead of guessing', () => {
    const plan = importText(emptyAccount(), snapshot({ extraSet: 99 }));
    expect(plan.counts.invalid).toBe(1);
    expect(plan.items[2].errors.join(' ')).toContain('Unknown set id 99');
    expect(plan.messages.join(' ')).toContain('unknown set ids');
  });

  it('knows the newer sets and characters seen in real exports', () => {
    expect(gd.setByGameId[28]?.id).toBe('battlefield-evolution');
    expect(gd.setByGameId[29]?.id).toBe('sanguine-thorn');
    expect([30113, 30115, 30117].map((g) => gd.characterByGameId[g]?.id)).toEqual(['hilde', 'arabella', 'olga']);
  });

  it('keeps equipped and levelled partner cards but only one untouched copy per partner', () => {
    const snap = snapshot();
    const fresh = (id: number, res: number) => ({ id, res_id: res, exp: 0, ascend: 0, limit_break: 0 });
    snap.characters.characters.push(fresh(778, 20030), fresh(779, 20025), fresh(780, 20025), { id: 781, res_id: 99999, exp: 0, ascend: 0, limit_break: 0, partner_id: 1041 });
    const plan = importText(emptyAccount(), snap);
    // Kiara: the equipped card only (the fresh copy is fodder). Rosaria: one fresh copy kept.
    expect(plan.partners?.map((p) => p.incoming.gameUid).sort()).toEqual(['777', '779']);
    expect(plan.messages.join(' ')).toContain('2 untouched duplicate partner card(s)');
    // Unknown partner cards are reported as partners, not as characters.
    expect(plan.messages.join(' ')).toContain('Unknown partner ids (newer than this app\'s data): 99999');
    expect(plan.messages.join(' ')).not.toContain('Unknown character ids');
  });

  it('converts experience to levels with hub-czn tables', () => {
    expect(levelFromExp(0, [[0, 1], [100, 2]])).toBe(1);
    expect(levelFromExp(720000, [[0, 1], [720000, 60]])).toBe(60);
  });
});

describe('roll quality filters', () => {
  it('filters and sorts by roll quality', () => {
    const plan = importText();
    const inv = plan.items.map((i) => i.incoming) as Fragment[];
    expect(applyFilter(gd, inv, { ...emptyFilter(), minRollQuality: 50 }).map((f) => f.id)).toEqual(['hubczn-900001']);
    expect(sortFragments(gd, inv, 'rq', 'asc').map((f) => f.id)).toEqual(['hubczn-900002', 'hubczn-900001']);
    // Potential limits use the provided scorer, and are ignored without one.
    const pot = (f: Fragment) => (f.id === 'hubczn-900002' ? { now: 40, average: 60, best: 90 } : { now: 10, average: 15, best: 25 });
    expect(applyFilter(gd, inv, { ...emptyFilter(), minPotential: 50 }, pot).map((f) => f.id)).toEqual(['hubczn-900002']);
    expect(applyFilter(gd, inv, { ...emptyFilter(), maxPotential: 30 }, pot).map((f) => f.id)).toEqual(['hubczn-900001']);
    expect(applyFilter(gd, inv, { ...emptyFilter(), minPotential: 50 })).toHaveLength(2);
    expect(sortFragments(gd, inv, 'potAvg', 'desc', pot).map((f) => f.id)).toEqual(['hubczn-900002', 'hubczn-900001']);
  });

  it('drops the retired fit limit from saved presets', () => {
    const acc = emptyAccount();
    const raw = JSON.parse(JSON.stringify(acc));
    raw.settings.filterPresets = [{ id: 'p1', name: 'Old', filter: { ...emptyFilter(), minFit: 3 } }];
    const loaded = parseAccount(raw);
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded.value.account.settings.filterPresets[0].filter).toEqual(emptyFilter());
  });
});

describe('levels from the game\'s exact EXP table (2026-10-23)', () => {
  it('gives level 60 to a maxed partner (the old estimate said 59)', async () => {
    const { bundledGameData } = await import('@/domain/gameData');
    const { levelFromExactExp } = await import('@/domain/io/hubczn');
    const gd = bundledGameData();
    const partner = gd.gameTables!.levelExp!.partner['5'];
    expect(partner[60]).toBe(346000);
    expect(levelFromExactExp(346000, partner)).toBe(60);
    expect(levelFromExactExp(345999, partner)).toBe(59);
    expect(levelFromExactExp(999999, partner)).toBe(60);
    expect(levelFromExactExp(0, partner)).toBe(1);
    expect(levelFromExactExp(720000, gd.gameTables!.levelExp!.character['5'])).toBe(60);
  });
});

describe('Affinity and Potential levels from account sync data (2026-10-23)', () => {
  const sync = (friendship_exp: number, potential_node_ids: string) => ({
    inventory: { piece_items: [] },
    characters: { characters: [{ res_id: 1003, exp: 0, ascend: 0, limit_break: 0, partner_id: 0, friendship_exp, potential_node_ids }] },
  });
  const charId = Object.entries(gd.assets.characters).find(([, a]) => a.gameId === 1003)![0];

  it("turns friendship EXP into the game's Affinity level and bonus", async () => {
    const { parseHubCzn } = await import('@/domain/io/hubczn');
    const exp = gd.gameTables!.affinityExp!;
    // Exactly the EXP of level 23 (Olga's measured level), one point short, and far past the cap.
    const at = (x: number) => parseHubCzn(gd, sync(x, '[]'), 'now').characterProgress[charId];
    expect(at(exp[23]).affinityLevel).toBe(23);
    expect(at(exp[23]).affection).toEqual({ atk: gd.gameTables!.affinity[23][0], def: gd.gameTables!.affinity[23][1], hp: gd.gameTables!.affinity[23][2] });
    expect(at(exp[23] - 1).affinityLevel).toBe(22);
    expect(at(0).affinityLevel).toBe(1);
    expect(at(99999999).affinityLevel).toBe(40);
  });

  it('reads each Potential node level (game id + node + 2-digit level); missing stat nodes are 0', async () => {
    const { potentialLevelsFromNodes } = await import('@/domain/io/hubczn');
    const ranks = gd.characterById[charId].potentials.filter((p) => p.stat || p.rank === '7').map((p) => p.rank);
    const lv = potentialLevelsFromNodes(gd, charId, 1003, '[10031001,10035004,10036001,10037001]');
    expect(Object.keys(lv).sort()).toEqual([...ranks].sort());
    expect(lv['5']).toBe(4);
    expect(lv['6']).toBe(1);
    expect(lv['7']).toBe(1);
    const none = potentialLevelsFromNodes(gd, charId, 1003, '[]');
    expect(Object.values(none).every((v) => v === 0)).toBe(true);
  });

  it('applies them to owned characters on import', () => {
    const plan = planImport(gd, emptyAccount(), JSON.stringify(sync(gd.gameTables!.affinityExp![10], '[10035003]')), 'sync.json');
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const res = applyImport(emptyAccount(), plan.plan, { mode: 'merge', identical: 'skip', importEquipment: true });
    const st = res.account.characters[charId];
    expect(st.affection).toEqual({ atk: gd.gameTables!.affinity[10][0], def: gd.gameTables!.affinity[10][1], hp: gd.gameTables!.affinity[10][2] });
    expect(st.potentialLevels['5']).toBe(3);
  });
});
