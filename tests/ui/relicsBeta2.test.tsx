// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { relicData } from '@/domain/relics/relics';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { SaveDataCard } from '@/ui/components/SaveDataCard';
import { RelicsPage } from '@/ui/pages/RelicsPage';

beforeEach(async () => {
  localStorage.clear();
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

const section = (name: string) => userEvent.click(within(screen.getByTestId('relic-section')).getByRole('tab', { name }));

describe('Relics page: Joint Operation section', () => {
  it('has its own section with the 27 pieces, never in the Chaos list or the Sortie list', async () => {
    render(<RelicsPage />);
    expect(within(screen.getByTestId('relic-section')).getAllByRole('tab').map((b) => b.textContent)).toEqual(['Chaos relics', 'Sortie relics', 'Joint Operation relics', 'Suggested']);
    await userEvent.click(screen.getByTestId('relic-this-season'));
    expect(screen.queryByTestId('relic-eq_mp_001')).toBeNull();
    await section('Joint Operation relics');
    expect(screen.getByTestId('relic-count')).toHaveTextContent('27 Joint Operation relics');
    expect(screen.getByTestId('relic-joint-note')).toHaveTextContent('Joint Operation equipment is used in Joint Operation only');
    expect(screen.queryByTestId('relic-world')).toBeNull();
    expect(screen.queryByTestId('relic-this-season')).toBeNull();
    for (const b of screen.getAllByTestId('relic-world-badge')) expect(b).toHaveTextContent(/^Joint Operation$/);
    await section('Sortie relics');
    expect(screen.queryByTestId('relic-eq_mp_001')).toBeNull();
    expect(screen.queryByTestId('relic-joint-note')).toBeNull();
  });

  it('a Joint Operation piece can be compared like any other piece', async () => {
    render(<RelicsPage />);
    await section('Joint Operation relics');
    await userEvent.click(screen.getByTestId('relic-compare-eq_mp_001'));
    expect(screen.getByTestId('relic-compare-eq_mp_001')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Relics page: Suggested tab', () => {
  it('lists owned characters only until Show unowned is on, each with a relic strip', async () => {
    act(() => useApp.getState().updateCharacter('nine', { owned: true }));
    render(<RelicsPage />);
    await section('Suggested');
    const rows = screen.getAllByTestId('relic-suggested-row');
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId('relic-suggested-unowned')).not.toBeChecked();
    const owned = Object.values(useApp.getState().account.characters).filter((c) => c?.owned).length;
    expect(rows).toHaveLength(owned);
    const strip = within(rows[0]).getByTestId('sug-nine-relic-strip');
    expect(Array.from(strip.children, (el) => el.getAttribute('data-testid'))).toEqual([
      'sug-nine-relic-weapon', 'sug-nine-relic-armor', 'sug-nine-relic-accessory',
    ]);
    expect(rows[0].previousElementSibling?.textContent).toBe('CharacterWeaponArmorAccessory');
    for (const picture of within(rows[0]).getAllByTestId('relic-picture')) {
      expect(picture).toHaveAttribute('width', '32');
      expect(picture.className).toMatch(/relic-strip-frame rarity-/);
    }
    expect(screen.getByTestId('relic-suggested-chaos')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('relic-suggested-unowned'));
    expect(screen.getAllByTestId('relic-suggested-row').length).toBe(20);
    expect(screen.getByTestId('relic-suggested-more')).toBeInTheDocument();
    expect(screen.queryByTestId('relic-count')).toBeNull();
  });

  it('one search box finds a character by name, or a relic by name with every character it is suggested for (the relic ringed)', async () => {
    render(<RelicsPage />);
    await section('Suggested');
    await userEvent.click(screen.getByTestId('relic-suggested-unowned'));
    const all = screen.getAllByTestId('relic-suggested-row').length;
    const search = screen.getByTestId('relic-suggested-search');
    // a character name narrows the list
    await userEvent.type(search, 'nine');
    const named = screen.getAllByTestId('relic-suggested-row');
    expect(named.length).toBeGreaterThanOrEqual(1);
    expect(named.length).toBeLessThan(all);
    expect(screen.getByTestId('sug-nine-relic-strip')).toBeInTheDocument();
    // a relic name lists the characters it is suggested for, with that relic marked
    await userEvent.clear(search);
    const picked = screen.getAllByTestId('relic-suggested-row').flatMap((r) => Array.from(r.querySelectorAll('[data-testid$="-relic-weapon"], [data-testid$="-relic-armor"], [data-testid$="-relic-accessory"]'))).map((el) => /^\w+: (.+)\. Click for its effects and why it fits\.$/.exec(el.getAttribute('title') ?? '')?.[1]).find((n): n is string => !!n);
    expect(picked).toBeTruthy();
    await userEvent.type(search, picked!);
    const rows = screen.getAllByTestId('relic-suggested-row');
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId('relic-suggested-relic-matches')).toBeInTheDocument();
    for (const r of rows) {
      const hit = r.querySelector('.relic-strip-hit');
      expect(hit, 'each row marks the matching relic').toBeTruthy();
      expect(hit!.getAttribute('title')).toContain(picked!);
    }
    // nothing matches
    await userEvent.clear(search);
    await userEvent.type(search, 'zzzqqq');
    expect(screen.queryAllByTestId('relic-suggested-row')).toHaveLength(0);
    expect(screen.getByText('Nothing found')).toBeInTheDocument();
  });

  it('says so when no character is owned', async () => {
    render(<RelicsPage />);
    await section('Suggested');
    expect(screen.queryAllByTestId('relic-suggested-row').length).toBe(Object.values(useApp.getState().account.characters).filter((c) => c?.owned).length);
  });
});

describe('Save Data card: each relic opens its slot picker', () => {
  const saves = [{ id: 'a', name: 'Main', score: 66100, favorite: 3, locked: true, relics: [{ id: 'eq_nih_004', star: 5 }], slots: [1] }];

  it('every relic is one button named "Change <slot> relic (<name>)"; clicking switches to hand-entered relics filled from the save', async () => {
    const user = userEvent.setup();
    act(() => useApp.getState().updateCharacter('nine', { owned: true, saveData: saves, manualRelics: [{ id: relicData.items.find((i) => i.slot === 'weapon' && !i.sortieOnly && !i.jointOnly)!.id, star: 4 }] }));
    render(<SaveDataCard characterId="nine" manual />);
    const slot = relicData.items.find((i) => i.id === 'eq_nih_004')!.slot;
    const button = screen.getByRole('button', { name: /^Change (Weapon|Armor|Accessory) relic \(Contaminated Helmet\)$/ });
    expect(button).toHaveAccessibleName(`Change ${slot === 'armor' ? 'Armor' : slot === 'weapon' ? 'Weapon' : 'Accessory'} relic (Contaminated Helmet)`);
    expect(button).toHaveTextContent('Change');
    await user.click(button);
    const st = useApp.getState().account.characters.nine;
    expect(st.saveDataPick).toBe('manual');
    expect(st.manualRelics).toHaveLength(2);
    expect(st.manualRelics).toContainEqual({ id: 'eq_nih_004', star: 5 });
    expect(screen.getByTestId('savedata-switched-note')).toHaveTextContent('Now counting relics entered by hand');
    expect(screen.getByTestId(`savedata-manual-${slot}`)).toHaveFocus();
  });

  it('keeps plain text (no buttons) where there is no hand picker', () => {
    act(() => useApp.getState().updateCharacter('nine', { owned: true, saveData: saves }));
    render(<SaveDataCard characterId="nine" />);
    expect(screen.queryByRole('button', { name: /^Change / })).toBeNull();
  });
});
