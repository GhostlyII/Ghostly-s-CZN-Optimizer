import { describe, expect, it } from 'vitest';
import { allCharacterPlay, characterPlay, characterPlayMeta } from '@/domain/relics/characterPlay';
import charactersJson from '@data/game/characters.json';

const appChars = (Array.isArray(charactersJson) ? charactersJson : (charactersJson as { characters: unknown[] }).characters) as { id: string; class: string; attribute: string }[];

describe('character play data (import_character_play.py, 2026-11-22)', () => {
  it('covers all 41 playable combatants, each with the game guide sentence and its own cards', () => {
    const all = allCharacterPlay();
    expect(characterPlayMeta.characters).toBe(41); // 40 + Dahlia (2026-12-01)
    expect(Object.keys(all)).toHaveLength(41);
    for (const c of appChars) {
      const p = all[c.id];
      expect(p, c.id).toBeTruthy();
      expect(p.guide.length, c.id).toBeGreaterThan(20);
      expect(p.cards.length, c.id).toBeGreaterThan(5);
      expect(p.class, c.id).toBe(c.class);
      expect(p.attribute, c.id).toBe(c.attribute);
      expect(p.saveData.length, c.id).toBeGreaterThan(0);
    }
  });

  it('reads Rossweisse as the game describes her', () => {
    const p = characterPlay('rossweisse')!;
    expect(p.guide).toMatch(/Sword Tassel.*Equilux/);
    expect(p.attribute).toBe('justice');
    expect(p.relicTags).toEqual([{ tag: 'cri', value: 3000 }]);
    expect(p.saveData[0].title).toBe('[Flicker Blade (Unbound)]-specialized Save Data');
  });

  it('keeps Bind as a card talent: only Chizuru, Blazebell, Dahlia and Rossweisse own Bind cards, and Rossweisse only a Skill', () => {
    const owners = Object.entries(allCharacterPlay()).filter(([, p]) => (p.talents.TALENT_BIND ?? 0) > 0).map(([id]) => id).sort();
    expect(owners).toEqual(['blazebell', 'chizuru', 'dahlia', 'rossweisse']);
    const tassel = characterPlay('rossweisse')!.cards.find((c) => c.talents.includes('TALENT_BIND'))!;
    expect(tassel.name).toBe('Sword Tassel');
    expect(tassel.category).toBe('CARD_SKILL');
    expect(characterPlay('chizuru')!.cards.filter((c) => c.talents.includes('TALENT_BIND')).every((c) => c.category === 'CARD_ATK')).toBe(true);
  });

  it('has no upgrade variants among the cards and no talent with a stack suffix', () => {
    for (const p of Object.values(allCharacterPlay())) for (const c of p.cards) {
      expect(c.id).not.toMatch(/_(rsp|mut|pot|lbk)/);
      for (const t of c.talents) expect(t).not.toMatch(/_\d+$/);
    }
  });

  it('returns null for an unknown character', () => {
    expect(characterPlay('nobody')).toBeNull();
  });
});
