import { expect, it } from 'vitest';
import type { BuildRank } from '@/domain/calc/buildRank';
import { buildRankTitle, gameBarText, rollLuckText } from '@/ui/components/common';

/** Wording for the Growth Guide goal, roll luck and ZERO (the owner approved "Meets the game's goal: 24 of 18 recommended rolls", 2026-11-21). */
const rank = (over: Partial<BuildRank>): BuildRank =>
  ({ rank: 'sss', modifier: '', label: 'SSS', percent: 115.5, rawPercent: 108, perfectPercent: 154, zero: { reachable: true, missing: [] }, gameBar: { valid: 24, bar: 18, met: true }, rollLuck: { high: 3, mid: 16, low: 5, quality: 41 }, damagePercent: 100, piecesPercent: 100, pieceRatings: {}, nextAt: 121, pieces: 6, targetsMet: true, unmet: [], unmetRequired: [], unmetOptional: [], cappedBy: null, cappedByTargets: false, usefulRolls: 35, standardUsefulRolls: 36, totalRolls: 48, ...over }) as BuildRank;

it('says the goal in plain words, met or not', () => {
  expect(gameBarText(rank({}))).toBe("Meets the game's goal: 24 of 18 recommended rolls");
  expect(gameBarText(rank({ gameBar: { valid: 15, bar: 18, met: false } }))).toBe("Below the game's goal: 15 of 18 recommended rolls");
  expect(gameBarText(rank({ gameBar: null }))).toBe('');
});

it('says how lucky the rolls were', () => {
  expect(rollLuckText(rank({}))).toBe('Roll luck: 3 high, 16 mid, 5 low (average roll quality 41/100)');
  expect(rollLuckText(rank({ rollLuck: null }))).toBe('');
});

it('the hover text explains ZERO, the stretch above 100%, the goal and the roll luck', () => {
  const t = buildRankTitle(rank({}));
  expect(t).toMatch(/ZERO 150%/);
  expect(t).toMatch(/perfect build/);
  expect(t).toMatch(/108\.0% measured, 115\.5% shown/);
  expect(t).toMatch(/Meets the game's goal: 24 of 18/);
  expect(t).toMatch(/Roll luck: 3 high, 16 mid, 5 low/);
  expect(buildRankTitle(rank({ perfectPercent: null, rawPercent: 90, percent: 90 }))).not.toMatch(/measured/);
  expect(buildRankTitle(rank({ rank: 'wtf', percent: 152, zero: { reachable: false, missing: ['pieces read in game or synced (not typed in)'] } }))).toMatch(/still missing: pieces read in game or synced/);
});
