import { describe, expect, it } from 'vitest';
import { Pace, gapAfterRead, patienceUsed } from '@/state/pace';

describe('Pace (self-tuning wait after a click)', () => {
  it('starts at the base and grows by one step per early read, up to the cap', () => {
    const p = new Pace(100, 250, 80);
    expect(p.wait()).toBe(100);
    p.late();
    expect(p.wait()).toBe(180);
    p.late();
    p.late();
    p.late();
    expect(p.wait()).toBe(350); // capped at base + 250
    expect(p.extraMs).toBe(250);
  });

  it('adds the caller jitter on top', () => {
    expect(new Pace(100).wait(37)).toBe(137);
  });

  it('shrinks by half a step after a clean streak, never below the base', () => {
    const p = new Pace(100, 400, 80, 3);
    p.late();
    p.late(); // +160
    for (let i = 0; i < 3; i++) p.good();
    expect(p.extraMs).toBe(120);
    for (let i = 0; i < 30; i++) p.good();
    expect(p.extraMs).toBe(0);
    expect(p.wait()).toBe(100);
  });

  it('an early read resets the clean streak', () => {
    const p = new Pace(100, 400, 80, 3);
    p.late();
    p.good();
    p.good();
    p.late(); // streak broken before the third clean read
    p.good();
    p.good();
    expect(p.extraMs).toBe(160);
  });
});

describe('retry pauses that follow the OCR speed', () => {
  it('shortens the pause by the time the read took, within [min, poll]', () => {
    expect(gapAfterRead(250, 335)).toBe(40); // a slow read is already a pause
    expect(gapAfterRead(250, 120)).toBe(130);
    expect(gapAfterRead(250, 10)).toBe(240);
    expect(gapAfterRead(250, 0)).toBe(250);
  });

  it('keeps the old fixed pause when the read time is unknown', () => {
    expect(gapAfterRead(250, undefined)).toBe(250);
    expect(gapAfterRead(200, Number.NaN)).toBe(200);
  });

  it('a shorter attempt uses proportionally less of the patience (same real time before giving up)', () => {
    expect(patienceUsed(250, 250, undefined)).toBe(250); // the old accounting
    expect(patienceUsed(250, 250, 335)).toBeCloseTo(250);
    const shortAttempt = patienceUsed(250, 40, 335); // 375 ms instead of 585 ms
    expect(shortAttempt).toBeCloseTo(250 * (375 / 585), 5);
    // the attempts that fit into the old 3250 ms budget: 13 at 585 ms each = 7605 ms of real time; the same real time now
    const attempts = Math.ceil(3250 / shortAttempt);
    expect(attempts * 375).toBeGreaterThanOrEqual(13 * 585 - 375);
  });
});
