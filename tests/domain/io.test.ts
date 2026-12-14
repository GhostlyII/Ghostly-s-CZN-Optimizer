import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { IMPORT_CSV_EXAMPLE, IMPORT_JSON_EXAMPLE } from '@/domain/io/examples';
import { buildExport, inventoryToCsv } from '@/domain/io/exportFormat';
import { applyImport, planImport } from '@/domain/io/importer';
import { parseFragmentText } from '@/domain/io/ocrText';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount, parseAccount, type AccountDocument } from '@/persistence/schema';

const gd = bundledGameData();

function account(n = 30): AccountDocument {
  const a = emptyAccount();
  a.inventory = generateFragments(gd, { count: n, seed: 3, levels: 'max' }).map((f, i) => ({ ...f, id: `own-${i}`, equippedBy: i === 0 ? 'renoa' : null }));
  return a;
}

describe('canonical JSON export/import', () => {
  it('round-trips the inventory into an empty account', () => {
    const src = account();
    const text = JSON.stringify(buildExport('inventory', src, gd));
    const res = planImport(gd, emptyAccount(), text, 'inv.json');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.plan.counts.new).toBe(src.inventory.length);
    const { account: next, summary } = applyImport(emptyAccount(), res.plan, { mode: 'merge', identical: 'skip', importEquipment: true });
    expect(summary.added).toBe(src.inventory.length);
    expect(next.inventory.map((f) => f.id).sort()).toEqual(src.inventory.map((f) => f.id).sort());
    expect(next.inventory.find((f) => f.id === 'own-0')?.equippedBy).toBe('renoa');
  });

  it('re-importing your own export changes nothing', () => {
    const src = account();
    const text = JSON.stringify(buildExport('inventory', src, gd));
    const res = planImport(gd, src, text, 'inv.json');
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.counts.unchanged).toBe(src.inventory.length);
    const { account: next, summary } = applyImport(src, res.plan, { mode: 'merge', identical: 'add', importEquipment: true });
    expect(summary.added).toBe(0);
    expect(next.inventory).toHaveLength(src.inventory.length);
  });

  it('marks changed pieces as updates and applies them', () => {
    const src = account();
    const edited = { ...src, inventory: src.inventory.map((f, i) => (i === 5 ? { ...f, locked: !f.locked, notes: 'edited' } : f)) };
    const res = planImport(gd, src, JSON.stringify(buildExport('inventory', edited, gd)), 'x.json');
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.counts.update).toBe(1);
    const { account: next } = applyImport(src, res.plan, { mode: 'merge', identical: 'skip', importEquipment: true });
    expect(next.inventory.find((f) => f.id === src.inventory[5].id)?.notes).toBe('edited');
  });

  it('restores a full backup exactly', () => {
    const src = account();
    src.loadouts = [{ id: 'l1', characterId: 'renoa', name: 'Test', slots: { shock: 'own-0' }, origin: 'manual', notes: '', createdAt: src.savedAt, updatedAt: src.savedAt }];
    const res = planImport(gd, emptyAccount(), JSON.stringify(buildExport('backup', src, gd)), 'backup.json');
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.fullAccount).toBeDefined();
    const { account: next } = applyImport(emptyAccount(), res.plan, { mode: 'restore-backup', identical: 'skip', importEquipment: true });
    expect(next.inventory).toHaveLength(src.inventory.length);
    expect(next.loadouts[0].name).toBe('Test');
  });

  it('never imports invalid data and reports why', () => {
    const bad = JSON.stringify({
      format: 'czno-optimizer',
      kind: 'inventory',
      version: 1,
      data: {
        inventory: [
          { slot: 'Shock', set: 'Not A Set', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [] },
          { slot: 'Ideal', set: 'Black Wing', rarity: 'Legendary', level: 5, main: { stat: 'Flat DEF', value: 22 }, subs: [] },
        ],
      },
    });
    const res = planImport(gd, account(), bad, 'bad.json');
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.counts.invalid).toBe(2);
    const before = account();
    const { account: next, summary } = applyImport(before, res.plan, { mode: 'merge', identical: 'skip', importEquipment: false });
    expect(summary.invalid).toBe(2);
    expect(next.inventory).toHaveLength(before.inventory.length);
  });

  it('rejects unreadable files and files from a newer version', () => {
    expect(planImport(gd, emptyAccount(), '{not json', 'x').ok).toBe(false);
    expect(planImport(gd, emptyAccount(), JSON.stringify({ hello: 1 }), 'x').ok).toBe(false);
    expect(planImport(gd, emptyAccount(), JSON.stringify({ format: 'czno-optimizer', kind: 'inventory', version: 99, data: {} }), 'x').ok).toBe(false);
  });
});

