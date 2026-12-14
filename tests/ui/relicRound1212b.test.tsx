// @vitest-environment jsdom
// 2026-12-12 (round B): uniform relic cards with a Details overlay, no duplicated frequency, no footers, BiS badge, List view layout.
import { cleanup, render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { RelicsPage } from '@/ui/pages/RelicsPage';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { LineView, RelicTile, lineFrequency, textStatesLimit } from '@/ui/components/RelicTile';
import { relicData, type RelicLine } from '@/domain/relics/relics';

afterEach(() => cleanup());

const baseLine: RelicLine = { text: 'Deal 10% more damage', scope: 'self', kinds: [], keywords: [], structuredTargets: [] };

describe('effect frequency is not repeated (2026-12-12)', () => {
  it('drops the grey frequency when the text already says it, keeps it otherwise', () => {
    expect(textStatesLimit('Gain 5 Ego. 2 times per turn')).toBe(true);
    expect(textStatesLimit('Deal damage once per battle')).toBe(true);
    expect(textStatesLimit('Gain 3 Shield (max 3 stacks)')).toBe(true);
    expect(textStatesLimit('This effect cannot stack')).toBe(true);
    expect(textStatesLimit('Deal 10% more damage')).toBe(false);
    expect(lineFrequency({ ...baseLine, text: 'Gain Ego 2 times per turn', frequency: '2 per turn' })).toBeNull();
    expect(lineFrequency({ ...baseLine, frequency: '2 per turn' })).toBe('2 per turn');
    const { container, rerender } = render(<ul><LineView line={{ ...baseLine, text: 'Gain Ego 2 times per turn', frequency: '2 per turn' }} /></ul>);
    expect(container.textContent).not.toContain('2 per turn');
    rerender(<ul><LineView line={{ ...baseLine, frequency: '2 per turn' }} /></ul>);
    expect(container.textContent).toContain('· 2 per turn');
  });
});

describe('Details overlay keeps the card height (2026-12-12)', () => {
  // jsdom has no layout: fake the measured heights. The effects area "overflows" unless the test sets window.__fits.
  const sh = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
  const ch = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
  beforeAll(() => {
    const clipped = (el: HTMLElement) => el.classList.contains('rtile-effects') && el.classList.contains('clipped');
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return clipped(this) ? ((globalThis as { __fits?: boolean }).__fits ? 80 : 200) : 0; } });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return clipped(this) ? 100 : 0; } });
  });
  afterAll(() => {
    if (sh) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', sh);
    if (ch) Object.defineProperty(HTMLElement.prototype, 'clientHeight', ch);
    delete (globalThis as { __fits?: boolean }).__fits;
  });
  it('Details shows only when the measured effects overflow, and the fade goes with it', () => {
    (globalThis as { __fits?: boolean }).__fits = true;
    // Round 3b: a card with How to obtain data always has Details; this one has none, so it shows only on overflow.
    const noObtain = () => ({ ...long(), sortieOnly: true, obtain: undefined });
    const fit = render(<RelicTile item={noObtain()} testId="tile" clamp />);
    expect(screen.queryByTestId('relic-details')).toBeNull();
    expect(fit.container.querySelector('.rtile-effects')).not.toHaveClass('fade');
    fit.unmount();
    (globalThis as { __fits?: boolean }).__fits = false;
    const over = render(<RelicTile item={noObtain()} testId="tile" clamp />);
    expect(screen.getByTestId('relic-details')).toBeInTheDocument();
    expect(over.container.querySelector('.rtile-effects')).toHaveClass('fade');
  });
  const long = () => relicData.items.find((i) => i.lines.length >= 3 && !i.sortieOnly)!;
  beforeEach(() => { (globalThis as { __fits?: boolean }).__fits = false; });
  it('opens over the card, closes on the button, Escape and a click outside; the grid item class never changes', async () => {
    const user = userEvent.setup();
    render(<div><RelicTile item={long()} testId="tile" clamp /><button type="button" data-testid="outside">outside</button></div>);
    const tile = screen.getByTestId('tile');
    const base = () => tile.className.replace(/\s+/g, ' ').replace(' rtile-open', '').trim();
    const before = base();
    expect(tile).toHaveClass('rtile', 'rtile-show');
    expect(screen.queryByTestId('relic-overlay')).toBeNull();
    const details = within(tile).getByTestId('relic-details');
    expect(details).toHaveTextContent('Details');
    await user.click(details);
    expect(screen.getByTestId('relic-overlay')).toHaveClass('rtile-card', 'rtile-overlay');
    expect(tile).toHaveClass('rtile-open');
    expect(base()).toBe(before); // the grid item keeps its fixed-height class
    expect(screen.getByTestId('relic-tile-effects-full')).not.toHaveClass('clipped');
    await user.click(details);
    expect(screen.queryByTestId('relic-overlay')).toBeNull();
    await user.click(details);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByTestId('relic-overlay')).toBeNull();
    expect(details).toHaveFocus();
    await user.click(details);
    fireEvent.mouseDown(screen.getByTestId('outside'));
    expect(screen.queryByTestId('relic-overlay')).toBeNull();
  });

  it('the overlay is a labelled dialog in a portal on document.body: takes focus, Escape closes it without reaching window, focus returns on outside click', async () => {
    const user = userEvent.setup();
    const seen: string[] = [];
    const onWin = (e: KeyboardEvent) => seen.push(e.key);
    window.addEventListener('keydown', onWin);
    render(<div><RelicTile item={long()} testId="tile" clamp /><button type="button" data-testid="outside">outside</button></div>);
    const tile = screen.getByTestId('tile');
    const details = within(tile).getByTestId('relic-details');
    await user.click(details);
    const dlg = screen.getByRole('dialog', { name: `${long().name} details` });
    expect(dlg.parentElement).toBe(document.body);
    expect(tile.contains(dlg)).toBe(false);
    expect(dlg.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(seen).not.toContain('Escape');
    expect(details).toHaveFocus();
    await user.click(details);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByTestId('outside'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(details).toHaveFocus();
    window.removeEventListener('keydown', onWin);
  });

  it('the card height is a fixed CSS size per surface and the overlay is absolute above the neighbours', () => {
    const css = readFileSync('src/ui/styles/relicTile.css', 'utf8');
    expect(css).toMatch(/\.rtile \{[^}]*height: var\(--rtile-h\)/);
    expect(css).toMatch(/\.rtile\.rtile-portal \{[^}]*position: fixed[^}]*z-index: 1000/);
    expect(css).toMatch(/\.rtile-card\.rtile-overlay \{[^}]*height: auto/);
  });

  it('the Relics page cards all share the fixed class; Details is on the cards whose text is long', () => {
    localStorage.clear();
    render(<RelicsPage />);
    const cards = screen.getAllByTestId(/^relic-eq_/);
    expect(cards.length).toBeGreaterThan(5);
    for (const c of cards) expect(c).toHaveClass('rtile', 'rtile-show');
    expect(screen.getAllByTestId('relic-details').length).toBeGreaterThan(0);
  });
});

