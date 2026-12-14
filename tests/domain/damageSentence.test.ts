import { describe, expect, it } from 'vitest';
import { damageSentence } from '@/domain/relics/kitGain';
import type { RelicItem } from '@/domain/relics/relics';

// A piece with two card-limited effects: the sentence names the limit of the effect the measured card meets, not just the first one.
const eff = (kind: string, types: string[], extra: Record<string, unknown> = {}) => ({ kind, value: 10, cards: { types, talents: [], egoTypes: [], ...extra } });
const item = { name: 'Test', effects: [eff('damageAmount', ['CARD_SKILL']), eff('critDmg', ['CARD_ATK'])] } as unknown as RelicItem;
const atk = { category: 'CARD_ATK', talents: [], cost: 1, effects: [] } as never;
const skill = { category: 'CARD_SKILL', talents: [], cost: 1, effects: [] } as never;

describe('damageSentence card subject', () => {
  it('names the limit the measured card meets', () => {
    expect(damageSentence(item, 'Diana', 12, '', true, '', atk)).toContain("Diana's Attack Cards");
    expect(damageSentence(item, 'Diana', 12, '', true, '', skill)).toContain("Diana's Skill Cards");
  });
  it('without a card keeps the first limited effect', () => {
    expect(damageSentence(item, 'Diana', 12)).toContain("Diana's Skill Cards");
  });
});
