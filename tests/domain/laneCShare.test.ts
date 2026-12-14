import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { buildExport, EXPORT_FORMAT, exportFileName } from '@/domain/io/exportFormat';
import { applyImport, fragmentKey, planImport } from '@/domain/io/importer';
import { allKeys, SHARE_FORMAT } from '@/domain/io/shareExport';
import { planShareImport } from '@/domain/io/shareImport';
import { emptyAccount } from '@/persistence/schema';
import type { Fragment } from '@/domain/types';

const gd = bundledGameData();
const T = '2026-01-02T03:04:05.000Z';

/** An account full of identifying things: game ids, Sync identity, import ids, history, partner cards, notes, owners. */
function identifiedAccount() {
  const a = emptyAccount();
  const piece = (id: string, level: number, over: Partial<Fragment> = {}): Fragment => ({
    id,
    slot: 'shock',
    setId: 'black-wing',
    rarity: 'legendary',
    level,
    mainStat: { stat: 'atkFlat', value: 22 },
    substats: [{ stat: 'critRate', value: 4, rolls: 2 }, { stat: 'critDmg', value: 12, rolls: 3 }],
    locked: true,
    favorite: true,
    equippedBy: 'renoa',
    reservedFor: 'luke',
    tags: ['mine'],
    notes: 'from my main account SECRETNOTE',
    source: { kind: 'import', importId: 'IMPORTID-777', at: T },
    gameUid: 'GAMEUID-900001',
    createdAt: T,
    updatedAt: T,
    ...over,
  });
  a.inventory = [piece('hubczn-900001', 5), piece('hubczn-900002', 5, { gameUid: 'GAMEUID-900002' }), piece('hubczn-900003', 0, { slot: 'ideal', setId: 'conquerors-aspect', mainStat: { stat: 'critRate', value: 4.5 }, substats: [], gameUid: 'GAMEUID-900003' })];
  a.loadouts = [{ id: 'loadout-1', characterId: 'renoa', name: 'Burst build', slots: { shock: 'hubczn-900001' }, origin: 'manual', notes: 'private SECRETNOTE', createdAt: T, updatedAt: T }];
  a.settings.accountSyncIdentity = { account: 'ACCOUNT-NAME-XYZ', region: 'global' };
  a.settings.lastManualBackupAt = T;
  a.importHistory = [{ id: 'h1', at: T, fileName: 'Game sync (global)', format: 'hub-czn', added: 3, updated: 0, skipped: 0, errors: 0 }];
  a.partners = [{ id: 'p1', partnerId: 'kiara', level: 60, ascend: 5, limitBreak: 2, locked: false, notes: 'PARTNERNOTE', gameUid: 'PARTNER-UID-5', createdAt: T, updatedAt: T }];
  a.characters.renoa = { characterId: 'renoa', owned: true, notes: 'CHARNOTE', ownedAt: T } as never;
  return a;
}

