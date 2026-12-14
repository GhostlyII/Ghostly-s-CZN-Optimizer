// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { estimateColumn } from '@/domain/relics/damageEstimate';
import { kitAbilities, kitOf, mainCard } from '@/domain/relics/kit';
import { relicData } from '@/domain/relics/relics';
import { relicCompareRows } from '@/domain/relics/rosterPicks';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

const gd = bundledGameData();
const est = (id: string) => { const kit = kitOf(id); const card = mainCard(kit); return { name: id, kit, card, abilities: kitAbilities(kit, card ? [card] : []), ap: 3, enemies: 1 }; };
const input = { atk: 1000, def: 600, baseDef: 400, critRate: 50, critDmg: 150, elemental: 0, extraDmg: 0, dotDmg: 0, atkCoefficient: 0.36, defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier' as const, shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '' };
const dt = (types: Record<string, string>) => ({ types: Object.keys(types), getData: (k: string) => types[k] ?? '', setData: () => undefined, dropEffect: 'copy', effectAllowed: 'all' });

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('5.0.126', () => {
  it('5.0.133 (replaces #170 / #189): no Season row; a Found in row says the Chaos world, General or Sortie', () => {
    const found = (i: (typeof relicData.items)[number]) => relicCompareRows(i, i).find((r) => r.label === 'Found in');
    expect(relicData.items.every((i) => !relicCompareRows(i, i).some((r) => r.label === 'Season'))).toBe(true);
    expect(found(relicData.items.find((i) => i.id === 'eq_ds05_002')!)?.a).toBe('Celestial Bulwark');
    expect(found(relicData.items.find((i) => !i.sortieOnly && !(i.chaosWorlds ?? []).length)!)?.a).toBe('General');
    expect(found(relicData.items.find((i) => i.sortieOnly)!)?.a).toBe('Sortie');
  });

  it('#171 (5.0.127): Consecrated Halo changes the shield row only; a heal stem the heal row of a healer', () => {
    const halo = estimateColumn(relicData.items.find((i) => i.id === 'eq_p_dll_004')!, input, est('adelheid'));
    expect(halo.marks.shield).toBe(true);
    expect(halo.marks.normal).toBeFalsy();
    expect(estimateColumn(relicData.items.find((i) => i.id === 'eq_g02_006')!, input, est('nia')).marks.heal).toBe(true);
  });

  it('#172: the comparison base is the build without the piece', () => {
    const none = estimateColumn(null, input, est('adelheid'));
    const weapon = relicData.items.find((i) => i.slot === 'weapon')!;
    expect(estimateColumn(weapon, input, est('adelheid')).rows.normal!).toBeGreaterThan(none.rows.normal!);
  });

  it('#171 / #172 in the panel: shield armor for Adelheid shows the Shield row with a difference in the first column (and damage rows, her damage is Defense-Based)', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    const halo = relicData.items.find((i) => i.id === 'eq_p_dll_004')!;
    const other = relicData.items.find((i) => i.slot === halo.slot && i.id !== halo.id && i.lines.length > 0 && i.lines.every((l) => /shield/i.test(l.text) && !/damage|attack|crit/i.test(l.text)));
    // Start a comparison with Halo by dropping it on the empty-panel drop bar substitute: use the Compare button if visible, else drop.
    await user.type(screen.getByTestId('relic-search'), halo.name);
    const btn = document.querySelector(`[data-testid="relic-compare-${halo.id}"]`) as HTMLElement | null;
    expect(btn).not.toBeNull();
    await user.click(btn!);
    await pickSearch(screen.getByTestId('relic-damage-who'), 'adelheid');
    if (other) fireEvent.drop(screen.getByTestId('relic-compare-add'), { dataTransfer: dt({ 'text/x-czno-relic': other.id }) });
    // 5.0.127: Adelheid's damage is Defense-Based, so a shield armor's 5-star Defense raises it and the damage rows show.
    expect(screen.queryByTestId('relic-damage-normal')).not.toBeNull();
    expect(screen.getByTestId('relic-damage-shield')).toBeInTheDocument();
    expect(screen.getByTestId('relic-damage-shield').querySelector('[data-testid="relic-diff"]')).not.toBeNull(); // column 1 shows +N / %
    expect(screen.queryByTestId('relic-baseline')).toBeNull(); // 5.0.127 (the owner #188): no 'no relic: N' label
    await user.click(screen.getByTestId('relic-compare-clear'));
  });

  it('#180 and the capture removal: no "of the recommended build" text, no battle capture anywhere', () => {
    const root = resolve(__dirname, '..', '..');
    expect(readFileSync(resolve(root, 'src/ui/pages/DashboardPage.tsx'), 'utf8')).not.toContain('of the recommended build');
    for (const f of ['src/ui/components/AccountSync.tsx', 'src-tauri/src/account_sync.rs', 'account-sync/account_addon.py', 'account-sync/test_account_addon.py']) {
      expect(readFileSync(resolve(root, f), 'utf8'), f).not.toMatch(/battle[-_ ]?capture|BattleCapture|battleCapture/i);
    }
  });
});
