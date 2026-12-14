import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useApp } from '@/state/store';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { generateFragments } from '@/domain/inventory/sample';
import { bundledGameData } from '@/domain/gameData';
import { planImport } from '@/domain/io/importer';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';

const gd = bundledGameData();
const initial = useApp.getState();

beforeEach(() => {
  useApp.setState({ ...initial, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false, save: { state: 'idle', at: null, error: null } }, true);
});

function frags(n: number, seed = 1) {
  return generateFragments(gd, { count: n, seed, levels: 'max' }).map((f, i) => ({ ...f, id: `s${seed}-${i}` }));
}

describe('app store persistence', () => {
  it('shows a startup error on rejected desktop reads, preserving saved data and allowing a clean retry', async () => {
    const saved = JSON.stringify({ ...emptyAccount(), inventory: frags(6) });
    const adapter = new MemoryStorageAdapter(saved);
    const load = adapter.load.bind(adapter);
    adapter.load = async () => { throw new Error('Previous copy is still closing'); };
    await useApp.getState().init(adapter);
    expect(useApp.getState()).toMatchObject({ status: 'load-error', startupError: 'Previous copy is still closing', persistenceBlocked: true });
    await useApp.getState().flush();
    expect(adapter.current).toBe(saved);
    adapter.load = load;
    await useApp.getState().init(adapter);
    expect(useApp.getState()).toMatchObject({ status: 'ready', startupError: null, persistenceBlocked: false });
    expect(useApp.getState().account.inventory).toHaveLength(6);
  });

  it.each(['account', 'shared settings'])('bounds a stalled %s read without accepting its late result', async (stage) => {
    vi.useFakeTimers();
    try {
      const saved = JSON.stringify({ ...emptyAccount(), inventory: frags(6) });
      const adapter = new MemoryStorageAdapter(saved);
      let resolveRead!: (value: unknown) => void;
      const stalled = new Promise(resolve => { resolveRead = resolve; });
      if (stage === 'account') adapter.load = () => stalled as ReturnType<typeof adapter.load>;
      else Object.assign(adapter, { loadShared: () => stalled });
      const init = useApp.getState().init(adapter);
      await vi.advanceTimersByTimeAsync(35_001);
      await init;
      expect(useApp.getState().status).toBe('load-error');
      expect(useApp.getState().startupError).toContain('did not finish within 35 seconds');
      expect(useApp.getState().persistenceBlocked).toBe(true);
      resolveRead(stage === 'account' ? { ok: true, json: saved } : { json: null, main: null });
      await vi.advanceTimersByTimeAsync(1);
      expect(useApp.getState().status).toBe('load-error');
      expect(useApp.getState().account.inventory).toHaveLength(0);
      expect(adapter.current).toBe(saved);
    } finally { vi.useRealTimers(); }
  });

  it.each(['returned failure', 'thrown failure'])('keeps the current account when pre-restore backup has a %s', async (failure) => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    useApp.getState().addFragments(frags(6));
    await useApp.getState().flush();
    const before = structuredClone(useApp.getState().account);
    const persisted = adapter.current;
    adapter.createBackup = async () => {
      if (failure === 'thrown failure') throw new Error('Disk full');
      return { ok: false as const, error: 'Disk full' };
    };
    const result = await useApp.getState().restoreFromJson(JSON.stringify(emptyAccount()), 'empty');
    expect(result).toEqual({ ok: false, error: 'Restore stopped: backup failed. Disk full' });
    expect(useApp.getState().account).toEqual(before);
    expect(adapter.current).toBe(persisted);
  });

  it('applies and persists an automatic roster choice without making it a user-pinned recommendation', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    useApp.getState().addFragments(frags(6));
    const profile = gd.profilesByCharacter.adelheid[0];
    const config = defaultOptimizerConfig(gd, 'adelheid', profile, useApp.getState().account.settings);
    const fragment = useApp.getState().account.inventory[0];
    const before = structuredClone(useApp.getState().account);
    await useApp.getState().applyRosterPlan({ adelheid: { [fragment.slot]: fragment.id } }, { adelheid: { profileId: profile.id, name: profile.name, automatic: true, config } });
    expect(useApp.getState().account.characters.adelheid).toMatchObject({ automaticProfileId: profile.id, activeProfileId: null });
    expect(useApp.getState().account.optimizerConfigs.adelheid).toEqual(config);
    expect(useApp.getState().account.inventory).toHaveLength(before.inventory.length);
    const backups = await adapter.listBackups();
    const backup = await adapter.readBackup(backups[0].id);
    expect(backup.ok && JSON.parse(backup.json).inventory).toEqual(before.inventory);
    expect(backup.ok && JSON.parse(backup.json).optimizerConfigs).toEqual(before.optimizerConfigs);
    await useApp.getState().init(adapter);
    expect(useApp.getState().account.characters.adelheid).toMatchObject({ automaticProfileId: profile.id, activeProfileId: null });
    expect(useApp.getState().account.optimizerConfigs.adelheid).toEqual(config);
  });

  it('refuses a stale automatic plan after a user selects a recommendation', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    const profile = gd.profilesByCharacter.adelheid[0];
    useApp.getState().updateCharacter('adelheid', { activeProfileId: profile.id });
    const before = structuredClone(useApp.getState().account);
    const config = defaultOptimizerConfig(gd, 'adelheid', profile, before.settings);
    await expect(useApp.getState().applyRosterPlan({}, { adelheid: { profileId: profile.id, name: profile.name, automatic: true, config } })).rejects.toThrow('your selection was kept');
    expect(useApp.getState().account).toEqual(before);
  });

  it('does not apply roster choices or assignments when the safety backup fails', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    useApp.getState().addFragments(frags(2));
    const f = useApp.getState().account.inventory[0];
    const profile = gd.profilesByCharacter.adelheid[0];
    const before = structuredClone(useApp.getState().account);
    adapter.createBackup = async () => ({ ok: false as const, error: 'Disk full' });
    await expect(useApp.getState().applyRosterPlan({ adelheid: { [f.slot]: f.id } }, { adelheid: { profileId: profile.id, name: profile.name, automatic: true, config: defaultOptimizerConfig(gd, 'adelheid', profile, before.settings) } })).rejects.toThrow('Disk full');
    expect(useApp.getState().account.inventory).toEqual(before.inventory);
    expect(useApp.getState().account.optimizerConfigs).toEqual(before.optimizerConfigs);
    expect(useApp.getState().account.characters).toEqual(before.characters);
  });

  it('resets assignments and saved presets while preserving imported data and priority, with a restorable backup', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    const store = useApp.getState();
    store.addFragments(frags(6));
    const fragment = useApp.getState().account.inventory[0];
    store.equip('renoa', fragment.id);
    store.updateCharacter('renoa', { owned: true, locked: true, ego: 2 });
    const partnerId = store.addPartner(gd.partners[0].id);
    store.updateCharacter('renoa', { partnerInstanceId: partnerId });
    store.updateSettings({ characterOrder: ['renoa', 'adelheid'] });
    store.saveLoadout('renoa', 'Keep in backup', { [fragment.slot]: fragment.id }, 'manual');
    const before = structuredClone(useApp.getState().account);
    const result = await store.clearAllBuilds();
    const after = useApp.getState().account;
    expect(result).toMatchObject({ fragments: 1, partners: 1, savedBuilds: 1 });
    expect(after.loadouts).toEqual([]);
    expect(after.inventory).toHaveLength(before.inventory.length);
    expect(after.inventory.every(f => f.equippedBy === null)).toBe(true);
    expect(after.partners).toEqual(before.partners);
    expect(after.settings).toEqual(before.settings);
    const { partnerInstanceId: _beforeId, partner: _beforePartner, ...beforeCharacter } = before.characters.renoa;
    const { partnerInstanceId: _afterId, partner: _afterPartner, ...afterCharacter } = after.characters.renoa;
    expect(afterCharacter).toEqual(beforeCharacter);
    expect(after.characters.renoa).toMatchObject({ owned: true, locked: true, ego: 2 });
    const backups = await adapter.listBackups();
    const backup = await adapter.readBackup(backups[0].id);
    expect(backup.ok && JSON.parse(backup.json).loadouts).toEqual(before.loadouts);
    expect(backup.ok && JSON.parse(backup.json).inventory).toEqual(before.inventory);
    await useApp.getState().init(adapter);
    expect(useApp.getState().account.loadouts).toEqual([]);
  });

  it('does not reset anything when the safety backup fails', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    useApp.getState().addFragments(frags(2));
    const f = useApp.getState().account.inventory[0];
    useApp.getState().equip('renoa', f.id);
    useApp.getState().saveLoadout('renoa', 'Preserve', { [f.slot]: f.id }, 'manual');
    adapter.createBackup = async () => ({ ok: false as const, error: 'Disk full' });
    const before = structuredClone(useApp.getState().account);
    await expect(useApp.getState().clearAllBuilds()).rejects.toThrow('Disk full');
    expect(useApp.getState().account.inventory).toEqual(before.inventory);
    expect(useApp.getState().account.loadouts).toEqual(before.loadouts);
  });

  it('loads an empty store, saves changes and reads them back', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    expect(useApp.getState().status).toBe('ready');
    useApp.getState().addFragments(frags(5));
    await useApp.getState().flush();
    expect(JSON.parse(adapter.current!).inventory).toHaveLength(5);
    expect(useApp.getState().save.state).toBe('saved');
    // a fresh store instance loads the same data
    useApp.setState({ ...initial, account: emptyAccount() }, true);
    await useApp.getState().init(adapter);
    expect(useApp.getState().account.inventory).toHaveLength(5);
  });

  it('undoes and redoes inventory and equipment changes', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const list = frags(10);
    useApp.getState().addFragments(list);
    const id = list[0].id;
    useApp.getState().equip('renoa', id);
    expect(useApp.getState().account.inventory.find((f) => f.id === id)?.equippedBy).toBe('renoa');
    useApp.getState().undo();
    expect(useApp.getState().account.inventory.find((f) => f.id === id)?.equippedBy).toBeNull();
    useApp.getState().redo();
    expect(useApp.getState().account.inventory.find((f) => f.id === id)?.equippedBy).toBe('renoa');
    useApp.getState().deleteFragments([id]);
    expect(useApp.getState().account.inventory.some((f) => f.id === id)).toBe(false);
    useApp.getState().undo();
    expect(useApp.getState().account.inventory.some((f) => f.id === id)).toBe(true);
  });

  it('keeps duplicate pieces separate and locks/unlocks in bulk', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const [a] = frags(1);
    useApp.getState().addFragments([a]);
    const copyId = useApp.getState().duplicateFragment(a.id)!;
    expect(copyId).not.toBe(a.id);
    expect(useApp.getState().account.inventory).toHaveLength(2);
    useApp.getState().updateFragments([a.id, copyId], { locked: true });
    expect(useApp.getState().account.inventory.every((f) => f.locked)).toBe(true);
  });

  it('keeps deleted-piece references so saved builds show missing pieces and Undo reconnects them', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const list = frags(12);
    useApp.getState().addFragments(list);
    const shock = list.find((f) => f.slot === 'shock')!;
    const lid = useApp.getState().saveLoadout('renoa', 'L', { shock: shock.id }, 'manual');
    useApp.getState().deleteFragments([shock.id]);
    expect(useApp.getState().account.loadouts.find((l) => l.id === lid)?.slots.shock).toBe(shock.id);
    expect(useApp.getState().account.inventory.some(f => f.id === shock.id)).toBe(false);
    useApp.getState().undo();
    expect(useApp.getState().account.inventory.some(f => f.id === shock.id)).toBe(true);
  });

  it('shows a save error instead of losing data when the disk write fails', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    adapter.failNextSave = true;
    useApp.getState().addFragments(frags(2));
    await useApp.getState().flush();
    expect(useApp.getState().save.state).toBe('error');
    useApp.getState().addFragments(frags(1, 2));
    await useApp.getState().flush();
    expect(useApp.getState().save.state).toBe('saved');
    expect(JSON.parse(adapter.current!).inventory).toHaveLength(3);
  });

  it('never writes a document that would not load again', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    useApp.getState().addFragments(frags(1));
    await useApp.getState().flush();
    const before = adapter.current;
    useApp.getState().updateCharacter('renoa', { baseStats: { atk: 0, def: 0, hp: 0 } });
    await useApp.getState().flush();
    expect(useApp.getState().save.state).toBe('error');
    expect(adapter.current).toBe(before);
  });

  it('blocks saving after a failed load so the original file is not overwritten', async () => {
    const adapter = new MemoryStorageAdapter('{"schemaVersion":1,"inventory":"nope"}');
    await useApp.getState().init(adapter);
    expect(useApp.getState().status).toBe('load-error');
    expect(useApp.getState().persistenceBlocked).toBe(true);
    useApp.getState().addFragments(frags(1));
    await useApp.getState().flush();
    expect(adapter.current).toBe('{"schemaVersion":1,"inventory":"nope"}');
  });

  it('opens the newest readable backup when the saved data fails the data check, and keeps the unreadable file', async () => {
    const bad = '{"schemaVersion":1,"inventory":"nope"}';
    const adapter = new MemoryStorageAdapter(bad);
    const older = JSON.stringify({ ...emptyAccount(), inventory: frags(2, 7) });
    const newest = JSON.stringify({ ...emptyAccount(), inventory: frags(4, 8) });
    await adapter.createBackup('auto', 'old', older);
    await adapter.createBackup('manual', 'unreadable', '{"schemaVersion":1,"inventory":"nope"}');
    await adapter.createBackup('safety', 'new', newest);
    await adapter.createBackup('safety', 'broken', '{"schemaVersion":1,"inventory":"nope"}');
    await useApp.getState().init(adapter);
    const s = useApp.getState();
    // Newest backup that loads (the two broken ones are skipped), after keeping the unreadable file.
    expect(s.status).toBe('ready');
    expect(s.persistenceBlocked).toBe(false);
    expect(s.account.inventory).toHaveLength(4);
    expect(adapter.preserved).toEqual([bad]);
    expect(s.loadNotices[0]).toMatch(/could not be read/);
    expect(s.loadNotices[0]).toMatch(/newest backup/);
    await s.flush();
    expect(JSON.parse(adapter.current!).inventory).toHaveLength(4);
  });

  it('stays blocked, with no fallback, for data saved by a newer app version', async () => {
    const newer = JSON.stringify({ ...emptyAccount(), schemaVersion: 999 });
    const adapter = new MemoryStorageAdapter(newer);
    await adapter.createBackup('auto', 'old', JSON.stringify({ ...emptyAccount(), inventory: frags(2) }));
    await useApp.getState().init(adapter);
    expect(useApp.getState().status).toBe('load-error');
    expect(useApp.getState().loadError).toMatch(/newer version/);
    expect(useApp.getState().persistenceBlocked).toBe(true);
    expect(adapter.current).toBe(newer);
    expect(adapter.preserved).toEqual([]);
  });

  it('stays blocked when the unreadable file cannot be kept before opening a backup', async () => {
    const bad = '{"schemaVersion":1,"inventory":"nope"}';
    const adapter = new MemoryStorageAdapter(bad);
    await adapter.createBackup('auto', 'old', JSON.stringify({ ...emptyAccount(), inventory: frags(2) }));
    adapter.preserveUnreadable = async () => ({ ok: false, error: 'disk full' });
    await useApp.getState().init(adapter);
    expect(useApp.getState().status).toBe('load-error');
    expect(useApp.getState().loadError).toContain('disk full');
    expect(adapter.current).toBe(bad);
  });

  it('undoes and redoes a removed partner (with who had it equipped) and a deleted saved build', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const s = () => useApp.getState();
    const id = s().addPartner('kiara', { level: 50, ascend: 4, limitBreak: 1 });
    s().equipPartner('renoa', id);
    expect(s().account.characters.renoa.partnerInstanceId).toBe(id);
    s().deletePartner(id);
    expect(s().account.partners.find((p) => p.id === id)).toBeUndefined();
    expect(s().account.characters.renoa.partnerInstanceId).toBeNull();
    expect(s().past.at(-1)?.label).toMatch(/^Remove /);
    s().undo();
    expect(s().account.partners.find((p) => p.id === id)).toMatchObject({ level: 50, ascend: 4, limitBreak: 1 });
    expect(s().account.characters.renoa.partnerInstanceId).toBe(id);
    s().redo();
    expect(s().account.partners.find((p) => p.id === id)).toBeUndefined();
    expect(s().account.characters.renoa.partnerInstanceId).toBeNull();
    s().undo();
    // A character that got another partner meanwhile keeps it when an undo brings the old one back.
    s().deletePartner(id);
    const other = s().addPartner('ivy');
    s().equipPartner('renoa', other);
    s().undo();
    expect(s().account.characters.renoa.partnerInstanceId).toBe(other);

    const loadoutId = s().saveLoadout('renoa', 'My set', {}, 'manual');
    expect(s().account.loadouts.some((l) => l.id === loadoutId)).toBe(true);
    s().deleteLoadout(loadoutId);
    expect(s().account.loadouts.some((l) => l.id === loadoutId)).toBe(false);
    s().undo();
    expect(s().account.loadouts.find((l) => l.id === loadoutId)?.name).toBe('My set');
    s().redo();
    expect(s().account.loadouts.some((l) => l.id === loadoutId)).toBe(false);
  });

  it('keeps the unreadable document when starting fresh or restoring after a failed load', async () => {
    const bad = '{"schemaVersion":1,"inventory":"nope"}';
    const adapter = new MemoryStorageAdapter(bad);
    await useApp.getState().init(adapter);
    expect(useApp.getState().status).toBe('load-error');
    expect(await useApp.getState().startFresh()).toEqual({ ok: true });
    expect(adapter.preserved).toEqual([bad]);
    expect(useApp.getState().status).toBe('ready');
    expect(JSON.parse(adapter.current!).inventory).toEqual([]);

    const adapter2 = new MemoryStorageAdapter(bad);
    useApp.setState({ ...initial, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
    await useApp.getState().init(adapter2);
    const good = JSON.stringify({ ...emptyAccount(), inventory: frags(2) });
    expect(await useApp.getState().restoreFromJson(good, 'b1')).toEqual({ ok: true });
    expect(adapter2.preserved).toEqual([bad]);
    expect(JSON.parse(adapter2.current!).inventory).toHaveLength(2);
  });

  it('changes nothing when the unreadable document cannot be kept', async () => {
    const bad = '{"schemaVersion":1,"inventory":"nope"}';
    const adapter = new MemoryStorageAdapter(bad);
    adapter.preserveUnreadable = async () => ({ ok: false, error: 'disk full' });
    await useApp.getState().init(adapter);
    const res = await useApp.getState().startFresh();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('disk full');
    expect(useApp.getState().status).toBe('load-error');
    expect(adapter.current).toBe(bad);
  });

  it('manages the partner collection and equipped partners, and keeps them in saves and backups', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    const s = () => useApp.getState();
    const kiara = s().addPartner('kiara', { level: 50, ascend: 4, limitBreak: 1 });
    expect(s().account.partners[0]).toMatchObject({ partnerId: 'kiara', level: 50, ascend: 4, limitBreak: 1 });
    s().equipPartner('renoa', kiara);
    expect(s().account.characters.renoa.partnerInstanceId).toBe(kiara);
    // Equipping elsewhere without "move" leaves both (the app flags it); with move it is taken off Renoa.
    s().equipPartner('luke', kiara, true);
    expect(s().account.characters.renoa.partnerInstanceId).toBeNull();
    expect(s().account.characters.luke.partnerInstanceId).toBe(kiara);
    s().updatePartner(kiara, { limitBreak: 4 });
    expect(s().account.partners[0].limitBreak).toBe(4);
    await s().flush();
    const saved = JSON.parse(adapter.current!);
    expect(saved.partners).toHaveLength(1);
    expect(saved.characters.luke.partnerInstanceId).toBe(kiara);
    const backup = await s().createBackup('with partners');
    expect(backup).not.toBeNull();
    s().deletePartner(kiara);
    expect(s().account.partners).toHaveLength(0);
    expect(s().account.characters.luke.partnerInstanceId).toBeNull();
    const read = await adapter.readBackup(backup!.id);
    if (!read.ok) throw new Error(read.error);
    expect(await s().restoreFromJson(read.json, backup!.id)).toEqual({ ok: true });
    expect(s().account.partners).toHaveLength(1);
    expect(s().account.characters.luke.partnerInstanceId).toBe(kiara);
  });

  it('loads saved files from before partners existed', async () => {
    const old = JSON.stringify({ schemaVersion: 1, savedAt: new Date().toISOString(), appVersion: '1.0.0', inventory: [], characters: { renoa: { characterId: 'renoa' } } });
    await useApp.getState().init(new MemoryStorageAdapter(old));
    expect(useApp.getState().status).toBe('ready');
    expect(useApp.getState().account.partners).toEqual([]);
    expect(useApp.getState().account.characters.renoa.partnerInstanceId).toBeNull();
  });

  it('makes a safety backup before applying an import', async () => {
    const adapter = new MemoryStorageAdapter();
    await useApp.getState().init(adapter);
    useApp.getState().addFragments(frags(3));
    const text = JSON.stringify(frags(4, 9).map((f) => ({ slot: f.slot, set: gd.setById[f.setId].name, rarity: f.rarity, level: f.level, main: f.mainStat, subs: f.substats })));
    const res = planImport(gd, useApp.getState().account, text, 'more.json');
    if (!res.ok) throw new Error(res.error);
    const summary = await useApp.getState().applyImportPlan(res.plan, { mode: 'merge', identical: 'skip', importEquipment: false });
    expect(summary.added).toBe(4);
    const backups = await adapter.listBackups();
    expect(backups.some((b) => b.kind === 'pre-import')).toBe(true);
    expect(useApp.getState().account.inventory).toHaveLength(7);
    expect(useApp.getState().account.importHistory[0].added).toBe(4);
  });
});

describe('sample roster', () => {
  it('marks the example roster owned when loading sample data into an empty account', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    expect(useApp.getState().loadSampleData()).toBe(240);
    const account = useApp.getState().account;
    expect(Object.values(account.characters).filter((c) => c.owned)).toHaveLength(gd.characters.length);
    expect(account.inventory.every((f) => f.source.kind === 'sample')).toBe(true);
  });
  it('preserves an existing real roster when adding sample fragments', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const id = gd.characters[0].id;
    useApp.getState().updateCharacter(id, { owned: true, level: 40 });
    const before = structuredClone(useApp.getState().account.characters);
    useApp.getState().loadSampleData();
    expect(useApp.getState().account.characters).toEqual(before);
  });
});
