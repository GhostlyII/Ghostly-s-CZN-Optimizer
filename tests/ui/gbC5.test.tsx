// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { showcaseCharacterLine, showcasePartnerLine } from '@/ui/showcase';

const gd = bundledGameData();
const inputs: { showEgo?: boolean }[] = [];
vi.mock('@/ui/showcase', async (orig) => {
  const real = await orig<typeof import('@/ui/showcase')>();
  return { ...real, renderShowcase: vi.fn(async (input: { showEgo?: boolean }) => (inputs.push(input), 'data:x')) };
});

describe('GB-C5 showcase "Show Ego (copies)" lines', () => {
  it('character line keeps or drops the E# part without stray separators', () => {
    expect(showcaseCharacterLine(60, 2, true, 'Fire', 'Striker')).toBe('Lv 60 · Ego 2 · Fire Striker');
    expect(showcaseCharacterLine(60, 2, false, 'Fire', 'Striker')).toBe('Lv 60 · Fire Striker');
    expect(showcaseCharacterLine(null, undefined, true, 'Fire', 'Striker')).toBe('Ego 0 · Fire Striker');
    expect(showcaseCharacterLine(null, undefined, false, 'Fire', 'Striker')).toBe('Fire Striker');
  });
  it('partner line keeps or drops the E# part', () => {
    expect(showcasePartnerLine(50, 2, 3, true)).toBe('Lv 50 · Promotion 2 · Ego 3');
    expect(showcasePartnerLine(50, 2, 3, false)).toBe('Lv 50 · Promotion 2');
  });
});

describe('GB-C5 showcase dialog checkbox', () => {
  beforeEach(() => {
    inputs.length = 0;
    try { localStorage.removeItem('czno.showcase.showEgo'); } catch { /* */ }
    act(() => useApp.setState({ gd, account: emptyAccount() }));
  });
  afterEach(cleanup);
  it('exists, is on by default, and toggling changes the render input and is remembered', async () => {
    const { ShowcaseDialog } = await import('@/ui/components/ShowcaseDialog');
    render(<ShowcaseDialog characterId="beryl" onClose={() => {}} />);
    const box = screen.getByTestId('showcase-show-ego') as HTMLInputElement;
    expect(screen.getByText('Show Ego (copies)')).toBeTruthy();
    expect(box.checked).toBe(true);
    await waitFor(() => expect(inputs.at(-1)?.showEgo).toBe(true));
    fireEvent.click(box);
    expect(box.checked).toBe(false);
    await waitFor(() => expect(inputs.at(-1)?.showEgo).toBe(false));
    expect(localStorage.getItem('czno.showcase.showEgo')).toBe('0');
  });
});
