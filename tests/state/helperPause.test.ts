import { describe, expect, it } from 'vitest';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import type { CznoApi } from '@/shared/czno-api';
import { MAX_SOFT_PAUSES, SoftPauseBudget, sameScreen, waitForGameInFront, waitForIdle } from '@/state/helperPause';

type ScanApi = CznoApi['scan'];
const win = (hwnd: string) => ({ hwnd, exists: true, client: { x: 0, y: 0, width: 2560, height: 1440 } });
const reply = (texts: Record<string, string>): ScreenReadReply => ({ width: 2560, height: 1440, texts, colors: {}, bitmaps: {} }) as unknown as ScreenReadReply;

describe('lenient pause helpers (2026-11-20)', () => {
  it('waits for the chosen game window to come back and gives up after the limit', async () => {
    const answers = ['other', 'other', '42'];
    let i = 0;
    const api = { pickWindow: async () => ({ ok: true as const, result: win(answers[Math.min(i++, answers.length - 1)]) }) } as unknown as ScanApi;
    let slept = 0;
    expect(await waitForGameInFront(api, '42', async () => void slept++)).toBe(true);
    expect(slept).toBe(2);
    // Never comes back: ends after the limit by counting its waits, without waiting in real time.
    const never = { pickWindow: async () => ({ ok: true as const, result: null }) } as unknown as ScanApi;
    let naps = 0;
    expect(await waitForGameInFront(never, '42', async () => void naps++, 20_000)).toBe(false);
    expect(naps).toBeGreaterThan(30);
    expect(naps).toBeLessThan(100);
  });

  it('counts the time the window lookup itself takes toward the limit', async () => {
    let clock = 0;
    const api = { pickWindow: async () => ((clock += 15_000), { ok: true as const, result: null }) } as unknown as ScanApi;
    expect(await waitForGameInFront(api, '42', async () => undefined, 20_000, () => clock)).toBe(false);
  });

  it('waits for a quiet moment on the mouse and keyboard and returns the last input time', async () => {
    let now = 10_000;
    const lastInput = 9_000;
    const api = { input: async () => ({ ok: true as const, result: { lastInput, now, cursor: { x: 0, y: 0 } } }) } as unknown as ScanApi;
    // Idle 1,000 ms at first, 1,500 ms or more after a couple of naps.
    expect(await waitForIdle(api, async () => void (now += 600), 1500, 10_000)).toBe(lastInput);
    // Someone keeps moving the mouse: never quiet, ends at the limit.
    const busy = { input: async () => ({ ok: true as const, result: { lastInput: 5, now: 5, cursor: { x: 0, y: 0 } } }) } as unknown as ScanApi;
    expect(await waitForIdle(busy, async () => undefined, 1500, 3_000)).toBeNull();
    const broken = { input: async () => ({ ok: false as const, error: 'x' }) } as unknown as ScanApi;
    expect(await waitForIdle(broken, async () => undefined)).toBeNull();
  });

  it('compares screens by their text', () => {
    expect(sameScreen(reply({ title: 'Details', name: 'Olga' }), reply({ name: 'Olga', title: 'Details' }))).toBe(true);
    expect(sameScreen(reply({ title: 'Details', name: 'Olga' }), reply({ title: 'Details', name: 'Owen' }))).toBe(false);
    expect(sameScreen(reply({ title: 'Details' }), reply({ title: 'Details', extra: 'x' }))).toBe(false);
    expect(sameScreen(reply({ a: '' }), reply({}))).toBe(true);
    expect(sameScreen(null, reply({}))).toBe(false);
  });

  it('allows three soft pauses and then asks for a normal pause', () => {
    const b = new SoftPauseBudget();
    expect(MAX_SOFT_PAUSES).toBe(3);
    expect([b.take(), b.take(), b.take(), b.take()]).toEqual([true, true, true, false]);
    expect(b.count).toBe(3);
  });
});

describe('compareScreens / matchAfterPause (run 3, 2026-11-22: "the screen is not what it was" after only switching windows)', () => {
  const reply = (texts: Record<string, string>) => ({ width: 2560, height: 1440, texts, colors: {} }) as never;
  const panel = { title: 'Memory Fragments', ptitle: "Tetra's Authority Shock", plevel: '+5', pbutton: 'Equip', pvalue0: '+22', pvalue1: '3.1%', pvalue2: '+22' };

  it('identical screens match with no differences', async () => {
    const { compareScreens } = await import('@/state/helperPause');
    expect(compareScreens(reply(panel), reply(panel))).toEqual({ same: true, diffs: [] });
  });

  it('one OCR slip or hover change in a value text does not make the screen "different"', async () => {
    const { compareScreens } = await import('@/state/helperPause');
    const c = compareScreens(reply(panel), reply({ ...panel, pvalue1: '3.7%' }));
    expect(c.same).toBe(true);
    expect(c.diffs).toEqual([{ key: 'pvalue1', before: '3.1%', after: '3.7%' }]);
  });

  it('a different piece or screen is a real change: identity texts, many texts, or a big change', async () => {
    const { compareScreens } = await import('@/state/helperPause');
    expect(compareScreens(reply(panel), reply({ ...panel, ptitle: "Seth's Scarab Shock" })).same).toBe(false);
    expect(compareScreens(reply(panel), reply({ ...panel, title: 'Details' })).same).toBe(false);
    expect(compareScreens(reply(panel), reply({ ...panel, pbutton: 'Remove' })).same).toBe(false);
    expect(compareScreens(reply(panel), reply({ ...panel, pvalue0: '+9', pvalue1: '1%', pvalue2: '+1' })).same).toBe(false);
    expect(compareScreens(reply(panel), reply({ ...panel, pvalue0: '+1234567' })).same).toBe(false);
    expect(compareScreens(reply(panel), null).same).toBe(false);
  });

  it('reads again after a pause and accepts a screen that settles back (a hover or animation at the first look)', async () => {
    const { matchAfterPause } = await import('@/state/helperPause');
    const seq = [reply({ ...panel, ptitle: 'Seth', pbutton: 'x' }), reply({ ...panel, pbutton: 'Equp' }), reply(panel)];
    let i = 0;
    const waits: number[] = [];
    const r = await matchAfterPause(async () => seq[i++] ?? null, reply(panel), async (ms) => void waits.push(ms));
    expect(r.same).toBe(true);
    expect(i).toBe(3);
    expect(waits).toEqual([500, 500]);
  });

  it('a screen that stays different after three looks is reported with what differed', async () => {
    const { matchAfterPause, describeDiffs } = await import('@/state/helperPause');
    const other = reply({ ...panel, ptitle: "Seth's Scarab Shock" });
    const r = await matchAfterPause(async () => other, reply(panel), async () => undefined);
    expect(r.same).toBe(false);
    expect(describeDiffs(r.diffs)).toMatch(/changed: ptitle "Tetra's Authority Shock" → "Seth's Scarab Shock"/);
  });
});
