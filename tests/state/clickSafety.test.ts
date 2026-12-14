import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AFFINITY, DETAILS, FRAGMENT_LIST, nextPortraitClick, REF_H, REF_W, SET_FILTER, setCardClick, SWAP_CONFIRM } from '@/domain/ocr/characterScreens';
import { STORAGE_LAYOUT, STORAGE_TRASH } from '@/domain/ocr/fragmentScreen';
import { NAV } from '@/domain/ocr/screenNav';

/**
 * Click safety (E2, the owner 2026-11-20): the game helpers may only click named, measured spots, and the few spots
 * that sit next to a risky button are clicked only after the button's label was read. This cannot press a real
 * Remove/Dismantle/Craft/Upgrade button, so it checks what the code can promise without the game:
 *  1. every click or drag in the helper sources uses a named layout constant (never a literal coordinate),
 *  2. every such spot lies inside the 2560x1440 reference screen,
 *  3. the spots that need a label check (Equip/Change button, trash icon, next arrow) are clicked only inside
 *     that check,
 *  4. no helper source clicks anything named remove, dismantle, craft or upgrade, and the upgrade watcher
 *     never sends input at all.
 * The Rust side separately refuses clicks outside the chosen window or when no scan runs (src-scan tests).
 */
const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const HELPERS = ['src/state/equipScan.ts', 'src/state/markPass.ts', 'src/state/scan.ts'];

type P = { x: number; y: number };
const inside = (p: P) => p.x >= 0 && p.x <= REF_W && p.y >= 0 && p.y <= REF_H;

/** Every point the helpers can click or drag between, with where it comes from. */
function allTargets(): { name: string; p: P }[] {
  const out: { name: string; p: P }[] = [];
  const add = (name: string, p: P) => out.push({ name, p });
  for (const [k, p] of Object.entries(DETAILS.tabs)) add(`DETAILS.tabs.${k}`, p);
  add('DETAILS.backArrow', DETAILS.backArrow);
  for (const [k, p] of Object.entries(DETAILS.circles)) add(`DETAILS.circles.${k}`, p);
  add('AFFINITY.heart', AFFINITY.heart);
  add('AFFINITY.close', AFFINITY.close);
  FRAGMENT_LIST.cells.forEach((p, i) => add(`FRAGMENT_LIST.cells[${i}]`, p));
  add('FRAGMENT_LIST.equipButton', FRAGMENT_LIST.equipButton);
  add('SWAP_CONFIRM.confirm', SWAP_CONFIRM.confirm);
  for (const k of ['filterButton', 'panelClose', 'panelReset', 'setSelect', 'apply', 'cancel'] as const) add(`SET_FILTER.${k}`, SET_FILTER[k]);
  for (const [i, c] of SET_FILTER.columns.entries()) {
    for (let row = 0; row < 6; row++) add(`SET_FILTER.columns[${i}] row ${row}`, { x: c.clickX, y: SET_FILTER.gridTop + SET_FILTER.clickDy + row * SET_FILTER.cardHeight });
  }
  add('SET_FILTER.scroll.from', SET_FILTER.scroll.from);
  add('SET_FILTER.scroll.to', SET_FILTER.scroll.to);
  add('STORAGE_LAYOUT.nextArrow', STORAGE_LAYOUT.nextArrow);
  add('STORAGE_TRASH.button', STORAGE_TRASH.button);
  for (const [k, p] of Object.entries(NAV)) add(`NAV.${k}`, p);
  for (let y = 0; y <= REF_H; y += 20) {
    const p = nextPortraitClick(y);
    if (p) add(`nextPortraitClick(${y})`, p);
  }
  return out;
}

