import { beforeEach, describe, expect, it } from 'vitest';
import { useApp } from '@/state/store';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { generateFragments } from '@/domain/inventory/sample';
import { bundledGameData } from '@/domain/gameData';

const gd = bundledGameData();
const initial = useApp.getState();
beforeEach(() => {
  useApp.setState({ ...initial, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false, save: { state: 'idle', at: null, error: null } }, true);
});
const frags = (n: number) => generateFragments(gd, { count: n, seed: 3, levels: 'max' }).map((f, i) => ({ ...f, id: `b-${i}` }));

async function setup() {
  const adapter = new MemoryStorageAdapter();
  await useApp.getState().init(adapter);
  const s = useApp.getState();
  s.addFragments(frags(6));
  const f = useApp.getState().account.inventory[0];
  s.equip('renoa', f.id);
  const pid = s.addPartner(gd.partners[0].id);
  s.updateCharacter('renoa', { partnerInstanceId: pid });
  s.saveLoadout('renoa', 'Boss', { [f.slot]: f.id }, 'manual');
  s.saveLoadout('renoa', 'Farm', { [f.slot]: f.id }, 'manual');
  return { f, pid };
}

describe('Q5: Undo for Reset all builds covers fragments, partners and saved builds', () => {
  it('one undo brings back the worn pieces, the equipped partner and every saved build; redo resets again', async () => {
    const { f, pid } = await setup();
    const before = structuredClone(useApp.getState().account);
    await useApp.getState().clearAllBuilds();
    let a = useApp.getState().account;
    expect(a.loadouts).toEqual([]);
    expect(a.characters.renoa.partnerInstanceId).toBeNull();
    useApp.getState().undo();
    a = useApp.getState().account;
    expect(a.inventory.find((x) => x.id === f.id)?.equippedBy).toBe('renoa');
    expect(a.characters.renoa.partnerInstanceId).toBe(pid);
    expect(a.characters.renoa.partner).toEqual(before.characters.renoa.partner);
    expect(a.loadouts.map((l) => l.name)).toEqual(['Boss', 'Farm']);
    expect(a.loadouts).toEqual(before.loadouts);
    useApp.getState().redo();
    a = useApp.getState().account;
    expect(a.loadouts).toEqual([]);
    expect(a.characters.renoa.partnerInstanceId).toBeNull();
    expect(a.inventory.every((x) => x.equippedBy === null)).toBe(true);
  });

  it('is a single undo step even when no fragment was worn (only a saved build)', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const s = useApp.getState();
    s.addFragments(frags(2));
    const f = useApp.getState().account.inventory[0];
    s.saveLoadout('renoa', 'Only build', { [f.slot]: f.id }, 'manual');
    const pastBefore = useApp.getState().past.length;
    await useApp.getState().clearAllBuilds();
    expect(useApp.getState().past.length).toBe(pastBefore + 1);
    useApp.getState().undo();
    expect(useApp.getState().account.loadouts.map((l) => l.name)).toEqual(['Only build']);
  });

  it('adds no undo step when there is nothing to reset', async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    const pastBefore = useApp.getState().past.length;
    await useApp.getState().clearAllBuilds();
    expect(useApp.getState().past.length).toBe(pastBefore);
  });
});