describe('lenient formats', () => {
  it('reads a simple JSON list with community names', () => {
    const text = JSON.stringify([
      {
        slot: 'IV',
        set: "Conquerer's Aspect",
        rarity: 'gold',
        level: 5,
        main: { stat: 'Crit Rate', value: 27 },
        subs: [
          ['Crit DMG', 6.4],
          ['ATK', 13],
          ['ATK%', 3.0],
          ['Extra DMG', 3.1],
        ],
        locked: 'yes',
        equippedBy: 'Renoa',
      },
    ]);
    const res = planImport(gd, emptyAccount(), text, 'simple.json');
    if (!res.ok) throw new Error(res.error);
    const it0 = res.plan.items[0];
    expect(it0.status).toBe('new');
    expect(it0.incoming.setId).toBe('conquerors-aspect');
    expect(it0.incoming.slot).toBe('ideal');
    expect(it0.incoming.substats.map((s) => s.stat)).toEqual(['critDmg', 'atkFlat', 'atkPct', 'extraDmg']);
    expect(it0.incoming.locked).toBe(true);
    expect(it0.incoming.equippedBy).toBe('renoa');
  });

  it('reads yes/no, true/false and 1/0 flags', () => {
    const base = { slot: 'I', set: 'Black Wing', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [] };
    const flags = [true, 'yes', 1, '1', false, 'no', 0, '0'];
    const res = planImport(gd, emptyAccount(), JSON.stringify(flags.map((locked, i) => ({ ...base, id: `f${i}`, locked }))), 'flags.json');
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.items.map((i) => i.incoming.locked)).toEqual([true, true, true, true, false, false, false, false]);
  });

  it('imports the examples shown on the Import page without errors or warnings', () => {
    for (const [text, name] of [
      [IMPORT_JSON_EXAMPLE, 'example.json'],
      [IMPORT_CSV_EXAMPLE, 'example.csv'],
    ]) {
      const res = planImport(gd, emptyAccount(), text, name);
      if (!res.ok) throw new Error(res.error);
      expect(res.plan.items).toHaveLength(1);
      expect(res.plan.items[0].status).toBe('new');
      expect(res.plan.items[0].errors).toEqual([]);
      expect(res.plan.items[0].warnings).toEqual([]);
    }
  });

  it('round-trips through CSV', () => {
    const src = account(20);
    const csv = inventoryToCsv(gd, src.inventory);
    const res = planImport(gd, emptyAccount(), csv, 'inv.csv');
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.format).toBe('csv');
    expect(res.plan.counts.invalid).toBe(0);
    expect(res.plan.items.map((i) => i.incoming.id).sort()).toEqual(src.inventory.map((f) => f.id).sort());
    for (const item of res.plan.items) {
      const orig = src.inventory.find((f) => f.id === item.incoming.id)!;
      expect(item.incoming.mainStat).toEqual(orig.mainStat);
      expect(item.incoming.substats).toEqual(orig.substats);
      expect(item.incoming.setId).toBe(orig.setId);
    }
  });

  it('flags pieces with the same stats as owned ones and lets you skip or add them', () => {
    const src = account(10);
    const twin = { ...src.inventory[2] } as Record<string, unknown>;
    delete twin.id;
    const text = JSON.stringify([{ slot: twin.slot, set: gd.setById[src.inventory[2].setId].name, rarity: src.inventory[2].rarity, level: src.inventory[2].level, main: src.inventory[2].mainStat, subs: src.inventory[2].substats }]);
    const res = planImport(gd, src, text, 'twin.json');
    if (!res.ok) throw new Error(res.error);
    expect(res.plan.items[0].status).toBe('identical');
    expect(applyImport(src, res.plan, { mode: 'merge', identical: 'skip', importEquipment: false }).account.inventory).toHaveLength(10);
    expect(applyImport(src, res.plan, { mode: 'merge', identical: 'add', importEquipment: false }).account.inventory).toHaveLength(11);
  });

  it('resolves equipment conflicts inside an import (one piece per character slot)', () => {
    const shock = generateFragments(gd, { count: 40, seed: 5, slots: ['shock'] }).slice(0, 2);
    const text = JSON.stringify(shock.map((f) => ({ slot: 'Shock', set: gd.setById[f.setId].name, rarity: f.rarity, level: f.level, main: f.mainStat, subs: f.substats, equippedBy: 'Renoa' })));
    const res = planImport(gd, emptyAccount(), text, 'conflict.json');
    if (!res.ok) throw new Error(res.error);
    const { account: next } = applyImport(emptyAccount(), res.plan, { mode: 'merge', identical: 'add', importEquipment: true });
    expect(next.inventory.filter((f) => f.equippedBy === 'renoa' && f.slot === 'shock')).toHaveLength(1);
  });
});