describe('game helper click safety', () => {
  it('only clicks spots inside the 2560x1440 reference screen', () => {
    const targets = allTargets();
    expect(targets.length).toBeGreaterThan(60);
    for (const t of targets) expect(inside(t.p), `${t.name} ${JSON.stringify(t.p)}`).toBe(true);
    expect(REF_W).toBe(2560);
    expect(REF_H).toBe(1440);
  });

  it('never moves the next-character click below the portrait column (the grid button starts there)', () => {
    for (let y = -200; y <= 3000; y += 7) {
      const p = nextPortraitClick(y)!;
      expect(p.y).toBeLessThanOrEqual(DETAILS.columnMaxClickY);
      expect(p.x).toBe(107);
    }
  });

  it('keeps every other target away from the Equip/Remove spot', () => {
    const equip = FRAGMENT_LIST.equipButton;
    const others = allTargets().filter((t) => t.name !== 'FRAGMENT_LIST.equipButton');
    // Nothing else may sit within 40 px of the button that reads Remove when a piece is worn.
    for (const t of others) expect(Math.hypot(t.p.x - equip.x, t.p.y - equip.y), t.name).toBeGreaterThan(40);
  });

  it('sends every click and drag through a named layout constant, never a literal coordinate', () => {
    const named = /^(DETAILS\.|NAV\.|AFFINITY\.|FRAGMENT_LIST\.|SWAP_CONFIRM\.|SET_FILTER\.|STORAGE_TRASH\.|STORAGE_LAYOUT\.|LIST_SCROLL\.|nextPortraitClick\(|p$|from$|to$)/;
    let calls = 0;
    for (const file of HELPERS) {
      const src = read(file);
      for (const m of src.matchAll(/\b(?:await\s+)?(click|drag)\(([^;]*?)\);/g)) {
        calls++;
        const args = m[2].split(/,(?![^()]*\))/).map((a) => a.trim());
        for (const a of args) {
          if (/^(hwnd|REF_W|REF_H|win\.hwnd|STORAGE_LAYOUT\.ref(Width|Height))$/.test(a)) continue;
          if (/^(p|from|to)\.(x|y)$|^STORAGE_LAYOUT\.nextArrow\.(x|y)$/.test(a)) continue;
          expect(named.test(a), `${file}: ${m[1]}(${m[2]}) argument "${a}"`).toBe(true);
          expect(/^\d/.test(a) || /^\{/.test(a), `${file}: literal coordinate in ${m[0]}`).toBe(false);
        }
      }
    }
    expect(calls).toBeGreaterThan(20);
  });

  it('gives the click helpers only named spots, or a set card inside the Select set dialog grid', () => {
    const src = read('src/state/equipScan.ts');
    const firstArgs = [...src.matchAll(/(?:clickTo|clickFor|clickCard)\(([^,)]*(?:\([^)]*\))?[^,)]*),/g)].map((m) => m[1].trim()).filter((a) => !/^(p|\w+: Point)$/.test(a));
    expect(firstArgs.length).toBeGreaterThanOrEqual(9);
    for (const a of firstArgs) expect(/^(DETAILS\.|SET_FILTER\.|setCardClick\()/.test(a), `clickTo/clickFor argument "${a}"`).toBe(true);
    // A card found by the screen reader can only produce a click inside the dialog's card grid and at a card column.
    for (let top = SET_FILTER.gridTop; top < SET_FILTER.gridBottom; top += 11) {
      for (const column of [0, 1]) {
        const p = setCardClick({ column, top, picked: false });
        expect(p.y).toBeGreaterThanOrEqual(SET_FILTER.gridTop);
        expect(p.y).toBeLessThanOrEqual(SET_FILTER.gridBottom + SET_FILTER.clickDy);
        expect(SET_FILTER.columns.map((c) => c.clickX)).toContain(p.x);
      }
    }
  });

  it('clicks the Equip/Change button only after reading its label, and the trash icon and next arrow only after their checks', () => {
    const equip = read('src/state/equipScan.ts');
    const call = 'await click(FRAGMENT_LIST.equipButton)';
    const at = equip.indexOf(call);
    expect(at).toBeGreaterThan(0);
    expect(equip.slice(Math.max(0, at - 220), at)).toMatch(/button === 'equip' \|\| button === 'change'/);
    // The button's position is named once in the whole file: no other code path can click it.
    expect((equip.match(/FRAGMENT_LIST\.equipButton/g) ?? []).length).toBe(1);

    const mark = read('src/state/markPass.ts');
    const trash = mark.indexOf('await click(STORAGE_TRASH.button)');
    expect(trash).toBeGreaterThan(0);
    expect(mark.slice(Math.max(0, trash - 400), trash)).toMatch(/!trashUnmarked\(r\)\) throw new Stop/);
    const next = mark.indexOf('await click(STORAGE_LAYOUT.nextArrow)');
    expect(next).toBeGreaterThan(0);
    expect(mark.slice(Math.max(0, next - 200), next)).toMatch(/!hasNextArrow\(STORAGE_LAYOUT, r\)\) throw new Stop/);
    expect((mark.match(/click\(STORAGE_TRASH\.button\)/g) ?? []).length).toBe(1);
  });

  it('never clicks or names a Remove, Dismantle, Craft or Upgrade button as a target, and the upgrade watcher sends no input', () => {
    for (const file of HELPERS) {
      for (const m of read(file).matchAll(/\b(?:await\s+)?(?:click|drag)\(([^;]*?)\);/g)) expect(m[1], `${file}: ${m[0]}`).not.toMatch(/remove|dismantle|craft|upgrade/i);
    }
    for (const layout of [DETAILS, AFFINITY, FRAGMENT_LIST, SWAP_CONFIRM, SET_FILTER, STORAGE_TRASH]) {
      for (const key of Object.keys(layout)) expect(key, `layout key ${key}`).not.toMatch(/remove|dismantle|craft|upgrade/i);
    }
    const watch = read('src/state/upgradeWatch.ts');
    expect(watch).not.toMatch(/\bapi\.(click|drag|scroll)\b|\bdrag\(/);
  });

  it('keeps the safety limits that stop a runaway run', () => {
    const equip = read('src/state/equipScan.ts');
    expect(equip).toMatch(/MAX_CHARACTERS = 80/);
    expect(equip).toMatch(/MAX_LIST_SCREENS = 40/);
    // Input from the player is waited out at most three times per run (soft pause), and every pause re-reads the screen first.
    expect(equip).toMatch(/You touched the mouse or keyboard more than/);
    expect(equip).toMatch(/settleAfterPause/);
    expect(equip).toMatch(/The game is not the window in front, so I stopped\. Nothing was clicked\./);
    expect(equip).toMatch(/regainGame/);
    expect(read('src/state/markPass.ts')).toMatch(/You touched the mouse or keyboard more than/);
    expect(read('src/state/scan.ts')).toMatch(/You touched the mouse or keyboard more than/);
  });
});
