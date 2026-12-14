import { describe, expect, it } from 'vitest';
import { buildGameData, BUNDLED_RAW, bundledGameData } from '@/domain/gameData';
import { applyGameDataEdits, describeEdit, editKey, shippedValue } from '@/domain/gameData/edits';
import { computeBuildStats, prepareCharacter } from '@/domain/calc/stats';

const shipped = bundledGameData();
const build = (edits: Record<string, number>) => {
  const { data, errors } = buildGameData(applyGameDataEdits(BUNDLED_RAW, edits));
  if (!data) throw new Error(errors.join('\n'));
  return data;
};

describe('game-data edits (Game data page, 2026-10-23)', () => {
  it("changes a character's level-60 base stat everywhere, including the stat calculation", () => {
    const atk = shipped.characterById.renoa.baseStats!.atk;
    const gd = build({ [editKey.character('renoa', 'atk')]: atk + 100 });
    expect(gd.characterById.renoa.baseStats!.atk).toBe(atk + 100);
    expect(gd.characterById.renoa.baseStats!.def).toBe(shipped.characterById.renoa.baseStats!.def);
    const before = computeBuildStats(shipped, prepareCharacter(shipped, 'renoa', undefined), []).finals.atk;
    const after = computeBuildStats(gd, prepareCharacter(gd, 'renoa', undefined), []).finals.atk;
    expect(after - before).toBeCloseTo(100, 5);
  });

  it("works for a character whose base stats come from the game's own tables (no published numbers)", () => {
    const shippedHp = shipped.characterById.rossweisse.baseStats!.hp;
    const gd = build({ [editKey.character('rossweisse', 'hp')]: shippedHp + 7 });
    expect(gd.characterById.rossweisse.baseStats!.hp).toBe(shippedHp + 7);
    expect(gd.characterById.rossweisse.baseStats!.atk).toBe(shipped.characterById.rossweisse.baseStats!.atk);
  });

  it('changes a set effect value and the base crit constants', () => {
    const gd = build({ [editKey.set('black-wing', 0)]: 15, [editKey.formula('baseCritRate')]: 5 });
    expect(gd.setById['black-wing'].effects[0].value).toBe(15);
    expect(gd.formulas.baseCritRate.value).toBe(5);
    const crit = (g: typeof gd) => computeBuildStats(g, prepareCharacter(g, 'renoa', undefined), []).finals.critRate;
    expect(crit(gd) - crit(shipped)).toBeCloseTo(5 - shipped.formulas.baseCritRate.value, 5);
  });

  it('leaves the shipped data untouched, ignores unknown keys, and names each edit', () => {
    build({ [editKey.set('black-wing', 0)]: 99, 'character:nobody:atk': 1, 'set:black-wing:9': 1 });
    expect(bundledGameData().setById['black-wing'].effects[0].value).toBe(shippedValue(editKey.set('black-wing', 0)));
    expect(applyGameDataEdits(BUNDLED_RAW, {})).toBe(BUNDLED_RAW);
    expect(describeEdit(editKey.character('renoa', 'atk'))).toBe('Renoa: ATK (level 60)');
    expect(describeEdit(editKey.formula('baseCritDmg'))).toBe('Base Crit DMG');
  });
});