describe('schema migration', () => {
  it('upgrades documents without a schema version and refuses newer ones', () => {
    const doc = { ...emptyAccount() } as Record<string, unknown>;
    delete doc.schemaVersion;
    const res = parseAccount(doc);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.migratedFrom).toBe(0);
    expect(parseAccount({ ...emptyAccount(), schemaVersion: 99 }).ok).toBe(false);
    expect(parseAccount({ ...emptyAccount(), inventory: [{ id: 'x' }] }).ok).toBe(false);
  });

  it('moves removed goals to Weighted stats, keeping the user settings of a custom build', () => {
    const doc = {
      ...emptyAccount(),
      customProfiles: [{ ...bundledGameData().profileById['olga--game'], id: 'custom-olga', custom: true, source: 'custom' }],
      optimizerConfigs: {
        olga: { profileId: 'custom-olga', objective: { kind: 'balanced', balanced: { damage: 1, hp: 0.5, shield: 0.5 }, weights: { hp: 1 } }, sets: { required: ['x'] } },
      },
    } as unknown as Record<string, unknown>;
    const res = parseAccount(doc);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const olga = res.value.account.optimizerConfigs.olga as { profileId: string; objective: Record<string, unknown>; sets: unknown };
    expect(olga.profileId).toBe('custom-olga');
    expect(olga.objective.kind).toBe('weighted');
    expect(olga.objective.balanced).toBeUndefined();
    expect(olga.objective.weights).toEqual({ hp: 1 });
    expect(olga.sets).toEqual({ required: ['x'] });
    expect(res.value.issues).toHaveLength(1);
    // Nothing to move: no notices.
    const clean = parseAccount({ ...emptyAccount() });
    expect(clean.ok && clean.value.issues).toEqual([]);
  });
});

describe('screenshot text reader', () => {
  it('reads a typical copied panel and marks what it could not read', () => {
    const text = "Ideal\nConqueror's Aspect\nLegendary\n+5\nCritical Chance 27%\nCritical Damage 6.4%\nATK 13\nATK 3.0%\nExtra DMG 3.1%";
    const d = parseFragmentText(gd, text);
    expect(d.slot).toBe('ideal');
    expect(d.setId).toBe('conquerors-aspect');
    expect(d.rarity).toBe('legendary');
    expect(d.level).toBe(5);
    expect(d.mainStat).toEqual({ stat: 'critRate', value: 27 });
    expect(d.substats).toEqual([
      { stat: 'critDmg', value: 6.4 },
      { stat: 'atkFlat', value: 13 },
      { stat: 'atkPct', value: 3 },
      { stat: 'extraDmg', value: 3.1 },
    ]);
    expect(d.uncertain).toEqual([]);
    const partial = parseFragmentText(gd, 'something unreadable\nCrit Rate 4.5%');
    expect(partial.uncertain).toEqual(expect.arrayContaining(['set', 'rarity', 'level']));
  });
});

describe('"Never take from" lists become build locks (5.0.25)', () => {
  it('locks every character named in any optimizer list, once, and empties the lists', () => {
    const doc = { ...emptyAccount(), optimizerConfigs: { renoa: { pool: { protectedCharacters: ['kayron', 'nine'] } }, olga: { pool: { protectedCharacters: ['kayron'] } } } };
    const r = parseAccount(JSON.parse(JSON.stringify(doc)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.account.characters.kayron?.locked).toBe(true);
    expect(r.value.account.characters.nine?.locked).toBe(true);
    expect((r.value.account.optimizerConfigs.renoa as { pool: { protectedCharacters: string[] } }).pool.protectedCharacters).toEqual([]);
    expect(r.value.issues.join(' ')).toMatch(/2 characters are now locked/);
    // Loading the result again changes nothing more.
    const again = parseAccount(JSON.parse(JSON.stringify(r.value.account)));
    expect(again.ok && again.value.issues.some((i) => /locked/.test(i))).toBe(false);
  });
});

describe('import file size limit (2026-11-20)', () => {
  it('names the limit and the file in its message', async () => {
    const { IMPORT_MAX_BYTES, importTooBigMessage } = await import('@/domain/io/importer');
    expect(IMPORT_MAX_BYTES).toBe(100 * 1024 * 1024);
    expect(importTooBigMessage('big.json')).toMatch(/"big.json" is larger than 100 MB/);
  });
});
