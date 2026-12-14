import { afterEach, describe, expect, it } from 'vitest';
import { characterSetup } from '@/domain/calc/accountRanks';
import { defaultObjectiveConfig } from '@/domain/calc/objectives';
import { allCharacterPlay } from '@/domain/relics/characterPlay';
import { gameFocusOf } from '@/domain/gameFocus';
import { bundledGameData } from '@/domain/gameData';
import { kindForStyleGoal, resetPlayStylesForTests, setPlayStylesForTests, withPlayStyleGoal } from '@/domain/playStyles';
import { defaultCharacterState } from '@/domain/calc/stats';
import { emptyAccount } from '@/persistence/schema';

const gd = bundledGameData();
const game = (cid: string) => gd.profileById[`${cid}--game`];
afterEach(() => resetPlayStylesForTests());

describe('GB-C9 the game\'s own focus wording decides the role', () => {
  it('counts 28 offense, 9 support and 4 defense combatants (Adelheid counted as support, the owner 1.0)', () => {
    const counts: Record<string, number> = {};
    for (const id of Object.keys(allCharacterPlay())) counts[gameFocusOf(id) ?? 'none'] = (counts[gameFocusOf(id) ?? 'none'] ?? 0) + 1;
    expect(counts).toEqual({ offense: 28, support: 9, defense: 4 });
  });

  it('offense = a damage dealer on the Damage goal (Owen included, although his game list has no crit); support = Support; defense = a DEF vanguard', () => {
    for (const c of gd.characters) {
      const p = game(c.id);
      const f = gameFocusOf(c.id);
      if (f === 'offense') {
        expect(['dps-atk', 'dps-def'], c.id).toContain(p.role);
        expect(p.defaultObjective, c.id).toBe('damage');
      } else if (f === 'support') {
        expect(p.role, c.id).toBe('support');
      } else {
        expect(p.role, c.id).toBe('dps-def');
      }
    }
    expect(game('owen').role).toBe('dps-atk');
    expect(game('owen').defaultObjective).toBe('damage');
    expect(['blazebell', 'cassius', 'mika', 'narja', 'nia', 'orlea', 'rei', 'tiphera'].every((id) => game(id).role === 'support' && game(id).defaultObjective === 'shield')).toBe(true);
  });

  it('the four defense units: Magna Damage, Maribell Shield, Amir and Khalipe Damage; Adelheid is a Support on Shield / Heal (the owner 1.0)', () => {
    const defense = gd.characters.filter((c) => gameFocusOf(c.id) === 'defense').map((c) => c.id).sort();
    expect(defense).toEqual(['amir', 'khalipe', 'magna', 'maribell']);
    const goal = (id: string) => defaultObjectiveConfig(gd, game(id), gd.characterById[id].attribute).kind;
    expect(goal('magna')).toBe('weighted'); // the Damage goal on its stat weights, kit damage: her counters scale with DEF
    expect(game('magna').defaultObjective).toBe('damage');
    expect(defaultObjectiveConfig(gd, game('magna'), gd.characterById.magna.attribute).scaling).toBe('def');
    expect(goal('maribell')).toBe('shield');
    expect(goal('adelheid')).toBe('shield');
    expect(game('amir').defaultObjective).toBe('damage');
    expect(game('khalipe').defaultObjective).toBe('damage');
    // Maribell's shield route is labelled as her damage route (a DEF vanguard, not Support)
    expect(game('maribell').role).toBe('dps-def');
  });

  it('with the real play-styles.json: Magna opens on Damage with DEF scaling, Maribell on Shield, Owen on his Support style', () => {
    const account = emptyAccount();
    const magna = characterSetup(gd, account, 'magna').cfg.objective;
    expect(magna.kind).toBe('weighted'); // the Damage goal on kit damage
    expect(magna.scaling).toBe('def');
    expect(characterSetup(gd, account, 'maribell').cfg.objective.kind).toBe('shield');
    // Owen is offense-focused in the game (his build is a damage build), but his default play style is a Support one (GB-C11): Shield / Heal goal
    expect(game('owen').defaultObjective).toBe('damage');
    expect(game('owen').role).toBe('dps-atk');
    expect(characterSetup(gd, account, 'owen').cfg.objective.kind).toBe('shield');
    expect(characterSetup(gd, account, 'owen').profile?.role).toBe('support');
  });

  it('a chosen play style\'s goal sets the default objective of built-in builds, never a custom one', () => {
    const style = (id: string, goal?: 'damage' | 'shield') => ({ id, label: id, summary: `${id} summary`, focusCards: [], mix: { extraAttack: 0, agony: 0, fracture: 0 }, goal, confirmed: true });
    setPlayStylesForTests({ characters: { magna: { default: 'counter', styles: [style('counter', 'damage'), style('shield-route', 'shield')] }, maribell: { default: 'shield-route', styles: [style('shield-route', 'shield'), style('hits', 'damage')] } } });
    const account = emptyAccount();
    // the file's default style: Magna on Damage, Maribell on Shield
    expect(characterSetup(gd, account, 'magna').cfg.objective.kind).toBe('weighted');
    expect(characterSetup(gd, account, 'maribell').cfg.objective.kind).toBe('shield');
    // choosing the other style flips the goal
    account.characters.magna = { ...defaultCharacterState(gd, 'magna'), playStyle: 'shield-route' };
    account.characters.maribell = { ...defaultCharacterState(gd, 'maribell'), playStyle: 'hits' };
    expect(characterSetup(gd, account, 'magna').cfg.objective.kind).toBe('shield');
    expect(characterSetup(gd, account, 'maribell').cfg.objective.kind).toBe('weighted');
    // a custom build keeps its own
    const custom = { ...game('magna'), custom: true, defaultObjective: 'damage' as const };
    expect(withPlayStyleGoal(custom, 'magna', 'shield-route')).toBe(custom);
    expect(kindForStyleGoal('damage', 'shield')).toBe('weighted');
    expect(kindForStyleGoal(undefined, 'hp')).toBe('hp');
  });
});
