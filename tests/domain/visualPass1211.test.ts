import { describe, expect, it } from 'vitest';
import { relicData } from '@/domain/relics/relics';

// the owner's visual pass 2026-12-11: a piece's own "(max N stack)" text decides its stack counter, never the rip's cap field.
describe('relic stack maximum follows the piece text', () => {
  const stacksOf = (name: string) => relicData.items.find((i) => i.name === name)?.effects?.map((e) => e.maxStacks ?? null);
  it('Clover of the Forest says max 1 stack, so no stack counter (was 10)', () => {
    expect(stacksOf('Clover of the Forest')).toEqual([null]);
  });
  it('Wings of Freedom says max 3 stacks (was 30)', () => {
    expect(stacksOf('Wings of Freedom')?.filter((n) => n !== null)).toEqual([3]);
  });
  it('no piece has a stack cap its own text contradicts', () => {
    const bad = relicData.items.filter((i) => {
      const stated = [...(i.lines ?? []).map((l) => `${l.gameText ?? ''} ${l.text}`).join(' ').matchAll(/max (\d+) stacks?/gi)].map((m) => Number(m[1]));
      return stated.length > 0 && (i.effects ?? []).some((e) => e.maxStacks && !stated.includes(e.maxStacks));
    });
    expect(bad.map((i) => i.name)).toEqual([]);
  });
});
