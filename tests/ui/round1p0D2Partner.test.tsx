// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { partnerPopoverPlacement, PartnerPassive } from '@/ui/components/CharacterListExtras';

const gd = bundledGameData();

describe('partnerPopoverPlacement', () => {
  it('stays at 0 with room, shifts left near the right edge, clamps to the left edge', () => {
    expect(partnerPopoverPlacement(0, 1600, 100, 300).left).toBe(0);
    expect(partnerPopoverPlacement(0, 1600, 1400, 300)).toEqual({ left: 1600 - 8 - 300 - 1400, maxWidth: 420 });
    expect(partnerPopoverPlacement(0, 300, 200, 400)).toEqual({ left: -192, maxWidth: 284 });
  });
});

describe('PartnerPassive right edge (#451)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  // The List sits in the scrolling main area: `main` = { left, clientWidth } (clientWidth leaves out the area's own scrollbar).
  async function openAt(wrapLeft: number, panelWidth: number, main = { left: 0, clientWidth: 1000 }) {
    const { account: previous } = useApp.getState();
    const def = gd.partners[0];
    act(() => {
      useApp.setState({ account: emptyAccount() });
      const id = useApp.getState().addPartner(def.id);
      useApp.getState().updateCharacter('adelheid', { partnerInstanceId: id });
    });
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return this.id === 'main' ? main.clientWidth : 1000;
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const isPanel = this.classList.contains('list-partner-popover');
      const left = isPanel ? wrapLeft : this.classList.contains('list-partner-passive') ? wrapLeft : this.id === 'main' ? main.left : 0;
      const width = isPanel ? panelWidth : 80;
      return { left, right: left + width, top: 0, bottom: 20, width, height: 20, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    render(
      <div className="main" id="main">
        <PartnerPassive characterId="adelheid" />
      </div>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Partner passive' }));
    const region = screen.getByRole('region', { name: 'Partner passive' });
    return { region, restore: () => act(() => useApp.setState({ account: previous })) };
  }
  it('shifts left so the right edge stays inside when there is little room', async () => {
    const { region, restore } = await openAt(900, 300);
    const left = parseFloat(region.style.left);
    expect(left).toBeLessThan(0);
    expect(900 + left + 300).toBeLessThanOrEqual(1000 - 8);
    restore();
  });
  it('uses the main area (sidebar offset and its scrollbar), not the window', async () => {
    // Sidebar 200 px, main area 200..1182 with an 18 px scrollbar: the usable right edge is 200 + 964 = 1164.
    const { region, restore } = await openAt(1000, 300, { left: 200, clientWidth: 964 });
    const left = parseFloat(region.style.left);
    expect(1000 + left + 300).toBeLessThanOrEqual(1164 - 8);
    expect(1000 + left + 300).toBeGreaterThan(1164 - 8 - 1);
    restore();
  });
  it('does not push the pop-up left of the main area when the button is near the sidebar', async () => {
    const { region, restore } = await openAt(210, 300, { left: 200, clientWidth: 250 });
    const left = parseFloat(region.style.left);
    expect(210 + left).toBeGreaterThanOrEqual(200 + 8);
    expect(parseFloat(region.style.maxWidth)).toBe(250 - 16);
    restore();
  });
  it('stays left-aligned at 0 with room on the right', async () => {
    const { region, restore } = await openAt(100, 300);
    expect(parseFloat(region.style.left)).toBe(0);
    restore();
  });
});
