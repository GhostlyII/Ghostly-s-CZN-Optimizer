import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { defaultCharacterState } from '@/domain/calc/stats';
import { planRoster, ROSTER_FLOOR_SEC, rosterShareSec } from '@/domain/optimizer/roster';
import { rosterTimeLeftMs, rosterTimeLeftText } from '@/domain/optimizer/rosterEta';
import { runSearch } from '@/domain/optimizer/search';
import type { SearchRequest } from '@/domain/optimizer/types';
import { emptyAccount } from '@/persistence/schema';

const gd = bundledGameData();
const ORDER = ['renoa', 'olga', 'nine'];

function account() {
  const acc = emptyAccount();
  acc.inventory = generateFragments(gd, { count: 240, seed: 11, levels: 'max' }).map((f, i) => ({ ...f, id: `p${i}` }));
  for (const id of ORDER) acc.characters[id] = { ...defaultCharacterState(gd, id), owned: true };
  acc.settings = { ...acc.settings, defaultTimeLimitSec: 1 };
  return acc;
}

describe('roster time left (2026-11-20)', () => {
  it('shows nothing before two characters are done, then an estimate from the average', () => {
    expect(rosterTimeLeftMs(60_000, 0, 10)).toBeNull();
    expect(rosterTimeLeftMs(60_000, 1, 10)).toBeNull();
    expect(rosterTimeLeftMs(120_000, 2, 10)).toBe(480_000);
    expect(rosterTimeLeftMs(120_000, 10, 10)).toBeNull();
    expect(rosterTimeLeftMs(0, 3, 10)).toBeNull();
    expect(rosterTimeLeftText(120_000, 2, 10)).toBe('about 8 min left (estimate)');
    expect(rosterTimeLeftText(20_000, 4, 6)).toBe('under a minute left (estimate)');
    expect(rosterTimeLeftText(1, 1, 5)).toBe('');
    expect(rosterTimeLeftText(100_000, 2, 3)).toBe('about 1 min left (estimate)');
    expect(rosterTimeLeftText(60_000, 2, 3)).toBe('under a minute left (estimate)');
  });
});

describe('sharing an overall roster time (2026-11-20)', () => {
  it('gives each character its own limit when there is no overall time, and its share of what is left when there is', () => {
    expect(rosterShareSec(30, undefined, 0, 10)).toBe(30);
    // 60 s for 10 characters: 6 s each, never above the character's own limit.
    expect(rosterShareSec(30, 60, 0, 10)).toBe(6);
    expect(rosterShareSec(4, 60, 0, 10)).toBe(4);
    // Earlier characters finished early: the rest get more.
    expect(rosterShareSec(30, 60, 6, 9)).toBeCloseTo(6);
    expect(rosterShareSec(30, 60, 2, 9)).toBeCloseTo(58 / 9);
    // Never starved: the floor holds when the time is used up, but not above the own limit.
    expect(rosterShareSec(30, 60, 70, 3)).toBe(ROSTER_FLOOR_SEC);
    expect(rosterShareSec(1, 60, 70, 3)).toBe(1);
    expect(rosterShareSec(30, 60, 0, 0)).toBe(30);
  });

  it('plans with the shares: the first search gets total/characters, later ones the leftover, never above their own limit', async () => {
    const limits: number[] = [];
    let n = 0;
    const acc = account();
    acc.settings = { ...acc.settings, defaultTimeLimitSec: 30 };
    await planRoster({
      gd,
      account: acc,
      order: ORDER,
      totalTimeSec: 9,
      newId: () => String(n++),
      run: (req: SearchRequest) => {
        limits.push(req.limits.timeMs / 1000);
        // Each search reports 1 s used, far less than its share.
        return Promise.resolve({ ...runSearch({ ...req, limits: { ...req.limits, timeMs: 300 } }), elapsedMs: 1000 });
      },
    });
    // 9 s for 3 characters: 3 s, then (9-1)/2 = 4 s, then (9-2)/1 = 7 s. Searches after the main step are repairs.
    expect(limits.slice(0, 3)).toEqual([3, 4, 7]);
    for (const l of limits.slice(0, 3)) expect(l).toBeLessThanOrEqual(30);
  });

  it('keeps every character\'s own limit when no overall time is given (the existing behavior)', async () => {
    const limits: number[] = [];
    let n = 0;
    const acc = account();
    acc.settings = { ...acc.settings, defaultTimeLimitSec: 7 };
    await planRoster({ gd, account: acc, order: ORDER, newId: () => String(n++), run: (req: SearchRequest) => (limits.push(req.limits.timeMs / 1000), Promise.resolve(runSearch({ ...req, limits: { ...req.limits, timeMs: 300 } }))) });
    expect(limits.slice(0, 3)).toEqual([7, 7, 7]);
  });
});

describe('roster "Finish now" (2026-11-20)', () => {
  it('stops before the next search, keeps the characters searched and says who was not searched', async () => {
    let searches = 0;
    let n = 0;
    const plan = await planRoster({
      gd,
      account: account(),
      order: ORDER,
      newId: () => String(n++),
      run: (req: SearchRequest) => {
        searches++;
        return Promise.resolve(runSearch(req));
      },
      finishEarly: () => searches >= 1,
    });
    expect(plan.status).not.toBe('cancelled');
    expect(plan.notes.join(' ')).toMatch(/Finished early: 2 characters were not searched/);
    expect(plan.entries).toHaveLength(3);
    // Characters never searched get no build from the plan and keep what the others leave them.
    for (const id of ['olga', 'nine']) expect(plan.entries.find((e) => e.characterId === id)).toMatchObject({ slots: null, changes: 0 });
  });

  it('keeps the best build found when the search in progress is ended by Finish now', async () => {
    let finishing = false;
    let runs = 0;
    let n = 0;
    const plan = await planRoster({
      gd,
      account: account(),
      order: ORDER,
      newId: () => String(n++),
      run: (req: SearchRequest) => {
        const report = runSearch(req);
        if (++runs === 1) {
          finishing = true;
          return Promise.resolve({ ...report, status: 'cancelled' as const });
        }
        return Promise.resolve(report);
      },
      finishEarly: () => finishing,
    });
    expect(plan.status).toBe('time-limit');
    expect(plan.notes.join(' ')).toMatch(/Finished early while searching Renoa/);
    expect(plan.entries.find((e) => e.characterId === 'renoa')?.slots).not.toBeNull();
    expect(runs).toBe(1);
  });

  it('still throws the plan away when Stop is pressed', async () => {
    let n = 0;
    const plan = await planRoster({
      gd,
      account: account(),
      order: ORDER,
      newId: () => String(n++),
      run: (req: SearchRequest) => Promise.resolve({ ...runSearch(req), status: 'cancelled' as const }),
      isCancelled: () => true,
    });
    expect(plan.status).toBe('cancelled');
  });
});
