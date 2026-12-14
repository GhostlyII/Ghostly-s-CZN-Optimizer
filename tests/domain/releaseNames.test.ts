import { expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { releaseProfileNames } from '@/domain/gameData/releaseNames';

it('names every built-in build without its guide, uniquely per character, keeping custom builds and ids', () => {
  const gd = bundledGameData();
  const lists = Object.values(gd.profilesByCharacter).map((l) => l.map((p) => structuredClone(p)));
  const ids = lists.map((l) => l.map((p) => p.id));
  releaseProfileNames(lists, (s) => gd.statById[s]?.label ?? s);
  for (const [i, list] of lists.entries()) {
    expect(list.map((p) => p.id)).toEqual(ids[i]);
    const names = list.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    for (const p of list) {
      expect(p.name).not.toMatch(/prydwen|sproot/i);
      for (const o of p.setOptions) expect(o.label).not.toMatch(/prydwen|sproot/i);
    }
  }
  // The naming rule itself (guide builds are gone from the data, but an old override could still carry guide-named ones): the prefix goes, an unnamed one takes its Ideal focus.
  const base = structuredClone(gd.profilesByCharacter.amir[0]);
  const offensive = { ...structuredClone(base), id: 'amir--prydwen-offensive', name: 'Prydwen - Offensive', source: 'prydwen-character-pages' };
  const plain = { ...structuredClone(base), id: 'amir--sproot', name: 'Sproot', source: 'sproot-sheet', mainStats: { ...base.mainStats, ideal: { raw: '', tiers: [{ stats: ['critRate' as const], rel: null }] } } };
  releaseProfileNames([[offensive, plain]], (s) => gd.statById[s]?.label ?? s);
  expect([offensive.name, plain.name]).toEqual(['Offensive', 'Crit Chance']);
});

it('the regular bundle (test builds too) shows no source names either', () => {
  const lists = Object.values(bundledGameData().profilesByCharacter);
  for (const p of lists.flat()) expect(p.name, p.id).not.toMatch(/prydwen|sproot/i);
  expect(bundledGameData().profilesByCharacter.amir.map((p) => p.name)).toEqual(['Recommended']);
});
