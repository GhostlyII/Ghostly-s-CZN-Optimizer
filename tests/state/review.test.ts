import { beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { generateFragments } from '@/domain/inventory/sample';
import { bundledGameData } from '@/domain/gameData';
import { resetAllBuilds } from '@/ui/resetBuilds';
import { applyCopiedSettings } from '@/ui/copySettingsUndo';
import { defaultOptimizerConfig, type OptimizerConfig } from '@/domain/optimizer/prepare';

const gd = bundledGameData();
const initial = useApp.getState();
beforeEach(() => {
  useApp.setState({ ...initial, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false, save: { state: 'idle', at: null, error: null } }, true);
  useUi.setState({ toasts: [] });
});
const frags = (n: number) => generateFragments(gd, { count: n, seed: 3, levels: 'max' }).map((f, i) => ({ ...f, id: `r-${i}` }));

async function setupWorn() {
  await useApp.getState().init(new MemoryStorageAdapter());
  const s = useApp.getState();
  s.addFragments(frags(4));
  const f = useApp.getState().account.inventory[0];
  s.equip('renoa', f.id);
  const pid = s.addPartner(gd.partners[0].id);
  s.updateCharacter('renoa', { partnerInstanceId: pid });
  s.saveLoadout('renoa', 'Boss', { [f.slot]: f.id }, 'manual');
  return { f, pid };
}

describe('review 1: Reset all builds is one undo step even when the history is full', () => {
  it('keeps fragments, partner and saved builds in one step at the 100-step cap', async () => {
    const { f, pid } = await setupWorn();
    const filler = Array.from({ length: 100 }, (_, i) => ({ label: `filler ${i}`, before: new Map(), after: new Map() }));
    useApp.setState({ past: filler });
    await useApp.getState().clearAllBuilds();
    const { past } = useApp.getState();
    expect(past).toHaveLength(100);
    expect(past.filter((p) => p.label === 'Clear all builds')).toHaveLength(1);
    expect(past[99].extra?.reset).toBeTruthy();
    expect(past[98].label).toBe('filler 99'); // the filler below was not turned into the reset step
    useApp.getState().undo();
    const a = useApp.getState().account;
    expect(a.inventory.find((x) => x.id === f.id)?.equippedBy).toBe('renoa');
    expect(a.characters.renoa.partnerInstanceId).toBe(pid);
    expect(a.loadouts.map((l) => l.name)).toEqual(['Boss']);
    expect(useApp.getState().past).toHaveLength(99);
  });
});

describe('review 2: the toast Undo of Reset all builds only undoes the reset itself', () => {
  async function reset() {
    const realConfirm = useUi.getState().confirm;
    useUi.setState({ confirm: async () => true });
    await resetAllBuilds();
    useUi.setState({ confirm: realConfirm });
    return useUi.getState().toasts.find((t) => /Builds reset/.test(t.text))!;
  }

  it('undoes while the reset is the latest step', async () => {
    const { f } = await setupWorn();
    const toast = await reset();
    toast.action!.run();
    expect(useApp.getState().account.inventory.find((x) => x.id === f.id)?.equippedBy).toBe('renoa');
    expect(useApp.getState().account.loadouts).toHaveLength(1);
  });

  it('does nothing but explain when something else was done after the reset', async () => {
    const { f } = await setupWorn();
    const toast = await reset();
    useApp.getState().equip('luke', useApp.getState().account.inventory[1].id); // another undoable change within the 9 s
    const pastBefore = useApp.getState().past.length;
    toast.action!.run();
    const s = useApp.getState();
    expect(s.past).toHaveLength(pastBefore); // nothing was undone
    expect(s.account.inventory.find((x) => x.id === f.id)?.equippedBy).toBeNull();
    expect(s.account.inventory[1].equippedBy).toBe('luke');
    expect(s.account.loadouts).toHaveLength(0);
    expect(useUi.getState().toasts.some((t) => /can no longer be undone from here/.test(t.text) && /Backups/.test(t.text))).toBe(true);
  });
});

describe('review 3: Undo of "Copy settings" keeps a character on the recommended defaults', () => {
  const cfg = (): OptimizerConfig => defaultOptimizerConfig(gd, 'renoa', gd.profilesByCharacter.renoa?.[0] ?? null);

  it('removes the saved entry when the target had none, and clearOptimizerConfig is additive', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const copied = cfg();
    const undo = applyCopiedSettings('adelheid', copied, cfg());
    expect('adelheid' in useApp.getState().account.optimizerConfigs).toBe(true);
    expect(undo()).toBe(true);
    expect('adelheid' in useApp.getState().account.optimizerConfigs).toBe(false);
    useApp.getState().clearOptimizerConfig('nobody'); // harmless
  });

  it('puts the old saved settings back when the target had some', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const old = { ...cfg(), searchNote: 'old' } as unknown as OptimizerConfig;
    useApp.getState().setOptimizerConfig('adelheid', old);
    const undo = applyCopiedSettings('adelheid', cfg(), cfg());
    expect(undo()).toBe(true);
    expect(useApp.getState().account.optimizerConfigs.adelheid).toBe(old);
  });

  it('does nothing when the saved settings changed after the copy', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const undo = applyCopiedSettings('adelheid', cfg(), cfg());
    const changed = { ...cfg(), searchNote: 'changed later' } as unknown as OptimizerConfig;
    useApp.getState().setOptimizerConfig('adelheid', changed);
    expect(undo()).toBe(false);
    expect(useApp.getState().account.optimizerConfigs.adelheid).toBe(changed);
  });
});
