// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { buildExport } from '@/domain/io/exportFormat';
import { applyImport, planImport } from '@/domain/io/importer';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { clampGoalValue } from '@/ui/pages/OptimizerPage';
import { forgetLastImport, rememberLastImport, undoableImport } from '@/ui/phase4/undoImport';

const summary = { added: 0, updated: 0, skipped: 0, invalid: 0, unequipped: 0, profiles: 0, loadouts: 0, messages: [] as string[] };

describe('review fixes after the full pass', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    forgetLastImport();
  });

  it('Replace inventory from a backup writes every piece the preview showed, even one the compare plan would call invalid', async () => {
    const gd = useApp.getState().gd;
    const text = JSON.stringify([{ slot: 'Shock', set: 'Black Wing', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [['Crit Rate', 2], ['Crit DMG', 4], ['ATK%', 1.3], ['HP', 12]] }]);
    const seed = planImport(gd, useApp.getState().account, text, 'seed.json');
    if (!seed.ok) throw new Error(seed.error);
    await useApp.getState().applyImportPlan(seed.plan, { mode: 'merge', identical: 'skip', importEquipment: false });
    const account = useApp.getState().account;
    const broken = { ...account.inventory[0], id: 'odd-piece', setId: 'a-set-this-game-data-does-not-have' };
    const backup = buildExport('backup', { ...account, inventory: [account.inventory[0], broken] }, gd);
    const res = planImport(gd, account, JSON.stringify(backup), 'backup.json');
    if (!res.ok) throw new Error(res.error);
    const out = applyImport(account, res.plan, { mode: 'replace-inventory', identical: 'skip', importEquipment: false });
    expect(out.account.inventory.map((f) => f.id)).toContain('odd-piece');
    expect(out.account.inventory).toHaveLength(2);
    expect(out.summary.invalid).toBe(0);
  });

  it('Undo import is dropped once Optimizer goals or settings change after the import', () => {
    const { account } = useApp.getState();
    rememberLastImport('x.json', summary, account);
    expect(undoableImport(account)).not.toBeNull();
    expect(undoableImport({ ...account, optimizerConfigs: { ...account.optimizerConfigs, someone: {} } })).toBeNull();
    rememberLastImport('x.json', summary, account);
    expect(undoableImport({ ...account, settings: { ...account.settings } })).toBeNull();
  });

  it('a stat goal rounds toward the stricter side and never loosens what was typed', () => {
    expect(clampGoalValue('atk', 1500.4, 'min')).toBe(1501);
    expect(clampGoalValue('atk', 1500.6, 'max')).toBe(1500);
    expect(clampGoalValue('critDmg', 33.3, 'min')).toBe(33.3);
    expect(clampGoalValue('critDmg', 33.34, 'min')).toBe(33.4);
    expect(clampGoalValue('critDmg', 33.36, 'max')).toBe(33.3);
  });
});