describe('Lane C Q36: "Export for a friend" (share kind)', () => {
  it('uses the same envelope text as the main export format', () => {
    expect(SHARE_FORMAT).toBe(EXPORT_FORMAT);
    expect(exportFileName('share')).toMatch(/^czno-share-\d{8}-\d{4}\.json$/);
  });

  it('leaves nothing that identifies the account: no game id, Sync identity, import id, history, partner, note or owner', () => {
    const account = identifiedAccount();
    const env = buildExport('share', account, gd);
    expect(env.kind).toBe('share');
    const text = JSON.stringify(env);
    for (const needle of ['GAMEUID', 'hubczn', 'ACCOUNT-NAME', 'IMPORTID', 'Game sync', 'PARTNER', 'SECRETNOTE', 'CHARNOTE', 'loadout-1', 'accountSyncIdentity', 'importHistory', 'lastManualBackupAt']) expect(text).not.toContain(needle);
    const keys = allKeys(env);
    for (const k of ['gameUid', 'accountSyncIdentity', 'importId', 'importHistory', 'partners', 'characters', 'settings', 'account', 'savedAt']) expect(keys.has(k)).toBe(false);
    // Nobody wears the pieces and the personal marks are gone.
    for (const f of env.data.inventory as Fragment[]) expect(f).toMatchObject({ equippedBy: null, reservedFor: null, locked: false, favorite: false, tags: [], notes: '', createdAt: env.exportedAt, source: { kind: 'manual', at: env.exportedAt } });
    // The pieces themselves and the build are kept (ids are made from content).
    expect(env.data.inventory as Fragment[]).toHaveLength(3);
    const ids = (env.data.inventory as Fragment[]).map((f) => f.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id) => id.startsWith('share-'))).toBe(true);
    const loadout = (env.data.loadouts as { slots: Record<string, string>; name: string; notes: string }[])[0];
    expect(loadout.name).toBe('Burst build');
    expect(loadout.notes).toBe('');
    expect(ids).toContain(loadout.slots.shock);
    // The same account exports the same piece ids again (ids come from the pieces, not from chance).
    expect((buildExport('share', account, gd).data.inventory as Fragment[]).map((f) => f.id)).toEqual(ids);
  });

  it('imports back into another account: same pieces, builds point at them, and a second import adds nothing', () => {
    const src = identifiedAccount();
    const text = JSON.stringify(buildExport('share', src, gd));
    const friend = emptyAccount();
    const r = planShareImport(gd, friend, text, 'czno-share.json');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.counts).toMatchObject({ total: 3, new: 3, invalid: 0 });
    expect(r.plan.loadouts).toHaveLength(1);
    const { account, summary } = applyImport(friend, r.plan, { mode: 'merge', identical: 'skip', importEquipment: true });
    expect(summary).toMatchObject({ added: 3, loadouts: 1 });
    expect(account.inventory.map(fragmentKey).sort()).toEqual(src.inventory.map(fragmentKey).sort());
    expect(account.inventory.every((f) => f.equippedBy === null && !f.gameUid)).toBe(true);
    const have = new Set(account.inventory.map((f) => f.id));
    expect(Object.values(account.loadouts[0].slots).every((id) => have.has(id!))).toBe(true);
    // No identifying text ended up in the friend's account either.
    expect(JSON.stringify(account)).not.toMatch(/GAMEUID|hubczn|ACCOUNT-NAME|IMPORTID|SECRETNOTE/);
    // Importing the same file again finds the same pieces: nothing new.
    const again = planShareImport(gd, account, text, 'czno-share.json');
    expect(again.ok && again.plan.counts).toMatchObject({ new: 0, unchanged: 3 });
  });

  it('a saved build uses the friend\'s own piece when it has the same stats under another id', () => {
    const src = identifiedAccount();
    const text = JSON.stringify(buildExport('share', src, gd));
    const friend = emptyAccount();
    friend.inventory = [{ ...src.inventory[0], id: 'my-own-piece', gameUid: undefined, equippedBy: null }];
    const r = planShareImport(gd, friend, text, 'czno-share.json');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.counts.identical).toBeGreaterThan(0);
    expect(Object.values(r.plan.loadouts![0].slots)).toEqual(['my-own-piece']);
  });

  it('refuses other files with a clear message, and a normal import still tells a share file apart from a backup', () => {
    expect(planShareImport(gd, emptyAccount(), 'nope', 'x.json')).toMatchObject({ ok: false });
    expect(planShareImport(gd, emptyAccount(), JSON.stringify({ format: EXPORT_FORMAT, kind: 'backup', version: 1, data: {} }), 'x.json')).toMatchObject({ ok: false });
    expect(planShareImport(gd, emptyAccount(), JSON.stringify({ format: EXPORT_FORMAT, kind: 'share', version: 9, data: {} }), 'x.json')).toMatchObject({ ok: false, error: expect.stringMatching(/newer version/) });
    // The ordinary importer does not know the new kind: the Import page routes it to planShareImport.
    const plain = planImport(gd, emptyAccount(), JSON.stringify({ format: EXPORT_FORMAT, kind: 'share', version: 1, data: {} }), 'x.json');
    expect(plain.ok).toBe(false);
  });
});
