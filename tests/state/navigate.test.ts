import { describe, expect, it } from 'vitest';
import { NAV, type ScreenId } from '@/domain/ocr/screenNav';
import type { Point, ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import { navigate, type NavDeps } from '@/state/navigate';

const near = (a: Point, b: Point) => Math.abs(a.x - b.x) < 40 && Math.abs(a.y - b.y) < 40;

/** A pretend game: screens change on the route table's clicks only. */
class FakeGame {
  screen: ScreenId;
  clicks: string[] = [];
  ignoreNext = 0;
  unknownTexts = false;
  constructor(start: ScreenId) {
    this.screen = start;
  }
  texts(): Record<string, string> {
    if (this.unknownTexts) return { title: '°' };
    const s = this.screen;
    const t: Record<string, string> = {};
    if (s === 'lobby') t.carousel = 'Combatants';
    else if (s === 'main-menu') t.menuitem = 'Arkhianon Supply';
    else if (s === 'combatant-list') t.title = 'Combatant List';
    else if (s === 'details') t.title = 'Details';
    else if (s.startsWith('storage')) {
      t.title = 'Storage';
      t.bottom = s === 'storage-fragments' ? 'Memory Fragments' : s === 'storage-materials' ? 'Materials' : 'Currency';
    } else if (s === 'partner-list') t.title = 'Partner List';
    return t;
  }
  deps(): NavDeps {
    return {
      read: async () => ({ width: 2560, height: 1440, texts: this.texts(), colors: {} }) as ScreenReadReply,
      click: async (p) => {
        this.clicks.push(`${p.x},${p.y}`);
        if (this.ignoreNext > 0) {
          this.ignoreNext--;
          return;
        }
        const s = this.screen;
        if (near(p, NAV.menu) && s !== 'main-menu') this.screen = 'main-menu';
        else if (s === 'lobby' && near(p, NAV.lobbyCombatants)) this.screen = 'combatant-list';
        else if (s === 'main-menu' && near(p, NAV.menuStorage)) this.screen = 'storage-fragments';
        else if (s === 'main-menu' && near(p, NAV.menuClose)) this.screen = 'lobby';
        else if (s === 'combatant-list' && near(p, NAV.firstCard)) this.screen = 'details';
        else if (s === 'details' && near(p, NAV.back)) this.screen = 'combatant-list';
        else if (s === 'combatant-list' && near(p, NAV.back)) this.screen = 'lobby';
        else if (s.startsWith('storage') && near(p, NAV.back)) this.screen = 'lobby';
        else if (s === 'storage-materials' && near(p, NAV.storageFragmentsTab)) this.screen = 'storage-fragments';
        else if (s === 'partner-list' && near(p, NAV.back)) this.screen = 'lobby';
      },
      sleep: async () => undefined,
    };
  }
}

describe('navigate', () => {
  it('lobby to the first character, and from a partner list', async () => {
    const g = new FakeGame('lobby');
    expect(await navigate('details', g.deps())).toMatchObject({ ok: true, screen: 'details' });
    expect(g.clicks).toHaveLength(2);
    const h = new FakeGame('partner-list');
    expect(await navigate('details', h.deps())).toMatchObject({ ok: true, screen: 'details' });
    expect(h.clicks).toHaveLength(3); // Back, Combatants, first card
  });
  it('walks to Storage > Memory Fragments from anywhere it knows', async () => {
    for (const start of ['lobby', 'details', 'storage-materials', 'main-menu', 'combatant-list'] as ScreenId[]) {
      const g = new FakeGame(start);
      expect(await navigate('storage-fragments', g.deps()), start).toMatchObject({ ok: true, screen: 'storage-fragments' });
    }
  });
  it('repeats a click the game ignored, once', async () => {
    const g = new FakeGame('lobby');
    g.ignoreNext = 1;
    expect(await navigate('combatant-list', g.deps())).toMatchObject({ ok: true });
    expect(g.clicks).toHaveLength(2);
    const stuck = new FakeGame('lobby');
    stuck.ignoreNext = 5;
    const r = await navigate('combatant-list', stuck.deps());
    expect(r.ok).toBe(false);
    expect(stuck.clicks).toHaveLength(2);
  });
  it('clicks nothing on a screen it does not know', async () => {
    const g = new FakeGame('lobby');
    g.unknownTexts = true;
    const r = await navigate('details', g.deps());
    expect(r).toMatchObject({ ok: false, screen: 'unknown' });
    expect(g.clicks).toEqual([]);
  });
  it('closes a main menu that was opened over the screen it leads to (Storage open underneath)', async () => {
    const g = new FakeGame('main-menu');
    let under: ScreenId = 'storage-materials';
    const base = g.deps();
    const deps: NavDeps = {
      ...base,
      click: async (p) => {
        g.clicks.push(`${p.x},${p.y}`);
        if (g.screen === 'main-menu' && near(p, NAV.menuStorage)) return; // already on Storage: nothing happens
        if (g.screen === 'main-menu' && near(p, NAV.menuClose)) g.screen = under;
        else if (g.screen === 'storage-materials' && near(p, NAV.storageFragmentsTab)) g.screen = 'storage-fragments';
      },
    };
    expect(await navigate('storage-fragments', deps)).toMatchObject({ ok: true, screen: 'storage-fragments' });
    expect(under).toBe('storage-materials');
  });
  it('already there: no click', async () => {
    const g = new FakeGame('combatant-list');
    expect(await navigate('combatant-list', g.deps())).toMatchObject({ ok: true, steps: [] });
    expect(g.clicks).toEqual([]);
  });
});
