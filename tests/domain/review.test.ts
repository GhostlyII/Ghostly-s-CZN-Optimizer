import { afterEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { buildExport } from '@/domain/io/exportFormat';
import { applyImport } from '@/domain/io/importer';
import { planShareImport } from '@/domain/io/shareImport';
import { generateFragments } from '@/domain/inventory/sample';
import { readViewState, writeViewState, defaultViewState } from '@/domain/inventory/pageInsights';
import { emptyAccount } from '@/persistence/schema';
import type { BuildProfile } from '@/domain/types';

const gd = bundledGameData();
const T = '2026-01-02T03:04:05.000Z';

function customProfile(over: Partial<BuildProfile> = {}): BuildProfile {
  const base = gd.profiles.find((p) => gd.characterById[p.characterId])!;
  return {
    ...structuredClone(base),
    id: 'custom-review-1',
    name: 'My crit build',
    source: 'friend-forum-xyz',
    sourceUrl: 'https://example.invalid/PRIVATEURL',
    sourceNote: 'PRIVATESOURCENOTE',
    notes: ['PRIVATEPROFILENOTE'],
    setOptions: [{ label: 'Opt', relativeScore: null, sets: [{ setId: 'black-wing', pieces: 2 }], flexPairs: 0, comment: 'PRIVATECOMMENT' }],
    custom: true,
    basedOn: base.id,
    ...over,
  };
}

function account() {
  const a = emptyAccount();
  const pieces = generateFragments(gd, { count: 3, seed: 5, levels: 'max' }).map((f, i) => ({ ...f, id: `own-${i}`, equippedBy: null }));
  a.inventory = pieces;
  a.customProfiles = [customProfile()];
  a.loadouts = [{ id: 'l1', characterId: 'renoa', name: 'Named build', slots: { [pieces[0].slot]: pieces[0].id }, origin: 'manual', notes: 'PRIVATELOADOUTNOTE', createdAt: T, updatedAt: T }];
  return a;
}

describe('review 6: the friend share file strips free text from custom profiles', () => {
  it('keeps names and ids, drops notes, source text and links', () => {
    const env = buildExport('share', account(), gd);
    const text = JSON.stringify(env);
    for (const needle of ['PRIVATEURL', 'PRIVATESOURCENOTE', 'PRIVATEPROFILENOTE', 'PRIVATECOMMENT', 'PRIVATELOADOUTNOTE', 'friend-forum-xyz']) expect(text).not.toContain(needle);
    const p = (env.data.customProfiles as BuildProfile[])[0];
    expect(p).toMatchObject({ id: 'custom-review-1', name: 'My crit build', notes: [] });
    expect('sourceUrl' in p || 'sourceNote' in p).toBe(false);
    expect((env.data.loadouts as { name: string; notes: string }[])[0]).toMatchObject({ name: 'Named build', notes: '' });
    // The stripped profile is still importable.
    const r = planShareImport(gd, emptyAccount(), text, 'share.json');
    expect(r.ok && r.plan.customProfiles).toHaveLength(1);
  });

  it('says so on the Import page', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/ui/pages/ImportPage.tsx', 'utf8')).toContain('names of your custom build types and saved builds are included, but their notes are not');
  });
});

describe('review 7: warnings when importing replaces a custom build type or leaves saved builds pointing at missing pieces', () => {
  it('warns (plan and summary) when a different custom profile with the same id is replaced', () => {
    const src = account();
    const text = JSON.stringify(buildExport('share', src, gd));
    const friend = emptyAccount();
    friend.customProfiles = [customProfile({ name: 'Friend own version', notes: ['theirs'] })];
    const r = planShareImport(gd, friend, text, 'share.json');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.messages.some((m) => /replace your custom build type "Friend own version"/.test(m))).toBe(true);
    const { account: after, summary } = applyImport(friend, r.plan, { mode: 'merge', identical: 'skip', importEquipment: false });
    expect(after.customProfiles).toHaveLength(1);
    expect(after.customProfiles[0].name).toBe('My crit build'); // behaviour unchanged: the file's version wins
    expect(summary.messages.some((m) => /Replaced 1 of your custom build type/.test(m) && /Friend own version/.test(m))).toBe(true);
  });

  it('does not warn when the same profile is imported again', () => {
    const text = JSON.stringify(buildExport('share', account(), gd));
    const friend = emptyAccount();
    const first = planShareImport(gd, friend, text, 's.json');
    if (!first.ok) throw new Error('plan');
    const { account: once } = applyImport(friend, first.plan, { mode: 'merge', identical: 'skip', importEquipment: false });
    const again = planShareImport(gd, once, text, 's.json');
    if (!again.ok) throw new Error('plan');
    expect(again.plan.messages.some((m) => /replace your custom build type/.test(m))).toBe(false);
    expect(applyImport(once, again.plan, { mode: 'merge', identical: 'skip', importEquipment: false }).summary.messages.some((m) => /Replaced/.test(m))).toBe(false);
  });

  it('warns about a saved build that points at a piece that was not imported, and still keeps the build', () => {
    const src = account();
    const env = JSON.parse(JSON.stringify(buildExport('share', src, gd)));
    env.data.inventory = env.data.inventory.slice(1); // the piece the build uses is not in the file
    const friend = emptyAccount();
    const r = planShareImport(gd, friend, JSON.stringify(env), 'share.json');
    if (!r.ok) throw new Error('plan');
    const { account: after, summary } = applyImport(friend, r.plan, { mode: 'merge', identical: 'skip', importEquipment: false });
    expect(after.loadouts).toHaveLength(1); // existing behaviour kept
    expect(summary.loadouts).toBe(1);
    expect(summary.messages.some((m) => /1 saved build points at pieces that were not imported/.test(m) && /Named build \(1 piece\)/.test(m))).toBe(true);
  });

  it('gives no warning when every piece of the saved build is imported', () => {
    const text = JSON.stringify(buildExport('share', account(), gd));
    const friend = emptyAccount();
    const r = planShareImport(gd, friend, text, 'share.json');
    if (!r.ok) throw new Error('plan');
    expect(applyImport(friend, r.plan, { mode: 'merge', identical: 'skip', importEquipment: false }).summary.messages.some((m) => /not imported/.test(m))).toBe(false);
  });
});

describe('review 8: the upgrade-gain sort is stored, the reserved grouping is not', () => {
  afterEach(() => {
    try {
      localStorage.clear();
    } catch {
      /* node env */
    }
  });
  it('readViewState keeps sortKey upgradeGain', () => {
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() };
    writeViewState({ ...defaultViewState(), sortKey: 'upgradeGain', groupBy: 'none' });
    expect(readViewState().sortKey).toBe('upgradeGain');
  });
});