describe('Suggested relics: one BiS per slot, never on a fallback (2026-12-12)', () => {
  beforeAll(async () => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    await useApp.getState().init(new MemoryStorageAdapter());
  });
  beforeEach(() => localStorage.clear());

  it('every slot with a regular top pick has exactly one BiS (title Top pick for this slot); a fallback pick has none', () => {
    const gd = useApp.getState().gd;
    let slotsWithPick = 0;
    for (const c of gd.characters.slice(0, 40)) {
      const { unmount } = render(<SuggestedRelicsPanel characterId={c.id} />);
      for (const slot of ['weapon', 'armor', 'accessory']) {
        const el = screen.queryByTestId(`advisor-slot-${slot}`);
        if (!el) continue;
        const pick = within(el).queryByTestId(`advisor-pick-${slot}`);
        if (!pick) {
          expect(el.querySelectorAll('.badge.bis')).toHaveLength(0);
          continue;
        }
        if (within(pick).queryByTestId('fallback-chip')) {
          expect(el.querySelectorAll('.badge.bis')).toHaveLength(0);
        } else {
          slotsWithPick++;
          expect(el.querySelectorAll('.badge.bis')).toHaveLength(1);
          expect(within(pick).getByTestId(`advisor-fit-${slot}`)).toHaveTextContent('Top pick');
          expect(within(pick).getByTestId(`advisor-fit-${slot}`)).toHaveAttribute('title', 'Top pick for this slot');
        }
      }
      unmount();
    }
    expect(slotsWithPick).toBeGreaterThan(10);
  });

  it('the pick popover header also shows BiS', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="renoa" />);
    await user.click(screen.getByTestId('advisor-pick-open-weapon'));
    expect(within(screen.getByTestId('relic-pop')).getByTitle('Top pick for this slot')).toHaveTextContent('Top pick');
  });

  it('the BiS badge has a gold style that follows the theme tokens', () => {
    const css = readFileSync('src/ui/styles/relicTile.css', 'utf8');
    expect(css).toMatch(/\.badge\.bis \{[^}]*--legendary/);
  });
});

describe('Characters List view layout (2026-12-12)', () => {
  it('the list column stretches to the showcase height and scrolls inside', () => {
    const css = readFileSync('src/ui/styles/phase1.css', 'utf8');
    expect(css).toMatch(/\.char-list-view\.clv-stretch \{[^}]*align-items: stretch/);
    expect(css).toMatch(/\.clv-stretch > \.char-list-col \{[^}]*contain: size/);
    expect(css).toMatch(/\.clv-stretch \.char-list \{[^}]*overflow-y: auto/);
  });
});

describe('encounter labels and the story source come from the data (2026-12-12)', () => {
  it('NORMAL and unknown types read "Encounters", VIDEO reads Fusion Mode, story routes add none, the raw tag never shows', async () => {
    const { encounterWords, isStoryRelic } = await import('@/domain/relics/relics');
    expect(encounterWords(['NORMAL'])).toEqual(['Encounters']);
    // Changed round 3b: a VIDEO route adds the "Fusion Mode" chip (was: no label).
    expect(encounterWords(['NORMAL', 'GOD', 'VIDEO'])).toEqual(['Encounters', 'Fusion Mode']);
    expect(encounterWords(['GOD'])).toEqual(['Encounters']);
    expect(encounterWords(['VIDEO'])).toEqual(['Fusion Mode']);
    expect(encounterWords(['STORY'])).toEqual([]);
    const key = relicData.items.find((i) => i.id === 'eq_event_1055_01')!;
    expect(key.source).toBe('story');
    expect(isStoryRelic(key)).toBe(true);
  });
});
