// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickSearch, searchOptionLabels } from '../helpers/searchSelect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isRelicNew, markRelicsSeen, readSeenRelics } from '@/ui/relicSeen';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { chaosWorldNumber, relicData } from '@/domain/relics/relics';
import { advisorCharacter, clearRelicAdvisorCache, judgeRelic } from '@/domain/relics/advisor';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('Relics page (display only, run 5)', () => {
  it('opens on the pieces new to the newest Chaos world (16), says that relics change no score, and shows no Sortie piece', async () => {
    render(<RelicsPage />);
    await userEvent.hover(document.querySelector('.page-head .tip')!); // 5.0.136: the long subtitle is in an info tip unless advanced details are on
    expect(screen.getByTestId('relic-count')).toHaveTextContent('16 Chaos relics · new in Celestial Bulwark');
    expect(screen.getByText(/Browsing this list changes nothing/)).toBeInTheDocument();
    expect(screen.getByTestId('relic-this-season')).toHaveClass('on');
    expect(screen.getByTestId('relic-this-season')).toHaveTextContent('New in latest world');
    expect(screen.queryAllByTestId('relic-world-badge').some((b) => b.textContent === 'Sortie')).toBe(false);
    for (const card of screen.getAllByTestId(/^relic-eq_/)) expect(within(card).getByTestId('relic-new')).toHaveTextContent('New');
  });

  it('keeps unknown sources accessible in List view and allows manual comparison', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.type(screen.getByTestId('relic-search'), 'Dark Grip');
    await user.click(within(screen.getByTestId('relic-view')).getByText('List'));
    const row = within(screen.getByTestId('relic-eq_p_var_001'));
    await user.click(row.getByText('Details'));
    expect(within(row.getByTestId('relic-obtain')).getByText('Unknown')).toBeVisible();
    await user.click(row.getByRole('button', { name: 'Compare' }));
    await user.click(row.getByRole('button', { name: 'Comparing' }));
  });

  it('the New badge is for live-season pieces only and is gone on the next visit (5.0.118)', async () => {
    const user = userEvent.setup();
    const first = render(<RelicsPage />);
    expect(screen.getAllByTestId('relic-new').length).toBe(16);
    first.unmount();
    render(<RelicsPage />);
    expect(screen.queryByTestId('relic-new')).toBeNull();
    // earlier seasons never carry the badge, even on a fresh PC
    localStorage.clear();
    cleanup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    for (const card of screen.getAllByTestId(/^relic-eq_/)) {
      const hasNew = within(card).queryByTestId('relic-new') !== null;
      const badge = within(card).queryByTestId('relic-world-badge')?.textContent ?? '';
      if (!badge.startsWith('Celestial Bulwark')) expect(hasNew).toBe(false);
    }
  });

  it('the seen-piece memory survives missing or throwing storage', () => {
    const boom = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(readSeenRelics(boom).size).toBe(0);
    expect(() => markRelicsSeen(['a'], boom)).not.toThrow();
    expect(() => markRelicsSeen(['a'], null)).not.toThrow();
    expect(isRelicNew({ id: 'a', newInSeason: 'disaster_s04' }, 'disaster_s05', new Set())).toBe(false);
    expect(isRelicNew({ id: 'a', newInSeason: 'disaster_s05' }, 'disaster_s05', new Set())).toBe(true);
    expect(isRelicNew({ id: 'a', newInSeason: 'disaster_s05' }, 'disaster_s05', new Set(['a']))).toBe(false);
  });

  it('5.0.133: Chaos and Sortie are separate sections; General replaces season-less pieces; no season chips', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    expect(screen.getByTestId('relic-count')).toHaveTextContent('249 Chaos relics');
    expect(screen.queryByText(/Season \d/)).toBeNull();
    for (const b of screen.getAllByTestId('relic-world-badge')) expect(b.textContent).not.toBe('Sortie');
    // General: either the piece has no world assignment or it appears in all 10 worlds.
    await pickSearch(screen.getByTestId('relic-world'), 'general');
    expect(screen.getByTestId('relic-count')).toHaveTextContent('45 Chaos relics');
    for (const b of screen.getAllByTestId('relic-world-badge')) {
      const id = b.closest<HTMLElement>('[data-testid^="relic-eq_"]')!.dataset.testid!;
      const unknown = ['relic-eq_p_var_001', 'relic-eq_p_var_005', 'relic-eq_p_var_010'].includes(id);
      expect(b.textContent).toBe(unknown ? 'World unknown' : 'General');
    }
    // the worlds by their game names; plain names, no season tags on relic surfaces
    const opts = await searchOptionLabels(screen.getByTestId('relic-world'));
    expect(opts).toEqual(expect.arrayContaining(['All Chaos worlds', 'General (not tied to one world)', "Twin Star's Shadow", 'Swamp of Judgment', 'City of Mist', 'The Foretold Ruin', 'Celestial Bulwark']));
    expect(opts.some((o) => /Season|Assault/i.test(o))).toBe(false);
    await userEvent.keyboard('{Escape}');
    await pickSearch(screen.getByTestId('relic-world'), 'chaos_10');
    expect(screen.getByTestId('relic-count')).toHaveTextContent('29 Chaos relics');
    await user.type(screen.getByTestId('relic-search'), 'Wings of Light');
    expect(screen.getByTestId('relic-eq_p_dll_005')).toHaveTextContent('Wings of Light');
    await user.clear(screen.getByTestId('relic-search'));
    // Sortie section: only Sortie pieces, no world filter, no New to Chaos chip
    await user.click(within(screen.getByTestId('relic-section')).getByRole('tab', { name: 'Sortie relics' }));
    expect(screen.getByTestId('relic-count')).toHaveTextContent('277 Sortie relics');
    expect(screen.queryByTestId('relic-world')).toBeNull();
    expect(screen.queryByTestId('relic-this-season')).toBeNull();
    expect(screen.queryByTestId('relic-roster-filter')).toBeNull();
    expect(screen.getByTestId('relic-sortie-note')).toBeInTheDocument();
    for (const b of screen.getAllByTestId('relic-world-badge')) expect(b).toHaveTextContent(/^Sortie$/);
    await user.click(within(screen.getByTestId('relic-section')).getByRole('tab', { name: 'Chaos relics' }));
    await user.click(screen.getByTestId('relic-clear'));
    expect(screen.getByTestId('relic-count')).toHaveTextContent('16 Chaos relics');
  });

  it('5.0.133: a piece in several worlds shows the first world and +N, every world on hover', async () => {
    const user = userEvent.setup();
    const multi = relicData.items.find((i) => !i.sortieOnly && (i.chaosWorlds ?? []).length > 2)!;
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    await user.type(screen.getByTestId('relic-search'), multi.name);
    const badge = within(screen.getByTestId(`relic-${multi.id}`)).getByTestId('relic-world-badge');
    // Changed round 3b: the card and the popup badge share one label function, newest world first (was the authored order).
    const names = [...multi.chaosWorlds!].sort((a, b) => chaosWorldNumber(b) - chaosWorldNumber(a) || b.localeCompare(a)).map((w) => relicData.meta.chaosNames![w]);
    expect(badge).toHaveTextContent(`${names[0]} +${names.length - 1}`);
    expect(badge).toHaveAttribute('title', `Found in: ${names.join(', ')}`);
  });

  it('shows the star grades out of 5', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.type(screen.getByTestId('relic-search'), 'Core Disassembler');
    // The tile shows the 5-star value; every grade is in the row's hover text.
    const row = await screen.findByTestId('relic-stats');
    expect(row.textContent).toMatch(/Attack\s*74/);
    expect(row.getAttribute('title') ?? '').toMatch(/1\/5★ 25/);
    expect(row.getAttribute('title') ?? '').toMatch(/5\/5★ 74/);
  });

  it('finds the Core Disassembler: Rare weapon, Celestial Bulwark, Attack 25 at 1 star, a Self line', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.type(screen.getByTestId('relic-search'), 'Core Disassembler');
    const card = await screen.findByTestId('relic-eq_ds05_002');
    expect(within(card).getByText('Weapon')).toBeInTheDocument();
    expect(within(card).getByText('Rare')).toBeInTheDocument();
    const world = within(card).getByTestId('relic-world-badge');
    expect(world).toHaveTextContent(/^Celestial Bulwark$/);
    expect(world).toHaveAttribute('title', 'Found in: Celestial Bulwark');
    expect(within(card).getByTestId('relic-picture')).toHaveAttribute('src', expect.stringMatching(/relics\/relic_\d+\.webp$/));
    expect(within(card).getByTestId('relic-stats')).toHaveTextContent(/Attack.*74/);
    expect(within(card).getByTestId('relic-stats')).toHaveAttribute('title', expect.stringMatching(/1\/5★ 25/));
    expect(within(card).getByTestId('relic-scope-self')).toBeInTheDocument();
    expect(screen.getByTestId('relic-count')).toHaveTextContent('1 piece found');
  });

  it('filters by slot, Chaos world and team effects, and clears the filters', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.click(screen.getByTestId('relic-this-season'));
    await user.click(screen.getByTestId('relic-slot-accessory'));
    const acc = Number(/^(\d+) /.exec(screen.getByTestId('relic-count').textContent ?? '')?.[1]);
    expect(acc).toBeGreaterThan(0);
    await user.click(screen.getByTestId('relic-scope-team-filter'));
    const n = Number(/^(\d+) /.exec(screen.getByTestId('relic-count').textContent ?? '')?.[1]);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(acc);
    for (const card of screen.getAllByTestId(/^relic-eq_/)) expect(within(card).getAllByTestId('relic-scope-team').length).toBeGreaterThan(0);
    await user.click(screen.getByTestId('relic-clear'));
    expect(screen.getByTestId('relic-count')).toHaveTextContent('16 Chaos relics');
    await user.click(screen.getByTestId('relic-this-season'));
    await pickSearch(screen.getByTestId('relic-world'), 'chaos_10');
    expect(screen.getByTestId('relic-count')).toHaveTextContent('29 Chaos relics');
    await user.type(screen.getByTestId('relic-search'), 'Wings of Light');
    expect(screen.getByTestId('relic-eq_p_dll_005')).toHaveTextContent('Wings of Light');
  });

  it('Q11: a slot group collapses and expands', async () => {
    render(<RelicsPage />);
    await userEvent.click(screen.getByTestId('relic-toggle-armor'));
    expect(within(screen.getByTestId('relic-group-armor')).queryAllByTestId(/^relic-eq_/)).toHaveLength(0);
    await userEvent.click(screen.getByTestId('relic-toggle-armor'));
    expect(within(screen.getByTestId('relic-group-armor')).getAllByTestId(/^relic-eq_/).length).toBeGreaterThan(0);
  });

  it('groups the pieces by slot with headings and counts, and puts the stat row in the head, above the effect lines (tile 2026-12-12)', () => {
    render(<RelicsPage />);
    expect(within(screen.getByTestId('relic-group-weapon')).getAllByTestId(/^relic-eq_/)).toHaveLength(6);
    expect(within(screen.getByTestId('relic-group-armor')).getAllByTestId(/^relic-eq_/)).toHaveLength(5);
    expect(within(screen.getByTestId('relic-group-accessory')).getAllByTestId(/^relic-eq_/)).toHaveLength(5);
    const order = screen.getAllByTestId(/^relic-group-/).map((g) => g.getAttribute('data-testid'));
    expect(order).toEqual(['relic-group-weapon', 'relic-group-armor', 'relic-group-accessory']);
    const card = screen.getByTestId('relic-eq_ds05_005');
    const line = within(card).getAllByTestId('relic-line')[0];
    const stats = within(card).getByTestId('relic-stats');
    expect(stats.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no Suggested-for footer on a card, and no .5 footnote for 5-star stats', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    expect(screen.queryAllByTestId('relic-fits')).toHaveLength(0);
    expect(screen.queryByText(/Suggested for:|Not a top pick/)).toBeNull();
    // 5.0.143: Dahlia's in-game pick makes the Fragment hers. It still fits Chizuru.
    const chizuru = advisorCharacter('chizuru', null, 'dps-atk')!;
    expect(judgeRelic(relicData.items.find((i) => i.id === 'eq_g05_002')!, chizuru).fit).toBe('fits');
    // the owner 2026-12-12: no 5-star stat ends in .5 (only some 2-star ones), so the cards never show a * and the footnote stays hidden.
    expect(screen.queryByTestId('relic-footnote')).toBeNull();
    expect(screen.queryAllByTestId('relic-fallback-for')).toHaveLength(0);
    await user.type(screen.getByTestId('relic-search'), 'Runic Hammer');
    expect(screen.queryByTestId('relic-footnote')).toBeNull();
    // Chizuru's weapon is Criticism of Discord (+18% Attack, always on); it is not new to the newest Chaos world, so switch the "New to Chaos" filter off to see it.
    await user.click(screen.getByTestId('relic-this-season'));
    await user.clear(screen.getByTestId('relic-search'));
    await user.type(screen.getByTestId('relic-search'), 'Criticism of Discord');
    expect(within(screen.getByTestId('relic-eq_pub_038')).queryByTestId('relic-fits')).toBeNull();
  });

  it('2026-12-12: no "Fallback for" or "Suggested for" footer on any card, even in the limited pool of the live season', () => {
    const all = relicData.items;
    relicData.items = all.filter((i) => i.newInSeason === 'disaster_s05');
    clearRelicAdvisorCache();
    try {
      render(<RelicsPage />);
      expect(screen.getAllByTestId(/^relic-eq_/).length).toBeGreaterThan(0);
      expect(screen.queryAllByTestId("relic-fallback-for")).toHaveLength(0);
      expect(screen.queryAllByTestId("relic-fits")).toHaveLength(0);
    } finally {
      relicData.items = all;
      clearRelicAdvisorCache();
    }
  });

  it('keeps the long explanation behind "About this page" and says Sortie, never Assault', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    expect(screen.getByTestId('relic-about')).toHaveTextContent('About this page');
    expect(screen.getByTestId('relic-section')).toHaveTextContent('Sortie relics');
    expect(screen.getByTestId('relic-section').textContent ?? '').not.toMatch(/Assault/i);
  });

  it('2026-12-01: a line with gameText shows the game wording on the card, the search finds either wording, and the advisor still reads text', async () => {
    const user = userEvent.setup();
    const piece = relicData.items.find((i) => i.id === 'eq_ds05_002')!;
    const original = piece.lines.map((l) => l.gameText);
    const oldText = piece.lines[0].text;
    piece.lines[0].gameText = 'Reworded by the game devs';
    try {
      render(<RelicsPage />);
      await user.type(screen.getByTestId('relic-search'), 'Core Disassembler');
      const card = await screen.findByTestId('relic-eq_ds05_002');
      expect(card).toHaveTextContent('Reworded by the game devs');
      expect(card).not.toHaveTextContent(oldText);
      expect(piece.lines[0].text).toBe(oldText);
      await user.clear(screen.getByTestId('relic-search'));
      await user.type(screen.getByTestId('relic-search'), 'reworded by the game');
      expect(await screen.findByTestId('relic-eq_ds05_002')).toBeInTheDocument();
    } finally {
      piece.lines.forEach((l, i) => {
        if (original[i] === undefined) delete l.gameText;
        else l.gameText = original[i];
      });
    }
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();
    render(<RelicsPage />);
    await user.type(screen.getByTestId('relic-search'), 'zzz-no-such-relic');
    expect(screen.getByText('No relic matches')).toBeInTheDocument();
  });
});
