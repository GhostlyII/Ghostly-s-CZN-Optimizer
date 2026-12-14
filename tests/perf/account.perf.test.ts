import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { assessInventory } from '@/domain/calc/assessment';
import { defaultCharacterState } from '@/domain/calc/stats';
import { planRoster } from '@/domain/optimizer/roster';
import { runSearch } from '@/domain/optimizer/search';
import type { SearchRequest } from '@/domain/optimizer/types';
import { emptyAccount, zAccount, type AccountDocument } from '@/persistence/schema';

const gd = bundledGameData();

// Measurements for the 2026-11-20 analysis (P9, upgrade watcher, R2). Run with `npm run test:perf` or
// CZNO_PERF=1 npx vitest run tests/perf/account.perf.test.ts. Nothing here launches the app.
function account(pieces: number, owned: number): AccountDocument {
  const acc = emptyAccount();
  acc.inventory = generateFragments(gd, { count: pieces, seed: pieces, levels: 'max' }).map((f, i) => ({ ...f, id: `p${i}` }));
  for (const c of gd.characters.slice(0, owned)) acc.characters[c.id] = { ...defaultCharacterState(gd, c.id), owned: true };
  return acc;
}

const ms = (t0: number) => Math.round((performance.now() - t0) * 10) / 10;

describe('account performance', () => {
  it('validates and serializes a 5,000-piece account (autosave cost)', () => {
    const acc = account(5000, 30);
    const t0 = performance.now();
    const text = JSON.stringify({ ...acc, savedAt: new Date().toISOString() });
    const stringifyMs = ms(t0);
    const t1 = performance.now();
    const parsed = zAccount.safeParse(JSON.parse(text));
    const parseMs = ms(t1);
    // Three more runs for a steady figure (the first one includes JIT warm-up).
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      zAccount.safeParse(acc);
      times.push(ms(t));
    }
    // eslint-disable-next-line no-console
    console.log(`[perf] 5000 pieces: ${(text.length / 1024 / 1024).toFixed(2)} MB; stringify ${stringifyMs} ms; JSON.parse+zAccount.safeParse first ${parseMs} ms; safeParse again ${times.join(' / ')} ms`);
    expect(parsed.success).toBe(true);
  });

  it('assesses a 3,000-piece inventory plus the piece on screen (one upgrade-watch scan)', { timeout: 180000 }, () => {
    const acc = account(3000, 30);
    const t0 = performance.now();
    const all = assessInventory(gd, acc);
    const full = ms(t0);
    const temp = { ...acc.inventory[0], id: '__on_screen__', equippedBy: null };
    const t1 = performance.now();
    assessInventory(gd, { ...acc, inventory: [...acc.inventory, temp] });
    const scan = ms(t1);
    // eslint-disable-next-line no-console
    console.log(`[perf] assessInventory 3000 pieces: ${full} ms; the watcher's per-scan call (inventory + 1): ${scan} ms; verdicts ${all.size}`);
    expect(all.size).toBe(3000);
  });

  // Measured once with 30 characters on 1500 synthetic pieces: 466 s, 81 searches, every search ended on its 5 s limit
  // (single thread here; the app splits searches over several). Kept at 10 characters so the perf run stays short.
  it('plans the roster for 10 characters (5 s limit each)', { timeout: 600000 }, async () => {
    const acc = account(1500, 30);
    const ids = gd.characters.slice(0, 10).map((c) => c.id);
    acc.settings = { ...acc.settings, defaultTimeLimitSec: 5 };
    let n = 0;
    let progress = 0;
    const t0 = performance.now();
    const plan = await planRoster({ gd, account: acc, order: ids, newId: () => String(n++), run: (req: SearchRequest) => Promise.resolve(runSearch(req)), onProgress: () => { progress++; } });
    const total = ms(t0);
    // eslint-disable-next-line no-console
    console.log(`[perf] roster of 10 on 1500 pieces: ${Math.round(total / 100) / 10} s, ${plan.searches} searches, ${progress} progress events, entries ${plan.entries.length}, limited ${plan.notes.filter((x) => /incomplete|limited/.test(x)).length} notes`);
    expect(plan.entries.length).toBe(10);
  });
});
