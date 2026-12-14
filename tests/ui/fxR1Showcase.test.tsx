// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultCharacterState } from '@/domain/calc/stats';
import { bundledGameData } from '@/domain/gameData';
import { relicData } from '@/domain/relics/relics';
import { emptyAccount } from '@/persistence/schema';
import { readFileSync } from 'node:fs';
import { useApp } from '@/state/store';

const gd = bundledGameData();
type RelicIn = { slot: string; name: string; star: number }[];
const inputs: { relics?: RelicIn }[] = [];
vi.mock('@/ui/showcase', async (orig) => {
  const real = await orig<typeof import('@/ui/showcase')>();
  return { ...real, renderShowcase: vi.fn(async (input: { relics?: RelicIn }) => (inputs.push(input), 'data:x')) };
});

const KEY = 'czno.showcase.showRelics';
const pick = (slot: string) => relicData.items.find((i) => i.slot === slot)!;
const save = (id: string, favorite: number) => ({
  id, name: id, score: 1, favorite, locked: false, slots: [1],
  relics: [pick('accessory'), pick('weapon'), pick('armor')].map((i) => ({ id: i.id, star: 5 })),
});
function setup(state: Record<string, unknown> | null) {
  const account = emptyAccount();
  if (state) account.characters.beryl = { ...defaultCharacterState(gd, 'beryl'), ...state } as never;
  act(() => useApp.setState({ gd, account }));
}

describe('FX-R1 showcase relics', () => {
  beforeEach(() => { inputs.length = 0; try { localStorage.removeItem(KEY); } catch { /* */ } });
  afterEach(cleanup);

  it('uses one height and font size and keeps every toolbar label on one line', async () => {
    setup(null);
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    const style = document.createElement('style');
    style.textContent = readFileSync('src/ui/styles/app.css', 'utf8');
    document.head.append(style);
    try {
      render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
      const controls = screen.getByTestId('showcase-dialog').querySelectorAll('.modal-foot button, .modal-foot label');
      expect(controls.length).toBeGreaterThan(10);
      for (const control of controls) {
        const css = getComputedStyle(control);
        expect([css.height, css.fontSize, css.whiteSpace], control.textContent ?? '').toEqual(['30px', '12px', 'nowrap']);
      }
    } finally {
      style.remove();
    }
  });

  it('checkbox exists, is on by default; toggling passes no relics and saves the key', async () => {
    setup({ saveData: [save('a', 1)], saveDataPick: 'a' });
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
    const box = screen.getByTestId('showcase-show-relics') as HTMLInputElement;
    expect(screen.getByText('Show relics')).toBeTruthy();
    expect(box.checked).toBe(true);
    await waitFor(() => expect(inputs.at(-1)?.relics?.length).toBe(3));
    fireEvent.click(box);
    expect(box.checked).toBe(false);
    await waitFor(() => expect(inputs.at(-1)?.relics).toEqual([]));
    expect(localStorage.getItem(KEY)).toBe('0');
    fireEvent.click(box);
    await waitFor(() => expect(inputs.at(-1)?.relics?.length).toBe(3));
    expect(localStorage.getItem(KEY)).toBe('1');
  });

  it('a picked Save Data passes its 3 relics in weapon / armor / accessory order', async () => {
    setup({ saveData: [save('a', 0), save('b', 1)], saveDataPick: 'a' });
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
    await waitFor(() => expect(inputs.at(-1)?.relics?.length).toBe(3));
    expect(inputs.at(-1)!.relics!.map((r) => r.slot)).toEqual(['weapon', 'armor', 'accessory']);
    expect(inputs.at(-1)!.relics!.every((r) => r.star === 5)).toBe(true);
  });

  it('no pick uses the top save (favourite mark first, then score), like the rest of the app', async () => {
    const tag = (id: string, ids: string[]) => ({ ...save(id, 0), relics: ids.map((rid) => ({ id: rid, star: 3 })) });
    const w = relicData.items.filter((i) => i.slot === 'weapon');
    setup({ saveData: [{ ...tag('a', [w[0].id]), score: 999 }, { ...tag('b', [w[1].id]), favorite: 2, score: 1 }], saveDataPick: null });
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
    await waitFor(() => expect(inputs.at(-1)?.relics?.length).toBe(1));
    expect(inputs.at(-1)!.relics![0].name).toBe(w[1].name);
  });

  it('a stale pick (save no longer there) falls back to the top save', async () => {
    setup({ saveData: [save('a', 1)], saveDataPick: 'gone' });
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
    await waitFor(() => expect(inputs.at(-1)?.relics?.length).toBe(3));
  });

  it("a 'manual' pick passes the hand-entered relics", async () => {
    const a = pick('armor');
    setup({ saveData: [save('a', 1)], saveDataPick: 'manual', manualRelics: [{ id: a.id, star: 4 }] });
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
    await waitFor(() => expect(inputs.at(-1)?.relics?.length).toBe(1));
    expect(inputs.at(-1)!.relics![0]).toMatchObject({ slot: 'armor', star: 4, name: a.name });
  });

  it("saveDataPick 'none' gives no relics", async () => {
    setup({ saveData: [save('a', 1)], saveDataPick: 'none' });
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
    await waitFor(() => expect(inputs.length).toBeGreaterThan(0));
    expect(inputs.at(-1)?.relics).toEqual([]);
  });

  it('no Save Data gives no relics', async () => {
    setup(null);
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
    await waitFor(() => expect(inputs.length).toBeGreaterThan(0));
    expect(inputs.at(-1)?.relics).toEqual([]);
  });
});
