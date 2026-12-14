import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useApp } from '@/state/store';
import { ElectronStorageAdapter, MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount, parseAccount, SETTINGS_DEFAULTS_VERSION } from '@/persistence/schema';
import { applyShared, extractShared } from '@/persistence/shared';
import { editKey } from '@/domain/gameData/edits';

const initial = useApp.getState();

/** A profile's storage plus the file every profile shares (as the desktop app keeps them). */
class ProfileAdapter extends MemoryStorageAdapter {
  constructor(initialJson: string | null, public shared: { json: string | null; main: string | null }) {
    super(initialJson);
  }
  async loadShared() {
    return { json: this.shared.json, main: this.shared.main };
  }
  async saveShared(json: string) {
    this.shared.json = json;
  }
}

const accountWith = (patch: Partial<ReturnType<typeof emptyAccount>['settings']>, edits?: Record<string, number>) => {
  const a = emptyAccount();
  return { ...a, settings: { ...a.settings, ...patch }, ...(edits ? { gameDataEdits: edits } : {}) };
};

beforeEach(() => {
  useApp.setState({ ...initial, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false, save: { state: 'idle', at: null, error: null } }, true);
});

describe('settings shared by every profile (2026-10-24)', () => {
  it('keeps look, consents, calculation model and game-data edits; leaves account data out', () => {
    const a = { ...accountWith({ theme: 'eye-saver', critModel: 'bonusAddedToOne', characterOrder: ['olga'] }, { [editKey.character('renoa', 'atk')]: 500 }) };
    const s = extractShared(a);
    expect(s.settings.theme).toBe('eye-saver');
    expect(s.settings.critModel).toBe('bonusAddedToOne');
    expect('characterOrder' in s.settings).toBe(false);
    expect(s.gameDataEdits).toEqual({ 'character:renoa:atk': 500 });
    // Applied to another profile: shared values come in, its own account data stays.
    const other = applyShared(accountWith({ theme: 'dark', characterOrder: ['rin'] }), s);
    expect(other.settings.theme).toBe('eye-saver');
    expect(other.settings.characterOrder).toEqual(['rin']);
    expect(other.gameDataEdits).toEqual({ 'character:renoa:atk': 500 });
  });

  it('migrates old Light and Paper to Eye-saver and preserves explicit Dark and High contrast', () => {
    for (const [previous, expected, version] of [['light', 'eye-saver', 1], ['paper', 'eye-saver', 2], ['dark', 'dark', 2], ['high-contrast', 'high-contrast', 2]] as const) {
      const account = emptyAccount();
      const raw = { ...account, settings: { ...account.settings, defaultsVersion: version, theme: previous } };
      expect(parseAccount(raw)).toMatchObject({
        ok: true,
        value: { account: { settings: { theme: expected, defaultsVersion: SETTINGS_DEFAULTS_VERSION } } },
      });
    }
    const shared = { version: 1, settings: { theme: 'light' } };
    expect(applyShared(emptyAccount(), shared).settings.theme).toBe('eye-saver');
    expect(applyShared(emptyAccount(), { ...shared, settings: { theme: 'paper' } }).settings.theme).toBe('eye-saver');
  });

  it('shares the showcase picture framing; an invalid framing is ignored (2026-10-29)', () => {
    const framing = { orlea: { x: 0.54, y: 0.2, zoom: 1.6 } };
    const s = extractShared(accountWith({ showcaseFraming: framing }));
    expect(applyShared(accountWith({}), s).settings.showcaseFraming).toEqual(framing);
    const bad = { version: 1, settings: { showcaseFraming: { orlea: { x: 2, y: 0, zoom: 9 } } } };
    expect(applyShared(accountWith({}), bad).settings.showcaseFraming).toEqual({});
  });

  it('ignores broken shared values one by one', () => {
    const a = applyShared(emptyAccount(), { version: 1, settings: { theme: 'purple', zoom: 1.5 }, gameDataEdits: { x: 'nope', 'formula:baseCritRate': 4 } });
    expect(a.settings.theme).toBe('dark');
    expect(a.settings.zoom).toBe(1.5);
    expect(a.gameDataEdits).toEqual({ 'formula:baseCritRate': 4 });
  });

  it("first run takes Main's values; a new empty profile gets them, including the edits in the game data", async () => {
    const main = JSON.stringify(accountWith({ theme: 'eye-saver' }, { [editKey.formula('baseCritRate')]: 5 }));
    const adapter = new ProfileAdapter(null, { json: null, main });
    await useApp.getState().init(adapter);
    const st = useApp.getState();
    expect(st.account.settings.theme).toBe('eye-saver');
    expect(st.gd.formulas.baseCritRate.value).toBe(5);
    expect(JSON.parse(adapter.shared.json!).settings.theme).toBe('eye-saver');
  });

  it('a change in one profile is written to the shared file', async () => {
    const adapter = new ProfileAdapter(JSON.stringify(accountWith({})), { json: JSON.stringify(extractShared(accountWith({}))), main: null });
    await useApp.getState().init(adapter);
    useApp.getState().updateSettings({ theme: 'eye-saver' });
    await useApp.getState().flush();
    expect(JSON.parse(adapter.shared.json!).settings.theme).toBe('eye-saver');
  });
});


describe('shared save failures', () => {
  it('reports a failed shared write and retries unchanged settings on explicit flush', async () => {
    const adapter = new ProfileAdapter(JSON.stringify(accountWith({})), { json: JSON.stringify(extractShared(accountWith({}))), main: null });
    await useApp.getState().init(adapter);
    const save = adapter.saveShared.bind(adapter);
    const write = vi.spyOn(adapter, 'saveShared').mockRejectedValueOnce(new Error('Disk is full')).mockImplementation(save);
    useApp.getState().updateSettings({ theme: 'eye-saver' });
    await useApp.getState().flush();
    expect(useApp.getState().save).toMatchObject({ state: 'error', error: expect.stringContaining('Account saved, but shared settings') });
    expect(JSON.parse(adapter.current!).settings.theme).toBe('eye-saver');
    expect(JSON.parse(adapter.shared.json!).settings.theme).toBe('dark');
    await useApp.getState().flush();
    expect(write).toHaveBeenCalledTimes(2);
    expect(useApp.getState().save.state).toBe('saved');
    expect(JSON.parse(adapter.shared.json!).settings.theme).toBe('eye-saver');
    await useApp.getState().init(adapter);
    expect(useApp.getState().account.settings.theme).toBe('eye-saver');
  });

  it('does not discard a native ok:false shared-write reply', async () => {
    const adapter = new ElectronStorageAdapter({ storage: { saveShared: async () => ({ ok: false, error: 'Permission denied' }) } } as never);
    await expect(adapter.saveShared('{}')).rejects.toThrow('Permission denied');
  });

  it('keeps persistence blocked when first-time shared migration cannot be saved, and can retry', async () => {
    const adapter = new ProfileAdapter(null, { json: null, main: JSON.stringify(accountWith({ theme: 'eye-saver' })) });
    const save = adapter.saveShared.bind(adapter);
    vi.spyOn(adapter, 'saveShared').mockRejectedValueOnce(new Error('Permission denied')).mockImplementation(save);
    await useApp.getState().init(adapter);
    expect(useApp.getState().status).toBe('load-error');
    expect(useApp.getState().persistenceBlocked).toBe(true);
    expect(adapter.current).toBeNull();
    await useApp.getState().init(adapter);
    expect(useApp.getState().status).toBe('ready');
    expect(useApp.getState().account.settings.theme).toBe('eye-saver');
  });
});
