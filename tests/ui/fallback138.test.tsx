// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { advisorCharacter, adviseRelics, buildRoleOf } from '@/domain/relics/advisor';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { RelicStrip } from '@/ui/components/RelicStrip';

// 5.0.138 Phase 1.7: the fallback marker on the Characters list / Dashboard strip.
vi.mock('@/domain/relics/advisor', async (original) => {
  const actual = await original<typeof import('@/domain/relics/advisor')>();
  const { relicData } = await import('@/domain/relics/relics');
  const pool = relicData.items.filter((item) => ['eq_pub_022', 'eq_g05_002'].includes(item.id));
  return { ...actual, adviseRelics: (character: Parameters<typeof actual.adviseRelics>[0]) => actual.adviseRelics(character, { pool }) };
});
const gd = bundledGameData();
beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
});
afterEach(() => cleanup());

describe('fallback marker in the relic strip', () => {
  it('a fallback pick shows the chip and the line in its title; a regular pick has no chip', () => {
    const adviceOf = (id: string) => adviseRelics(advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, emptyAccount(), id))!, { chaos: 'newest' });
    const found = Object.keys(gd.characterById).flatMap((id) => adviceOf(id).filter((s) => s.pick?.fallback).map((s) => ({ id, s })))[0];
    expect(found, 'a character has a fallback pick in the test pool').toBeTruthy();
    render(<RelicStrip characterId={found.id} idPrefix="t" />);
    const strip = screen.getByTestId('t-relic-strip');
    expect(within(strip).getByTestId(`t-fallback-${found.s.slot}`)).toHaveTextContent(/^(Utility pick|Fallback)$/);
    expect(screen.getByTestId(`t-relic-${found.s.slot}`).getAttribute('title')).toContain(found.s.pick!.fallbackNote!);
    const regular = adviceOf(found.id).find((s) => s.pick && !s.pick.fallback);
    if (regular) expect(within(strip).queryByTestId(`t-fallback-${regular.slot}`)).toBeNull();
  });
});
