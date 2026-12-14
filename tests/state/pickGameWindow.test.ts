import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CznoApi } from '@/shared/czno-api';
import { forgetGameWindow, pickGameWindow, rememberGameWindow } from '@/state/helperPause';

type ScanApi = CznoApi['scan'];
const game = (hwnd = '42') => ({ hwnd, exists: true, title: 'Chaos Zero Nightmare', process: 'ssr-stove-shield', client: { x: 0, y: 0, width: 1280, height: 720 } });

/** A fake scan API that records what it was asked, in order. */
function fake(opts: { focus?: string | Error | null; front?: ReturnType<typeof game> | null; manual?: ReturnType<typeof game> | null }) {
  const calls: string[] = [];
  let raised = false;
  let quickUsed = false;
  const api = {
    pickWindow: async (ms?: number) => {
      // After a successful raise the game is in front (asked for with the short 3000 ms wait); the manual pick is whatever the player switches to (any timeout).
      const quick = raised && ms === 3000 && !quickUsed;
      if (quick) quickUsed = true;
      calls.push(quick ? `pick(${ms})` : 'pick');
      return { ok: true as const, result: quick ? (opts.front ?? null) : (opts.manual ?? null) };
    },
    ...(opts.focus === null
      ? {}
      : {
          focusGame: async (h: string, p: string) => {
            calls.push(`focus(${h},${p})`);
            if (opts.focus instanceof Error) throw opts.focus;
            raised = (opts.focus ?? 'focused') === 'focused';
            return { ok: true as const, result: { status: opts.focus ?? 'focused' } };
          },
        }),
  } as unknown as ScanApi;
  return { api, calls };
}

beforeEach(() => forgetGameWindow());

describe('bring the game to the front at Start (item 13)', () => {
  it('first Start: nothing remembered, so the player switches by hand (no focus call)', async () => {
    const { api, calls } = fake({ manual: game() });
    const r = await pickGameWindow(api);
    expect(r.ok && r.result?.hwnd).toBe('42');
    expect(calls).toEqual(['pick']);
  });

  it('later Start: raises the remembered window and skips the long wait', async () => {
    rememberGameWindow(game());
    const { api, calls } = fake({ front: game() });
    const r = await pickGameWindow(api);
    expect(r.ok && r.result?.hwnd).toBe('42');
    expect(calls).toEqual(['focus(42,ssr-stove-shield)', 'pick(3000)']);
  });

  it.each(['unknown-window', 'gone', 'other-program', 'no-client', 'refused'])('falls back to the manual switch when the answer is "%s"', async (status) => {
    rememberGameWindow(game());
    const { api, calls } = fake({ focus: status, manual: game('77') });
    const r = await pickGameWindow(api);
    expect(r.ok && r.result?.hwnd).toBe('77');
    expect(calls).toEqual(['focus(42,ssr-stove-shield)', 'pick']);
  });

  it('falls back when the raise throws, or when a different window ends up in front', async () => {
    rememberGameWindow(game());
    let f = fake({ focus: new Error('boom'), manual: game('77') });
    expect((await pickGameWindow(f.api)).ok).toBe(true);
    expect(f.calls).toEqual(['focus(42,ssr-stove-shield)', 'pick']);
    rememberGameWindow(game()); // the manual pick above replaced it with the newest one
    f = fake({ front: game('99'), manual: game('77') });
    const r = await pickGameWindow(f.api);
    expect(r.ok && r.result?.hwnd).toBe('77'); // the window in front is not the remembered one: normal wait
    expect(f.calls).toEqual(['focus(42,ssr-stove-shield)', 'pick(3000)', 'pick']);
  });

  it('works without the native command (older shells, fakes): always the manual switch', async () => {
    rememberGameWindow(game());
    const { api, calls } = fake({ focus: null, manual: game('77') });
    const r = await pickGameWindow(api);
    expect(r.ok && r.result?.hwnd).toBe('77');
    expect(calls).toEqual(['pick']);
  });

  it('remembers the game only with a program name, and replaces it with the newest pick', async () => {
    rememberGameWindow({ hwnd: '5' });
    let f = fake({ manual: game('77') });
    await pickGameWindow(f.api);
    expect(f.calls).toEqual(['pick']); // nothing to raise yet
    f = fake({ front: game('77') });
    await pickGameWindow(f.api);
    expect(f.calls[0]).toBe('focus(77,ssr-stove-shield)'); // the manual pick above was remembered
  });
});

describe('the helpers that click take only a window whose process is the game', () => {
  const only = (w: object) => ({ pickWindow: async () => ({ ok: true as const, result: w }) }) as unknown as ScanApi;
  it('rejects another program, a launcher, and a title-only window with an unknown process', async () => {
    const client = { x: 0, y: 0, width: 1280, height: 720 };
    for (const w of [
      { hwnd: '1', exists: true, title: 'Notepad', process: 'notepad', client },
      { hwnd: '2', exists: true, title: 'STOVE', process: 'STOVE', client },
      { hwnd: '3', exists: true, title: 'Chaos Zero Nightmare', process: 'StoveCefHelper', client },
      { hwnd: '4', exists: true, title: 'Chaos Zero Nightmare', process: 'unknown-app', client },
    ])
      expect(await pickGameWindow(only(w), 40)).toEqual({ ok: true, result: null });
    expect(await pickGameWindow(only({ hwnd: '5', exists: true, title: 'x', process: 'CZN.exe', client }), 40)).toMatchObject({ result: { hwnd: '5' } });
  });
});

describe('every helper that clicks picks its window this way, and nothing else raises windows', () => {
  const src = (f: string) => readFileSync(join(process.cwd(), 'src', 'state', f), 'utf8');
  it.each(['scan.ts', 'equipScan.ts', 'markPass.ts'])('%s uses pickGameWindow at Start', (f) => {
    expect(src(f)).toMatch(/await pickGameWindow\(api\)/);
    expect(src(f)).not.toMatch(/focusGame/);
  });
  it('focusGame is called only from the shared start-of-run pick, never mid-run', () => {
    for (const f of ['scan.ts', 'equipScan.ts', 'markPass.ts', 'upgradeWatch.ts', 'helperPause.ts']) {
      const n = (src(f).match(/focusGame/g) ?? []).length;
      expect(n, f).toBe(f === 'helperPause.ts' ? 2 : 0);
    }
  });
});
