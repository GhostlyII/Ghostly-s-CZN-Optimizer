import { describe, expect, it } from 'vitest';
import { bundledGameData, buildGameData, BUNDLED_RAW } from '@/domain/gameData';
import { applyGameDataEdits, editKey } from '@/domain/gameData/edits';
import { applyImport, planImport } from '@/domain/io/importer';
import { parseHubCzn } from '@/domain/io/hubczn';
import { emptyAccount, parseAccount } from '@/persistence/schema';
import { generateFragments } from '@/domain/inventory/sample';

/**
 * Bug hunt (2026-10-24, CZN - Bug Hunt Plan sections 1, 5, 6): broken input may be rejected, but must never
 * throw, and an accepted import must leave a valid account behind.
 */
const gd = bundledGameData();

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const junkValues: unknown[] = [null, undefined, 0, -1, 1e12, NaN, Infinity, '', 'abc', '[[[', '{}', [], {}, [null], { x: 1 }, true, '123', -0.5, '1e400'];

function plan(text: string, name = 'test.json') {
  return planImport(gd, emptyAccount(), text, name);
}

describe('importers never crash on broken files', () => {
  it.each([
    ['empty', ''],
    ['spaces', '   \n  '],
    ['BOM only', '﻿'],
    ['null', 'null'],
    ['number', '123'],
    ['string', '"hello"'],
    ['empty object', '{}'],
    ['empty list', '[]'],
    ['list of junk', JSON.stringify(junkValues.map((v) => v ?? null))],
    ['truncated JSON', '{"kind":"czno-backup","account":{"inventory":[{"id":'],
    ['backup without account', '{"kind":"czno-backup","version":1}'],
    ['inventory export of junk', JSON.stringify({ kind: 'czno-inventory', version: 1, fragments: junkValues.map((v) => v ?? null) })],
    ['future version', JSON.stringify({ kind: 'czno-backup', version: 999, account: {} })],
    ['unknown kind', JSON.stringify({ kind: 'weird', version: 1 })],
    ['CSV header only', 'slot,set,rarity,level,main_stat,main_value'],
    ['CSV with semicolons (Excel)', 'slot;set;rarity;level;main_stat;main_value\nI;Black Wing;Legendary;5;ATK;22'],
    ['CSV with junk rows', 'slot,set,rarity,level,main_stat,main_value\n,,,,,\nX,Nope,Mythic,-4,Luck,abc\nI,Black Wing,Legendary,99,ATK,1e9'],
    ['binary', String.fromCharCode(...Array.from({ length: 2000 }, (_, i) => (i * 37) % 256))],
  ])('%s', (_name, text) => {
    expect(() => plan(text)).not.toThrow();
    const r = plan(text);
    if (r.ok) {
      const applied = applyImport(emptyAccount(), r.plan, { mode: 'merge', identical: 'skip', importEquipment: true });
      expect(parseAccount(JSON.parse(JSON.stringify(applied.account))).ok).toBe(true);
    }
  });

  it('a sync (hub-czn) file full of wrong types', () => {
    const random = rng(7);
    const pick = () => junkValues[Math.floor(random() * junkValues.length)];
    for (let round = 0; round < 300; round++) {
      const obj = {
        inventory: { piece_items: Array.from({ length: 30 }, () => random() < 0.15 ? pick() : ({ id: pick(), res_id: random() < 0.5 ? 3314009 : pick(), level: pick(), lock: pick(), char_res_id: random() < 0.5 ? 1041 : pick(), stat_list: random() < 0.5 ? [{ stat: pick(), slot: pick(), type: pick(), value: pick() }] : pick() })) },
        characters: { characters: Array.from({ length: 20 }, () => random() < 0.15 ? pick() : ({ res_id: random() < 0.5 ? 1003 : pick(), id: pick(), exp: pick(), ascend: pick(), limit_break: pick(), partner_id: pick(), friendship_exp: pick(), potential_node_ids: pick(), createAt: pick() })) },
      };
      expect(() => parseHubCzn(gd, obj as never, 'now')).not.toThrow();
      const r = plan(JSON.stringify(obj), 'sync.json');
      if (r.ok) {
        const applied = applyImport(emptyAccount(), r.plan, { mode: 'merge', identical: 'skip', importEquipment: true });
        const check = parseAccount(JSON.parse(JSON.stringify(applied.account)));
        expect(check.ok, `round ${round}: ${!check.ok ? check.error : ''}`).toBe(true);
      }
    }
  });

  it('a large import (5,000 fragments) stays valid', () => {
    const frags = generateFragments(gd, { count: 5000, seed: 3, levels: 'random' });
    const r = plan(JSON.stringify({ kind: 'czno-inventory', version: 1, fragments: frags }), 'big.json');
    expect(r.ok).toBe(true);
  });
});

describe('a damaged account file is refused, never crashes', () => {
  const good = JSON.stringify({ ...emptyAccount(), inventory: generateFragments(gd, { count: 20, seed: 5, levels: 'max' }) });
  it.each([0.1, 0.5, 0.9, 0.99])('truncated at %s', (cut) => {
    const text = good.slice(0, Math.floor(good.length * cut));
    expect(() => {
      try {
        parseAccount(JSON.parse(text));
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
      }
    }).not.toThrow();
  });
  it.each(junkValues.map((v) => [String(v), v]))('settings = %s', (_n, v) => {
    expect(() => parseAccount({ ...JSON.parse(good), settings: v })).not.toThrow();
  });
  it('wrong types inside every top-level field', () => {
    const base = JSON.parse(good);
    for (const key of Object.keys(base)) for (const v of junkValues) expect(() => parseAccount({ ...base, [key]: v }), key).not.toThrow();
  });
});

describe('nonsense game-data edits are refused, not crashing', () => {
  it.each([0, -50, 1e12, NaN, Infinity, 0.0001])('base ATK %s', (v) => {
    expect(() => buildGameData(applyGameDataEdits(BUNDLED_RAW, { [editKey.character('renoa', 'atk')]: v }))).not.toThrow();
  });
  it('a set value of 0 and a negative crit still build or are refused cleanly', () => {
    for (const edits of [{ [editKey.set('black-wing', 0)]: 0 }, { [editKey.formula('baseCritRate')]: -10 }, { [editKey.formula('baseCritDmg')]: 0 }]) {
      expect(() => buildGameData(applyGameDataEdits(BUNDLED_RAW, edits))).not.toThrow();
    }
  });
});
