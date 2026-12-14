// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accountStatModels, characterSetup } from '@/domain/calc/accountRanks';
import { defaultCharacterState } from '@/domain/calc/stats';
import { bundledGameData } from '@/domain/gameData';
import { activePlayStyle, styledProfile } from '@/domain/playStyles';
import { buildRoleOf } from '@/domain/relics/advisor';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useActiveProfile, useOptimizerConfig, useRatingContext } from '@/ui/hooks';

const gd = bundledGameData();

beforeEach(async () => {
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(cleanup);

describe('review fix: the play style applies on every path', () => {
  it('Hilde with nothing saved: the hook and characterSetup give the same mix, goal, sub-stat order and grade model', () => {
    act(() => useApp.getState().updateCharacter('hilde', { owned: true }));
    const account = useApp.getState().account;
    const setup = characterSetup(gd, account, 'hilde');
    const cfg = renderHook(() => useOptimizerConfig('hilde')).result.current;
    expect(cfg.objective.damageMix).toEqual(setup.cfg.objective.damageMix);
    expect(cfg.objective.kind).toBe(setup.cfg.objective.kind);
    expect(cfg.objective.damageMix.extraAttack).toBe(0.84); // the file's default style "Repeated Extra Attacks"
    expect(renderHook(() => useActiveProfile('hilde')).result.current?.substats).toEqual(setup.profile?.substats);
    // the grade model (what each stat is worth, which grades every piece and build) is the same on both paths
    const hookModel = renderHook(() => useRatingContext('hilde')).result.current.model;
    const setupModel = accountStatModels(gd, account, ['hilde']).get('hilde')!;
    expect(hookModel.perUnit).toEqual(setupModel.perUnit);
    expect(hookModel.ranked).toEqual(setupModel.ranked);
  });

  it('a chosen style changes the mix on both paths the same way', () => {
    act(() => useApp.getState().updateCharacter('hilde', { owned: true, playStyle: 'fracture' }));
    const account = useApp.getState().account;
    const cfg = renderHook(() => useOptimizerConfig('hilde')).result.current;
    expect(cfg.objective.damageMix).toEqual(characterSetup(gd, account, 'hilde').cfg.objective.damageMix);
    expect(cfg.objective.damageMix.extraAttack).toBe(0.31);
  });
});

describe('review fix: the sub-stat order follows the chosen play style', () => {
  it('Magna has an order per style, and the chosen style\'s order is the one in use', () => {
    const p = gd.profileById['magna--game'];
    expect(Object.keys(p.substatsByStyle ?? {}).sort()).toEqual(['counterattack', 'vulnerable']);
    expect(styledProfile(p, 'magna').substats).toEqual(p.substatsByStyle!.counterattack); // the default style
    expect(styledProfile(p, 'magna', 'vulnerable').substats).toEqual(p.substatsByStyle!.vulnerable);
    expect(styledProfile(p, 'magna', 'vulnerable').defaultObjective).toBe('shield');
    expect(styledProfile(p, 'magna', 'counterattack').defaultObjective).toBe('damage');
    // the character's settings and profile read the chosen style's order
    const account = { ...useApp.getState().account, characters: { magna: { ...defaultCharacterState(gd, 'magna'), playStyle: 'vulnerable' } } };
    expect(characterSetup(gd, account, 'magna').profile?.substats).toEqual(p.substatsByStyle!.vulnerable);
  });

  it('a custom build is never restyled', () => {
    const custom = { ...gd.profileById['magna--game'], custom: true };
    expect(styledProfile(custom, 'magna', 'vulnerable')).toBe(custom);
  });
});

describe('review fix: the relic role follows the chosen play style', () => {
  const role = (cid: string, style?: string) => buildRoleOf(gd, { characters: { [cid]: { playStyle: style } }, customProfiles: [] }, cid);
  it('Maribell: Shelter Strike (default) is a damage dealer, Wolves\' Dome a support', () => {
    expect(activePlayStyle('maribell')?.id).toBe('shelter-strike');
    expect(role('maribell')).not.toBe('support');
    expect(role('maribell', 'shelter-strike')).not.toBe('support');
    expect(role('maribell', 'wolves-dome')).toBe('support');
  });
  it('Magna: counterattack (default) is a damage dealer, Vulnerable a support', () => {
    expect(role('magna')).not.toBe('support');
    expect(role('magna', 'vulnerable')).toBe('support');
  });
  it('a character without styles keeps the build role (Adelheid on the Shield goal is a support for relics; Rin a damage dealer; Owen follows his play style, GB-C11)', () => {
    expect(role('adelheid')).toBe('support');
    expect(role('rin')).not.toBe('support');
  });
});
