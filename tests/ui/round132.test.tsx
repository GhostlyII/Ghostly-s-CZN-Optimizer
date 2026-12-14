// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { estimateColumn, type EstimateInput, type KitInput } from '@/domain/relics/damageEstimate';
import { enemyLevel, MAX_ENEMY_LEVEL } from '@/domain/relics/enemyDefense';
import { kitAbilities, kitOf, mainCard } from '@/domain/relics/kit';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { DataPage } from '@/ui/pages/DataPage';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { pickSearch } from '../helpers/searchSelect';

/**
 * 5.0.132 (the owner, 2026-11-28, after a Discord question about enemy defense): "I want accuracy and ways users can see our damage formula".
 */
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const input: EstimateInput = {
  atk: 1000, def: 800, baseDef: 500, critRate: 50, critDmg: 150, elemental: 36, extraDmg: 0, dotDmg: 0, atkCoefficient: 0.36,
  defBased: { atkCoefficient: 0.3, defCoefficient: 2.1 }, weaknessMultiplier: 1.25, critModel: 'displayedIsTotalMultiplier',
  shieldCoefficient: 0.3, additionalDefEfficiency: 0.5, egoType: '',
};
const kitInput = (id: string): KitInput => {
  const kit = kitOf(id);
  const c = mainCard(kit)!;
  return { name: gd.characterById[id]?.name ?? id, kit, card: c, abilities: kitAbilities(kit, [c]), ap: 3, enemies: 1 };
};

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
});
afterEach(() => cleanup());

describe('5.0.132 enemy defense from the game data', () => {
  it("has the game's 200 enemy levels (level 135: DEF 294, x0.3357; level 170: x0.3226)", () => {
    expect(MAX_ENEMY_LEVEL).toBe(200);
    expect(enemyLevel(135)).toEqual({ level: 135, def: 294, rate: 0.3357 });
    expect(enemyLevel(170)?.rate).toBe(0.3226);
    expect(enemyLevel(0)).toBeNull();
  });

  it('multiplies every hit by the enemy rate; Fixed Damage ignores it', () => {
    const k = kitInput('adelheid');
    const plain = estimateColumn(relic('eq_chr_005'), input, k);
    const vs135 = estimateColumn(relic('eq_chr_005'), { ...input, enemyRate: 0.3357 }, k);
    expect(vs135.rows.normal! / plain.rows.normal!).toBeCloseTo(0.3357, 6);
    expect(vs135.rows.crit! / plain.rows.crit!).toBeCloseTo(0.3357, 6);
    expect(vs135.procs[0].value).toBeCloseTo(plain.procs[0].value!, 6);
  });
});

describe('5.0.132 the formula with real numbers', () => {
  it("the math lines show the Defense-Based term, the bonuses and the column's Hit", () => {
    const k = kitInput('adelheid');
    const col = estimateColumn(relic('eq_pub_031'), { ...input, enemyRate: 0.3357 }, k);
    expect(col.math).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Scaling: 2\.1 × [\d,]+ Defense \+ 0\.3 × [\d,]+ Attack/),
      'Element bonus: +36%',
      'Damage Amount from the piece: +25%',
      'Enemy defense: ×0.3357',
      'Critical hit multiplier: ×1.5 for damage that can crit',
      'Weakness hit multiplier: ×1.25',
    ]));
    const withPool = estimateColumn(relic('eq_pub_031'), { ...input, pool: 40, enemyRate: 0.3357 }, k);
    expect(withPool.damageAmountAdjustments).toEqual(['already +40%, so this adds ×1.18']);
    expect(withPool.math.filter((line) => line.startsWith('Other Damage Amount:'))).toEqual(['Other Damage Amount: already +40%, so this adds ×1.18']);
    expect(col.damageAmountAdjustments).toEqual([]);
  });

  it('Relics compare: enemy level control, footnote and "Show the math" row', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    await user.type(screen.getByTestId('relic-search'), 'Amorphous Cube');
    await user.click(document.querySelector('[data-testid="relic-compare-eq_pub_031"]') as HTMLElement);
    await pickSearch(screen.getByTestId('relic-damage-who'), 'adelheid');
    expect(screen.getByTestId('relic-damage-note').textContent).toMatch(/enemy at 0 defense/);
    const lvl = screen.getByTestId('relic-enemy-level');
    await user.clear(lvl);
    await user.type(lvl, '135');
    expect(screen.getByTestId('relic-enemy-rate').textContent).toBe('damage rate 0.3357 (DEF 294)');
    expect(screen.getByTestId('relic-damage-note').textContent).toMatch(/enemy level 135 \(damage x 0\.3357/);
    // Review 5.0.132: the copied text names the same enemy.
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await user.click(screen.getByTestId('relic-compare-copy'));
    expect(String((writeText.mock.calls[0] as unknown[])[0])).toMatch(/enemy level 135 \(damage x 0\.3357/);
    await user.click(screen.getByTestId('relic-damage-math-toggle'));
    expect(within(screen.getByTestId('relic-damage-math')).getAllByText(/^Hit with the piece: ~[\d,]+ → ~[\d,]+ \(\+[\d,]+\)$/).length).toBeGreaterThan(0);
    await user.clear(lvl);
    await user.type(lvl, '0');
    await user.click(screen.getByTestId('relic-damage-math-toggle'));
  });

  it('Game data > Formulas explains the groups, the constant, enemy defense and where to see the math', async () => {
    render(<DataPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Formulas' }));
    const notes = screen.getByTestId('formula-damage-notes').textContent ?? '';
    expect(notes).toMatch(/groups .* multiply each other/);
    expect(notes).toMatch(/dmg_revise_rate/);
    expect(notes).toMatch(/level 135: 0\.3357/);
    expect(notes).toMatch(/Show the math/);
    expect(screen.getByTestId('formula-damage').textContent).toMatch(/Fixed Damage = /);
  });
});

describe("5.0.132 a card's own Damage Amount", () => {
  it("Luke's Silver Shot (+100% Damage Amount on itself) doubles its hit; the math names it in Damage Amount", () => {
    const kit = kitOf('luke');
    const silver = kit.find((c) => c.name === 'Silver Shot')!;
    expect(silver.effects.find((e) => e.kind === 'damageAmountSelf')).toMatchObject({ value: 100, valueType: 'VALUE_COMMON' });
    const k: KitInput = { name: 'Luke', kit, card: silver, abilities: kitAbilities(kit, [silver]), ap: 3, enemies: 1 };
    const col = estimateColumn(null, { ...input, elemental: 0 }, k);
    const part = silver.effects.find((e) => e.kind === 'damage')!;
    expect(col.rows.normal).toBeCloseTo((part.value / 100) * (part.hits ?? 1) * 1000 * 0.36 * 2, 6);
    expect(col.math).toContain('Other Damage Amount: +100%');
  });
});
