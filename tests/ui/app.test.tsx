// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/ui/App';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { useScan } from '@/state/scan';
import { useEquipScan } from '@/state/equipScan';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { accountBuildRanks, accountStatModels } from '@/domain/calc/accountRanks';
import { potentialAcross, potentialScorer } from '@/domain/calc/potential';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { SLOT_IDS } from '@/domain/types';
import { defaultFraming } from '@/ui/showcase';
import { pickSearch, searchOptionValues, searchValue } from '../helpers/searchSelect';

import { fmtGradePct } from '@/ui/format';
const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  // jsdom lacks these browser APIs used by layout code.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
});

beforeEach(() => {
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'dashboard', characterId: null, toasts: [], confirmReq: null }, true);
  useResults.setState({ byCharacter: {}, team: null });
});
afterEach(() => { cleanup(); localStorage.removeItem('czno.charactersView'); });

async function renderApp(adapter = new MemoryStorageAdapter()) {
  // Pre-initialise with an in-memory store; the App only initialises a store that is still loading.
  await useApp.getState().init(adapter);
  const utils = render(<App />);
  await screen.findByTestId('page-dashboard');
  return { ...utils, adapter };
}

describe('application UI', () => {
  it('Escape on Customize leaves Quick search and the portrait menu open', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('dash-customize-toggle'));
    const reset = screen.getByTestId('dash-layout-reset');
    // The portrait context menu is delegated to data-char-id elements throughout the app.
    reset.setAttribute('data-char-id', 'olga');
    fireEvent.contextMenu(reset);
    expect(screen.getByTestId('char-menu')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const palette = screen.getByRole('dialog', { name: 'Command palette' });
    reset.focus();
    fireEvent.keyDown(reset, { key: 'Escape' });
    expect(screen.queryByTestId('dash-customize')).toBeNull();
    expect(palette).toBeInTheDocument();
    expect(screen.getByTestId('char-menu')).toBeInTheDocument();
  });

  it('Escape from Quick search still closes Quick search while Customize stays open', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('dash-customize-toggle'));
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const palette = screen.getByRole('dialog', { name: 'Command palette' });
    fireEvent.keyDown(within(palette).getByRole('textbox'), { key: 'Escape' });
    expect(palette).not.toBeInTheDocument();
    expect(screen.getByTestId('dash-customize')).toBeInTheDocument();
  });

  it('shows recoverable startup failures without offering to erase data, and retries the same storage', async () => {
    const saved = JSON.stringify({ ...emptyAccount(), inventory: generateFragments(gd, { count: 6, seed: 5, levels: 'max' }) });
    const adapter = new MemoryStorageAdapter(saved);
    const load = adapter.load.bind(adapter);
    adapter.load = async () => { throw new Error('Startup handoff failed'); };
    await useApp.getState().init(adapter);
    render(<App />);
    expect(await screen.findByTestId('startup-error')).toHaveTextContent('Startup handoff failed');
    expect(screen.queryByRole('button', { name: /Start with empty data|Erase all data|Restore/ })).toBeNull();
    expect(adapter.current).toBe(saved);
    adapter.load = load;
    await userEvent.click(screen.getByRole('button', { name: 'Retry loading' }));
    await screen.findByTestId('page-dashboard');
    expect(useApp.getState().account.inventory).toHaveLength(6);
    expect(useApp.getState().persistenceBlocked).toBe(false);
  });

  it.each(['characters', 'optimizer'])('allows clearing saved-only builds from %s without worn pieces', async (page) => {
    await renderApp();
    act(() => {
      useApp.getState().addFragments(generateFragments(gd, { count: 6, seed: 5, levels: 'max' }));
      useApp.getState().saveLoadout('olga', 'Saved only', {}, 'manual');
    });
    expect(useApp.getState().account.inventory.some(f => f.equippedBy)).toBe(false);
    await userEvent.click(screen.getByTestId(`nav-${page}`));
    // 5.0.135: on the Optimizer, Reset all builds sits in the folded Search section of a character's settings.
    if (page === 'optimizer') {
      act(() => useUi.getState().go('optimizer', { characterId: 'olga' }));
      await userEvent.click(await screen.findByText('Search', { selector: 'b' }));
    }
    const reset = await screen.findByTestId(page === 'characters' ? 'clear-all-builds' : 'opt-reset-all-builds');
    expect(reset).toBeEnabled();
    expect(reset).toHaveAttribute('title', expect.stringContaining('delete saved builds'));
    await userEvent.click(reset);
    expect(await screen.findByTestId('confirm-ok')).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: /^Cancel$/ }));
    expect(useApp.getState().account.loadouts).toHaveLength(1);
  });

  it('stops Erase all data when the required backup fails', async () => {
    const adapter = new MemoryStorageAdapter();
    await renderApp(adapter);
    act(() => useApp.getState().addFragments(generateFragments(gd, { count: 6, seed: 5, levels: 'max' })));
    await useApp.getState().flush();
    const before = structuredClone(useApp.getState().account);
    adapter.createBackup = async () => ({ ok: false as const, error: 'Disk full' });
    await userEvent.click(screen.getByTestId('nav-settings'));
    await userEvent.click(await screen.findByTestId('settings-tab-about')); // Phase 4: Reset lives in the Danger zone on the Data & about tab
    await userEvent.click(await screen.findByRole('button', { name: /^Erase all data$/ }));
    await userEvent.type(await screen.findByTestId('confirm-type'), 'ERASE'); // stronger confirmation (ST10)
    await userEvent.click(await screen.findByTestId('confirm-ok'));
    await screen.findByText('Reset stopped: Disk full');
    expect(useApp.getState().account).toEqual(before);
  });

  it('previews recommendation grades without changing the account, then applies matching scoring defaults on confirmation', async () => {
    await renderApp();
    const cid = 'adelheid';
    // The game build (a support) and a damage build of her own (the guides' Sproot / Offensive builds are gone, game round 2026-12-05).
    const source = gd.profilesByCharacter[cid].find(p => p.id === 'adelheid--game')!;
    const target = { ...source, id: 'custom-adelheid-offensive', name: 'Offensive', role: 'dps-def' as const, defaultObjective: 'damage' as const, custom: true, source: 'custom' };
    const list = generateFragments(gd, { count: 60, seed: 19, levels: 'max' });
    act(() => {
      useApp.getState().addFragments(list);
      useApp.getState().saveCustomProfile(target);
      for (const slot of SLOT_IDS) useApp.getState().equip(cid, list.find(f => f.slot === slot)!.id);
      useApp.getState().updateCharacter(cid, { owned: true, activeProfileId: source.id });
      useApp.getState().setOptimizerConfig(cid, { ...defaultOptimizerConfig(gd, cid, source, useApp.getState().account.settings), topN: 23, timeLimitSec: 45 });
      useUi.getState().go('character', { characterId: cid });
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Recommendations' }));
    const before = structuredClone(useApp.getState().account);
    const currentTitle = within(screen.getByTestId('recommendation-current-rank')).getByTestId('build-rank').title;
    const targetButton = screen.getAllByTestId('profile-item').find(b => b.getAttribute('data-profile-id') === target.id)!;
    await userEvent.click(targetButton);
    expect(useApp.getState().account).toEqual(before);
    expect(within(screen.getByTestId('recommendation-current-rank')).getByTestId('build-rank').title).toBe(currentTitle);
    const previewTitle = within(screen.getByTestId('recommendation-preview-rank')).getByTestId('build-rank').title;
    expect(previewTitle).not.toBe(currentTitle);
    await userEvent.click(screen.getByTestId('set-active-profile'));
    expect(useApp.getState().account.characters[cid].activeProfileId).toBe(target.id);
    expect(useApp.getState().account.optimizerConfigs[cid]).toEqual({ ...defaultOptimizerConfig(gd, cid, target, before.settings), topN: 23, timeLimitSec: 45 });
    expect(useApp.getState().account.inventory).toEqual(before.inventory);
    expect(within(screen.getByTestId('recommendation-current-rank')).getByTestId('build-rank').title).toBe(previewTitle);
    const actual = accountBuildRanks(gd, useApp.getState().account).get(cid)!;
    expect(screen.getByTestId('recommendation-current-rank')).toHaveTextContent(fmtGradePct(actual.percent));
    await useApp.getState().flush();
    expect(screen.queryByTestId('set-active-profile')).toBeNull();
    act(() => useUi.getState().go('optimizer', { characterId: cid }));
    expect(searchValue(await screen.findByTestId('opt-profile'))).toBe(target.id);
  });

  it('can keep the current recommendation explicitly or allow roster selection again without changing equipment', async () => {
    await renderApp();
    const cid = 'adelheid';
    const profile = gd.profilesByCharacter[cid][0];
    const config = defaultOptimizerConfig(gd, cid, profile, useApp.getState().account.settings);
    act(() => {
      useApp.getState().updateCharacter(cid, { owned: true, automaticProfileId: profile.id, activeProfileId: null });
      useApp.getState().setOptimizerConfig(cid, config);
      useUi.getState().go('character', { characterId: cid });
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Recommendations' }));
    const inventory = structuredClone(useApp.getState().account.inventory);
    expect(screen.getByTestId('recommendation-selection-mode')).toHaveTextContent('uses the recommended preset');
    await userEvent.click(screen.getByTestId('set-active-profile'));
    expect(useApp.getState().account.characters[cid].activeProfileId).toBe(profile.id);
    expect(screen.getByTestId('recommendation-selection-mode')).toHaveTextContent('keeps your selected recommendation');
    await userEvent.click(screen.getByTestId('recommendation-allow-auto'));
    expect(useApp.getState().account.characters[cid]).toMatchObject({ activeProfileId: null, automaticProfileId: null });
    expect(useApp.getState().account.optimizerConfigs[cid]).toEqual(config);
    expect(useApp.getState().account.inventory).toEqual(inventory);
  });

  it('shows a persistent Administrator badge only when the app runs as administrator', async () => {
    await renderApp();
    expect(screen.queryByTestId('admin-badge')).toBeNull();
    const info = { version: 'test', dataDir: '', backupDir: '', isPackaged: true, portable: true, electron: '', platform: 'win32 x64' };
    act(() => useApp.setState({ appInfo: { ...info, elevated: true } }));
    expect(screen.getByTestId('admin-badge')).toHaveTextContent('Administrator');
    act(() => useApp.setState({ appInfo: { ...info, elevated: false } }));
    expect(screen.queryByTestId('admin-badge')).toBeNull();
  });

  it('shows the empty-state guidance and loads sample data on request', async () => {
    await renderApp();
    expect(screen.getByText('Get started')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('load-sample'));
    expect(useApp.getState().account.inventory.length).toBeGreaterThan(100);
    expect(screen.getByTestId('statusbar')).toHaveTextContent('fragments');
  });

  it('lists the roster, filters it and opens a character', async () => {
    localStorage.setItem('czno.charactersView', 'grid'); // the Characters page opens on List when nothing is saved (2026-12-04), so ask for Grid
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-characters'));
    await screen.findByTestId('page-characters');
    expect(screen.getAllByTestId(/^char-card-/)).toHaveLength(gd.characters.length);
    await userEvent.type(screen.getByTestId('char-search'), 'reno');
    expect(screen.getAllByTestId(/^char-card-/)).toHaveLength(1);
    await userEvent.click(screen.getByTestId('char-card-renoa'));
    await screen.findByTestId('page-character');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Renoa');
    expect(screen.getByTestId('stats-table')).toHaveTextContent('491');
    // Suggested relics show on Build & stats by default and say they are not part of the build (the owner, 2026-11-22)
    expect(screen.getByTestId('relic-advisor')).toHaveTextContent(/Suggested relics.*Renoa/);
    expect(screen.queryByTestId('relic-advisor-toggle')).toBeNull(); // no global fold any more (layout round 2026-12-03)
    expect(screen.getByTestId('relic-advisor')).toHaveTextContent(/Not part of your build/);
    expect(screen.queryByTestId('relic-advisor-why')).toBeNull();
    await userEvent.click(screen.getByTestId('relic-advisor-how'));
    expect(screen.getByTestId('relic-advisor-why')).toHaveTextContent(/Only chosen relics can affect the combat score/);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByTestId('tab-recs'));
    expect(screen.queryByTestId('relic-advisor')).toBeNull();
    expect(screen.getByTestId('game-guide')).toBeInTheDocument();
    expect(await screen.findByTestId('profile-view')).toHaveTextContent('Conqueror');
  });

  it('adds a fragment through the manual entry form with validation', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-inventory'));
    await userEvent.click(await screen.findByTestId('inv-add'));
    const editor = await screen.findByTestId('fragment-editor');
    // Slot IV (Ideal), Crit Rate main stat at +5 legendary
    await userEvent.click(within(editor).getByRole('button', { name: 'IV' }));
    await pickSearch(within(editor).getByTestId('main-stat-select'), 'critRate');
    expect(within(editor).getByTestId('save-fragment')).toBeDisabled();
    await userEvent.type(within(editor).getByTestId('main-value'), '27');
    const subs: [string, string][] = [
      ['critDmg', '6.4'],
      ['atkFlat', '13'],
      ['atkPct', '3'],
      ['extraDmg', '3.1'],
    ];
    for (let i = 0; i < subs.length; i++) {
      await pickSearch(within(editor).getByTestId(`sub-stat-${i}`), subs[i][0]);
      await userEvent.type(within(editor).getByTestId(`sub-value-${i}`), subs[i][1]);
    }
    // A main stat that slot cannot roll is not even offered
    expect(await searchOptionValues(within(editor).getByTestId('main-stat-select'))).not.toContain('defFlat');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(editor).getByTestId('save-fragment'));
    await waitFor(() => expect(useApp.getState().account.inventory).toHaveLength(1));
    const f = useApp.getState().account.inventory[0];
    expect(f.slot).toBe('ideal');
    expect(f.mainStat).toEqual({ stat: 'critRate', value: 27 });
    expect(f.substats).toHaveLength(4);
  });

  it('links sub-stat rolls and value, and blocks impossible values', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-inventory'));
    await userEvent.click(await screen.findByTestId('inv-add'));
    const editor = await screen.findByTestId('fragment-editor');
    await userEvent.click(within(editor).getByRole('button', { name: 'IV' }));
    await pickSearch(within(editor).getByTestId('main-stat-select'), 'critRate');
    await userEvent.type(within(editor).getByTestId('main-value'), '27');
    await pickSearch(within(editor).getByTestId('sub-stat-0'), 'atkPct');
    // picking 3 rolls fills the usual value (3 x 1.05 = 3.15, shown on the 0.1 grid)
    await userEvent.selectOptions(within(editor).getByTestId('sub-rolls-0'), '3');
    expect((within(editor).getByTestId('sub-value-0') as HTMLInputElement).value).toBe('3.2');
    // typing a value picks the smallest roll count that can make it
    const value = within(editor).getByTestId('sub-value-0');
    await userEvent.clear(value);
    await userEvent.type(value, '2');
    expect((within(editor).getByTestId('sub-rolls-0') as HTMLSelectElement).value).toBe('2');
    // an impossible value shows a plain reason and disables Save
    await userEvent.clear(value);
    await userEvent.type(value, '99');
    expect(within(editor).getByTestId('sub-problem-0')).toHaveTextContent('Max for 2 rolls is 2.6%.');
    expect(within(editor).getByTestId('save-fragment')).toBeDisabled();
  });

  it('saves a build and re-equips it from the character page', async () => {
    await renderApp();
    const list = generateFragments(gd, { count: 40, seed: 8, levels: 'max' });
    act(() => useApp.getState().addFragments(list));
    const shock = list.find((f) => f.slot === 'shock')!;
    const ideal = list.find((f) => f.slot === 'ideal')!;
    act(() => {
      useApp.getState().equip('renoa', shock.id);
      useApp.getState().equip('renoa', ideal.id);
      useUi.getState().go('character', { characterId: 'renoa' });
    });
    await screen.findByTestId('page-character');
    await userEvent.click(screen.getByRole('button', { name: /Save build/ }));
    expect(useApp.getState().account.loadouts).toHaveLength(1);
    act(() => useApp.getState().unequipAll('renoa'));
    expect(useApp.getState().account.inventory.some((f) => f.equippedBy === 'renoa')).toBe(false);
    await userEvent.click(screen.getByTestId('tab-loadouts'));
    await userEvent.click(await screen.findByTestId('loadout-equip'));
    await userEvent.click(await screen.findByTestId('confirm-equip'));
    await waitFor(() => expect(useApp.getState().account.inventory.filter((f) => f.equippedBy === 'renoa').map((f) => f.id).sort()).toEqual([shock.id, ideal.id].sort()));
  });

  it('rates pieces by potential in the inventory and on the character page', async () => {
    await renderApp();
    const list = generateFragments(gd, { count: 150, seed: 31 });
    act(() => {
      useApp.getState().addFragments(list);
      useApp.getState().updateCharacter('renoa', { owned: true });
    });
    await userEvent.click(screen.getByTestId('nav-inventory'));
    await screen.findByTestId('page-inventory');
    // 5.0.135: a new profile has Show advanced details off, so "Fragment Potential for" sits in the View menu.
    await userEvent.click(screen.getByTestId('inv-view'));
    expect(screen.getByTestId('inv-potential-for')).toHaveValue('Owned characters (1)');
    await userEvent.keyboard('{Escape}');

    const account = useApp.getState().account;
    const scorers = new Map([...accountStatModels(gd, account)].map(([cid, m]) => [cid, potentialScorer(gd, m)] as const));
    expect([...scorers.keys()]).toEqual(['renoa']);
    const dismantle = account.inventory.filter((f) => !f.equippedBy && !f.locked && potentialAcross(scorers, f).best <= 30).length;
    const upgrade = account.inventory.filter((f) => f.rarity === 'legendary' && f.level < 5 && potentialAcross(scorers, f).average >= 55).length;
    expect(dismantle).toBeGreaterThan(0);
    expect(dismantle).toBeLessThan(list.length);

    await userEvent.click(screen.getByTestId('inv-presets'));
    await userEvent.click(await screen.findByTestId('preset-dismantle'));
    expect(screen.getByTestId('inv-shown')).toHaveTextContent(`${dismantle} shown`);
    await userEvent.click(screen.getByTestId('preset-upgrade'));
    expect(screen.getByTestId('inv-shown')).toHaveTextContent(`${upgrade} shown`);
    // Nothing was deleted or changed by either preset.
    expect(useApp.getState().account.inventory).toHaveLength(list.length);

    const shock = list.find((f) => f.slot === 'shock')!;
    act(() => {
      useApp.getState().equip('renoa', shock.id);
      useUi.getState().go('character', { characterId: 'renoa' });
    });
    await screen.findByTestId('page-character');
    // Equipped pieces show their rank and roll quality, not a potential (owner's review, 2026-10-16).
    expect(screen.queryByTestId('slot-potential-shock')).toBeNull();
  });

  it('runs the optimizer and equips a result', async () => {
    await renderApp();
    const list = generateFragments(gd, { count: 60, seed: 21, levels: 'max' });
    act(() => {
      useApp.getState().addFragments(list);
      // Haru has no default stat target (Renoa's Crit Rate 60 goal, added 2026-10-22, is out of reach for sample pieces).
      useUi.getState().go('optimizer', { characterId: 'haru' });
    });
    // Random sample pieces rarely complete the recommended sets, so allow any sets here.
    await userEvent.click(within(await screen.findByTestId('opt-set-mode')).getByRole('button', { name: 'Any sets' }));
    await userEvent.click(await screen.findByTestId('opt-run'));
    const cards = await screen.findAllByTestId('result-card', {}, { timeout: 20000 });
    expect(cards.length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('opt-results')).getAllByTestId('result-card').length).toBeGreaterThan(0);
    // Suggested relics sit in the Relics & team row (layout round)
    expect(within(screen.getByTestId('opt-results')).queryByTestId('relic-advisor')).toBeNull();
    expect(within(screen.getByTestId('fold-opt.relics')).getByTestId('opt-suggested-relics')).toBeInTheDocument();
    await userEvent.click(within(cards[0]).getByTestId('result-equip'));
    await userEvent.click(await screen.findByTestId('confirm-equip'));
    await waitFor(() => expect(useApp.getState().account.inventory.some((f) => f.equippedBy === 'haru')).toBe(true));
  });

  it('shows the Save Data note for a deck-dependent set and a card bonus, and none for others (2026-11-20)', async () => {
    await renderApp();
    // Haru: her Potential 7 boosts Anchor Shot (a card bonus note); her set is not one of the deck-dependent ones.
    act(() => {
      useApp.getState().updateCharacter('haru', { owned: true });
      useApp.getState().updateCharacter('rin', { owned: true });
      useUi.getState().go('optimizer', { characterId: 'haru' });
    });
    const note = await screen.findByTestId('opt-save-data');
    // 5.0.133 calmer look: the note sits in the closed "About this build type" toggle.
    expect(note.closest('details')).toHaveAttribute('data-testid', 'opt-about');
    expect(screen.getByTestId('opt-about')).not.toHaveAttribute('open');
    // Haru's Potential 7 goals: one short line each, the game text behind the info tip.
    expect(screen.getByTestId('goal-tag-atk')).toHaveTextContent(/^Required for A · Potential 7 threshold 600 \(A rank\)\./);
    expect(note).toHaveTextContent(/fragments are the baseline.*right Save Data/i);
    // Her default preset (the game's) is Line of Justice 4 + Executioner's Tool 2, so the Conqueror's Aspect set note does not show (game round, 2026-12-05).
    expect(note).not.toHaveTextContent(/Conqueror's Aspect 4pc counts only/);
    expect(note).toHaveTextContent(/Potential 7 on Anchor Shot.*up to \+9\.1%/);
    act(() => useUi.getState().go('optimizer', { characterId: 'rin' }));
    await waitFor(() => expect(screen.queryByTestId('opt-save-data')).toBeNull());
  });

  it('never relaxes required sets on its own, and refreshes results when settings change', async () => {
    await renderApp();
    // No Sanguine Thorn pieces at all, so "Sanguine Thorn 4pc" is impossible.
    const list = generateFragments(gd, { count: 60, seed: 21, levels: 'max', sets: ['black-wing', 'executioners-tool', 'cursed-corpse', 'conquerors-aspect'] });
    act(() => {
      useApp.getState().addFragments(list);
      useApp.getState().setOptimizerConfig('renoa', { ...defaultOptimizerConfig(gd, 'renoa', null), constraints: [], setRequirement: { mode: 'options', options: [{ label: 'x', sets: [{ setId: 'sanguine-thorn', pieces: 4 }] }] } });
      useUi.getState().go('optimizer', { characterId: 'renoa' });
    });
    await userEvent.click(await screen.findByTestId('opt-run'));
    expect(await screen.findByTestId('opt-infeasible', {}, { timeout: 20000 })).toHaveTextContent('Sanguine Thorn needs 4 different slots but you have eligible pieces in none');
    expect(screen.queryAllByTestId('result-card')).toHaveLength(0);

    // Only an explicit choice shows other sets; the quick search then runs again by itself.
    await userEvent.click(screen.getByTestId('opt-try-any-sets'));
    expect((await screen.findAllByTestId('result-card', {}, { timeout: 20000 })).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByTestId('opt-results-outdated')).toBeNull());

    // Back to the requirement: the Sanguine Thorn option returns and no build is shown again.
    await userEvent.click(within(screen.getByTestId('opt-set-mode')).getByRole('button', { name: 'Require set effects' }));
    await screen.findByTestId('opt-infeasible', {}, { timeout: 20000 });
    await waitFor(() => expect(screen.queryAllByTestId('result-card')).toHaveLength(0));

    // With automatic updates off, changed settings mark the results as out of date until you update.
    await userEvent.click(screen.getByTestId('opt-auto-update'));
    await userEvent.click(within(screen.getByTestId('opt-set-mode')).getByRole('button', { name: 'Any sets' }));
    expect(await screen.findByTestId('opt-results-outdated')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('opt-update'));
    expect((await screen.findAllByTestId('result-card', {}, { timeout: 20000 })).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('opt-results-outdated')).toBeNull();
  });

  it('guides equipping a saved build in game and checks it by reading the screen', async () => {
    await renderApp();
    const list = generateFragments(gd, { count: 40, seed: 8, levels: 'max' });
    act(() => useApp.getState().addFragments(list));
    const shock = list.find((f) => f.slot === 'shock')!;
    const ideal = list.find((f) => f.slot === 'ideal')!;
    act(() => {
      useApp.getState().saveLoadout('renoa', 'Boss', { shock: shock.id, ideal: ideal.id }, 'manual');
      useUi.getState().go('character', { characterId: 'renoa' });
    });
    await userEvent.click(await screen.findByTestId('tab-loadouts'));
    await userEvent.click(await screen.findByTestId('loadout-guided'));
    const dialog = await screen.findByTestId('guided-equip');
    expect(within(dialog).getByTestId('guided-shock')).toHaveTextContent('Change');
    expect(within(dialog).getByTestId('guided-shock')).toHaveTextContent('not checked');
    // The game (as read by the check) shows the shock piece but a different ideal piece.
    const asDraft = (f: typeof shock) => ({ slot: f.slot, setId: f.setId, rarity: f.rarity, level: f.level, mainStat: f.mainStat, substats: f.substats });
    act(() =>
      useEquipScan.setState({
        mode: 'check',
        status: 'finished',
        message: "Checked Renoa's 2 worn pieces.",
        checked: { characterId: 'renoa', name: 'Renoa', level: 60, filled: ['shock', 'ideal'], pieces: [{ slot: 'shock', draft: asDraft(shock), problems: [], corrections: [] }, { slot: 'ideal', draft: { ...asDraft(ideal), level: ideal.level - 1 }, problems: [], corrections: [] }], problems: [], at: 'x' },
      }),
    );
    expect(within(dialog).getByTestId('guided-shock')).toHaveTextContent('in place');
    expect(within(dialog).getByTestId('guided-ideal')).toHaveTextContent(/has .*\+/);
    expect(within(dialog).getByTestId('guided-apply')).toBeDisabled();
    // Once the game shows every piece, the build can be recorded in the app too (an explicit click).
    act(() => useEquipScan.setState((s) => ({ checked: { ...s.checked!, pieces: [s.checked!.pieces[0], { slot: 'ideal', draft: asDraft(ideal), problems: [], corrections: [] }] } })));
    expect(within(dialog).getByText('Everything is in place')).toBeInTheDocument();
    expect(useApp.getState().account.inventory.find((f) => f.id === shock.id)?.equippedBy).not.toBe('renoa');
    await userEvent.click(within(dialog).getByTestId('guided-apply'));
    expect(useApp.getState().account.inventory.filter((f) => f.equippedBy === 'renoa').map((f) => f.id).sort()).toEqual([shock.id, ideal.id].sort());
  });

  it('switches combat-only bonuses off and on in the Optimizer', async () => {
    await renderApp();
    // Round 1.0 C3: set effects are listed only when the pool has pieces for them, so give the pool pieces of every set.
    act(() => { useApp.getState().addFragments(generateFragments(gd, { count: 400, seed: 3, levels: 'max' })); useApp.getState().updateCharacter('olga', { owned: true }); useUi.getState().go('optimizer', { characterId: 'olga' }); });
    // 5.0.135: the section is folded by default (it opens by itself only when a set is not counted).
    await userEvent.click(await screen.findByText('Combat-only bonuses', { selector: 'b' }));
    const rows = await screen.findAllByTestId('combat-bonus');
    const thorn = rows.find((r) => r.textContent?.includes('Sanguine Thorn 4pc') && r.textContent.includes('Crit DMG') && !r.textContent.includes('DoT'))!;
    expect(thorn).toHaveTextContent('Turns where this unit applied Fracture through a card');
    const uptime = () => (useApp.getState().account.optimizerConfigs.olga as { objective: { uptimes: Record<string, number> } }).objective.uptimes['sanguine-thorn#0'];
    await userEvent.click(within(thorn).getByRole('checkbox'));
    expect(uptime()).toBe(0);
    await userEvent.click(within(thorn).getByRole('checkbox'));
    expect(uptime()).toBeGreaterThan(0);
  });

  it('lists the team buffs that would help, with what each needs, and lets the available ones be ticked (display only)', async () => {
    const { useTeamBuffSelection } = await import('@/state/teamBuffSelection');
    useTeamBuffSelection.getState().clear();
    await renderApp();
    act(() => {
      useApp.getState().updateCharacter('rossweisse', { owned: true });
      useApp.getState().updateCharacter('blazebell', { owned: true, ego: 2 });
      useUi.getState().go('optimizer', { characterId: 'rossweisse' });
    });
    await userEvent.click(await screen.findByText('Team buffs'));
    const rows = await screen.findAllByTestId('team-buff');
    const rowOf = (text: string) => rows.find((r) => r.textContent?.includes(text))!;
    const e2 = rowOf('Blazebell (Ego E2)');
    expect(e2).toHaveTextContent('+10% Crit Chance to justice combatants');
    expect(within(e2).queryByTestId('team-buff-status')).toBeNull(); // available buffs show no badge
    expect(within(rowOf('Blazebell (Ego E6)')).getByTestId('team-buff-status')).toHaveTextContent('Needs Ego E6 (you have E2)');
    expect(within(rowOf('Tiphera (Potential 7)')).getByTestId('team-buff-status')).toHaveTextContent('Not in your collection');
    expect(screen.queryByText(/Hilde \(Ego E6\)/)).toBeNull(); // Instinct only: not for a Justice character
    expect(within(rowOf('Blazebell (Ego E6)')).getByRole('checkbox')).toBeDisabled();
    await userEvent.click(within(e2).getByRole('checkbox'));
    expect(useTeamBuffSelection.getState().selected).toEqual(['blazebell-e2-critrate']);
    useTeamBuffSelection.getState().clear();
  });

  it('validates imports and shows a preview before changing anything', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-import'));
    const input = await screen.findByTestId('import-file-input');
    const bad = new File(['{oops'], 'bad.json', { type: 'application/json' });
    fireEvent.change(input, { target: { files: [bad] } });
    expect(await screen.findByText(/neither valid JSON nor a CSV/)).toBeInTheDocument();
    const good = new File(
      [JSON.stringify([{ slot: 'Shock', set: 'Black Wing', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [['Crit Rate', 2], ['Crit DMG', 4], ['ATK%', 1.3], ['HP', 12]] }, { slot: 'Shock', set: 'Nope', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [] }])],
      'good.json',
      { type: 'application/json' },
    );
    fireEvent.change(input, { target: { files: [good] } });
    const preview = await screen.findByTestId('import-preview');
    expect(preview).toHaveTextContent('Unknown set');
    expect(useApp.getState().account.inventory).toHaveLength(0);
    await userEvent.click(within(preview).getByTestId('import-apply'));
    await waitFor(() => expect(useApp.getState().account.inventory).toHaveLength(1));
  });

  it('reviews a screen scan and imports only the pieces that passed the checks', async () => {
    const ok = {
      slot: 'ideal' as const,
      setId: 'tetras-authority',
      rarity: 'legendary' as const,
      level: 5,
      mainStat: { stat: 'critRate' as const, value: 27 },
      substats: [
        { stat: 'critDmg' as const, value: 10.5, rolls: 3 },
        { stat: 'atkFlat' as const, value: 5, rolls: 1 },
        { stat: 'egoRecovery' as const, value: 10, rolls: 2 },
        { stat: 'extraDmg' as const, value: 6, rolls: 2 },
      ],
    };
    const piece = (n: number, problems: string[]) => ({ n, signature: `s${n}`, draft: ok, pieceName: 'Ideal', problems, corrections: [], excluded: problems.length > 0, at: '2026-10-13T00:00:00.000Z' });
    useScan.setState({ status: 'finished', message: 'Finished.', pieces: [piece(1, []), piece(2, ['The "+N" marks add up to 7 rolls, but a +5 Legendary fragment has 8.'])] });
    await renderApp();
    // 5.0.135: Game Reader sits in the folded "More" sidebar group.
    if (!screen.queryByTestId('nav-scan')) await userEvent.click(screen.getByTestId('nav-more'));
    await userEvent.click(screen.getByTestId('nav-scan'));
    const review = await screen.findByTestId('scan-review');
    expect(within(review).getAllByTestId('scan-row')).toHaveLength(2);
    expect(review).toHaveTextContent('add up to 7 rolls');
    await userEvent.click(within(review).getByTestId('scan-import'));
    await waitFor(() => expect(useApp.getState().account.inventory).toHaveLength(1));
    const f = useApp.getState().account.inventory[0];
    expect(f.source.kind).toBe('ocr');
    expect(f.equippedBy).toBeNull();
    expect(useScan.getState().pieces).toHaveLength(0);
    expect(await screen.findByText('Import finished')).toBeInTheDocument();
  });

  it('applies equipment read from the game after confirmation, as one undo step', async () => {
    await renderApp();
    const piece = {
      slot: 'shock' as const,
      setId: 'sanguine-thorn',
      rarity: 'legendary' as const,
      level: 5,
      mainStat: { stat: 'atkFlat' as const, value: 22 },
      substats: [
        { stat: 'critDmg' as const, value: 9.9, rolls: 3 },
        { stat: 'egoRecovery' as const, value: 6, rolls: 2 },
        { stat: 'dotDmg' as const, value: 3.1, rolls: 1 },
        { stat: 'critRate' as const, value: 3.7, rolls: 2 },
      ],
    };
    useEquipScan.setState({
      status: 'finished',
      message: 'Finished.',
      characters: [{ characterId: 'olga', name: 'Olga', level: 60, affinity: { atk: 24, def: 7, hp: 21 }, filled: ['shock'], pieces: [{ slot: 'shock', draft: piece, problems: [], corrections: [] }], problems: [], at: 'x' }],
    });
    // 5.0.135: Game Reader sits in the folded "More" sidebar group.
    if (!screen.queryByTestId('nav-scan')) await userEvent.click(screen.getByTestId('nav-more'));
    await userEvent.click(screen.getByTestId('nav-scan'));
    const pass = await screen.findByTestId('equip-pass');
    expect(within(pass).getAllByTestId('equip-row')).toHaveLength(1);
    expect(within(pass).getByTestId('affinity-cell')).toHaveTextContent('+24 / +7 / +21');
    await userEvent.click(within(pass).getByTestId('equip-apply'));
    expect(await screen.findByText(/changes Ghostly’s CZN Optimizer only, not the game/)).toBeInTheDocument();
    expect(screen.getByText(/also gets the Affinity bonus the game showed/)).toBeInTheDocument();
    await userEvent.click(await screen.findByTestId('confirm-ok'));
    await waitFor(() => expect(useApp.getState().account.inventory.filter((f) => f.equippedBy === 'olga')).toHaveLength(1));
    expect(useApp.getState().account.characters.olga.affection).toEqual({ atk: 24, def: 7, hp: 21 });
    expect(useApp.getState().account.inventory[0]).toMatchObject({ slot: 'shock', source: { kind: 'ocr' } });
    act(() => useApp.getState().undo());
    expect(useApp.getState().account.inventory).toHaveLength(0);
  });

  it('keeps the page search and the Add partners search separate (1.0)', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-partners'));
    await userEvent.click(await screen.findByTestId('toggle-all-partners'));
    // The page search does not filter the Add partners grid.
    await userEvent.type(screen.getByPlaceholderText('Search partners'), 'zzzz');
    expect(screen.getByTestId('add-partner-kiara')).toBeInTheDocument();
    expect(screen.getByTestId('add-partner-ivy')).toBeInTheDocument();
    // The Add partners search filters only its grid and says when nothing matches.
    const own = screen.getByTestId('add-partner-search');
    await userEvent.type(own, 'kiara');
    expect(screen.getByTestId('add-partner-kiara')).toBeInTheDocument();
    expect(screen.queryByTestId('add-partner-ivy')).toBeNull();
    expect(screen.getByPlaceholderText('Search partners')).toHaveValue('zzzz');
    await userEvent.clear(own);
    await userEvent.type(own, 'qqqq');
    expect(screen.getByText(/No partner matches "qqqq"/)).toBeInTheDocument();
  });

  it('adds a second copy of a partner you already own', async () => {
    await renderApp();
    act(() => void useApp.getState().addPartner('kiara'));
    await userEvent.click(screen.getByTestId('nav-partners'));
    await userEvent.click(await screen.findByTestId('add-copy-kiara'));
    await userEvent.click(await screen.findByRole('button', { name: /Add to collection/ }));
    expect(useApp.getState().account.partners.filter((p) => p.partnerId === 'kiara')).toHaveLength(2);
    // The full catalogue stays hidden until asked for.
    expect(screen.queryByTestId('add-partner-ivy')).toBeNull();
    await userEvent.click(screen.getByTestId('toggle-all-partners'));
    // + only marks copies to add ("Owned 2 (+2)"); nothing is added before Apply.
    await userEvent.click(screen.getByTestId('add-partner-kiara'));
    await userEvent.click(screen.getByTestId('add-partner-kiara'));
    await userEvent.click(screen.getByTestId('add-partner-ivy'));
    await userEvent.click(screen.getByTestId('remove-pending-ivy'));
    expect(screen.getByTestId('pending-kiara')).toHaveTextContent('Owned 2 (+2)');
    expect(screen.queryByTestId('pending-ivy')).toBeNull();
    expect(useApp.getState().account.partners.filter((p) => p.partnerId === 'kiara')).toHaveLength(2);
    await userEvent.click(screen.getByTestId('apply-partners'));
    expect(useApp.getState().account.partners.filter((p) => p.partnerId === 'kiara')).toHaveLength(4);
    expect(useApp.getState().account.partners.some((p) => p.partnerId === 'ivy')).toBe(false);
    expect(screen.queryByTestId('pending-partners')).toBeNull();
    // The collection sorts by progression, highest first.
    act(() => useApp.getState().updatePartner(useApp.getState().account.partners[1].id, { level: 40 }));
    await userEvent.click(screen.getByTestId("group-toggle-kiara"));
    await userEvent.selectOptions(screen.getByTestId('partner-sort'), 'progression');
    await userEvent.click(screen.getByTestId('partner-sort-dir'));
    const levels = within(screen.getByTestId('owned-partners')).getAllByText(/^Lv \d+/).map((el) => Number(/Lv (\d+)/.exec(el.textContent ?? '')![1]));
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
    expect(levels.at(-1)).toBe(40);
  });

  it('picks a character for the optimizer from its own portrait picker (stays on the page)', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-optimizer'));
    expect(await screen.findByText('No owned characters yet')).toBeInTheDocument();
    act(() => useApp.getState().updateCharacter('renoa', { owned: true }));
    expect(screen.queryByTestId('opt-character')).toBeNull();
    expect(await screen.findByTestId('opt-start')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('opt-pick-renoa'));
    await screen.findByTestId('page-optimizer');
    expect(useUi.getState().characterId).toBe('renoa');
    expect(screen.getByTestId('current-build-score')).toHaveTextContent('Current Build Score');
  });

  it('ranks geared characters on the dashboard and sorts the character list', async () => {
    await renderApp();
    const list = generateFragments(gd, { count: 60, seed: 3, levels: 'max' });
    act(() => {
      useApp.getState().addFragments(list);
      for (const cid of ['renoa', 'rin']) for (const slot of SLOT_IDS) {
        const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
        if (f) useApp.getState().equip(cid, f.id);
      }
      useApp.getState().updateCharacter('olga', { owned: true, level: 60 });
    });
    expect(await screen.findAllByTestId('top-build')).toHaveLength(2);
    const rows = () => within(screen.getByTestId('dash-characters')).getAllByTestId('dash-char-row').map((r) => r.textContent ?? '');
    expect(rows()).toHaveLength(3);
    // Geared characters first by build score; Olga (owned, no gear) last.
    expect(rows()[2]).toContain('Olga');
    await userEvent.click(within(screen.getByTestId('dash-char-sort')).getByRole('button', { name: 'Level' }));
    expect(rows()[0]).toContain('Olga');
    expect(useApp.getState().account.characters.olga.ownedAt).not.toBeNull();
  });

  it('sets a character\'s Ego level and marks the unlocked manifestations', async () => {
    await renderApp();
    act(() => useUi.getState().go('character', { characterId: 'renoa' }));
    await screen.findByTestId('page-character');
    await userEvent.selectOptions(screen.getAllByTestId('ego-select')[0], '2');
    expect(useApp.getState().account.characters.renoa.ego).toBe(2);
    await userEvent.click(screen.getByTestId('tab-settings'));
    const card = await screen.findByTestId('ego-card');
    expect(within(card).getAllByText('unlocked')).toHaveLength(2);
  });

  it('shows the recovery screen when saved data cannot be read', async () => {
    const adapter = new MemoryStorageAdapter('{"schemaVersion":1,"inventory":42}');
    await useApp.getState().init(adapter);
    render(<App />);
    expect(await screen.findByText('Your saved data could not be opened')).toBeInTheDocument();
    expect(screen.getByTestId('save-status')).toHaveTextContent('Not saving');
  });

  it('selects, changes and unequips a partner from the Current equipped partner section', async () => {
    await renderApp();
    act(() => useUi.getState().go('character', { characterId: 'renoa' }));
    const section = await screen.findByTestId('current-partner');
    expect(section).toHaveTextContent('No partner equipped');
    expect(within(section).getByTestId('partner-recs')).toHaveTextContent('Kiara');
    // Cancel leaves everything as it was.
    await userEvent.click(within(section).getByTestId('partner-select'));
    await screen.findByTestId('partner-gallery');
    await userEvent.click(screen.getByTestId('partner-cancel'));
    expect(screen.queryByTestId('partner-gallery')).toBeNull();
    expect(useApp.getState().account.partners).toHaveLength(0);
    // Select: search, add to the collection and equip.
    await userEvent.click(within(section).getByTestId('partner-select'));
    const gallery = await screen.findByTestId('partner-gallery');
    expect(within(gallery).getAllByTestId('partner-avatar').length).toBeGreaterThan(10);
    await userEvent.type(within(gallery).getByTestId('partner-search'), 'kiara');
    await userEvent.click(within(gallery).getByTestId('partner-add-equip'));
    await userEvent.click(await screen.findByTestId('partner-progress-ok'));
    expect(await screen.findByTestId('current-partner-name')).toHaveTextContent('Kiara');
    const kiara = useApp.getState().account.partners[0];
    expect(useApp.getState().account.characters.renoa.partnerInstanceId).toBe(kiara.id);
    // Change: the button now says "Change partner".
    expect(within(screen.getByTestId('current-partner')).getByTestId('partner-select')).toHaveTextContent('Change partner');
    // Unequip asks first.
    await userEvent.click(within(screen.getByTestId('current-partner')).getByTestId('partner-unequip'));
    await userEvent.click(await screen.findByTestId('confirm-ok'));
    await waitFor(() => expect(useApp.getState().account.characters.renoa.partnerInstanceId).toBeNull());
    expect(useApp.getState().account.partners).toHaveLength(1);
  });

  it('lists the partner collection on the Partners page', async () => {
    await renderApp();
    act(() => {
      useApp.getState().addPartner('kiara');
      useUi.getState().go('partners');
    });
    const page = await screen.findByTestId('page-partners');
    expect(within(page).getByTestId('owned-partners')).toHaveTextContent('Kiara');
  });

  it('compares the current build with a saved loadout', async () => {
    await renderApp();
    const list = generateFragments(gd, { count: 30, seed: 2, levels: 'max' });
    act(() => useApp.getState().addFragments(list));
    const a = list.find((f) => f.slot === 'ideal')!;
    act(() => {
      useApp.getState().saveLoadout('renoa', 'Alt', { ideal: a.id }, 'manual');
      useUi.getState().go('compare', { characterId: 'renoa', compare: { characterId: 'renoa', left: 'current', right: `loadout:${useApp.getState().account.loadouts[0].id}` } });
    });
    const page = await screen.findByTestId('page-compare');
    expect(within(page).getByTestId('cmp-stats')).toHaveTextContent('Crit');
    expect(page).toHaveTextContent('Equip the new Ideal (IV) fragment on Renoa');
  });
});

describe('teams, clearing builds and page history', () => {
  it('recommends teams only when asked, leading with the weakness damage dealer, with roles', async () => {
    await renderApp();
    for (const id of ['olga', 'arabella', 'tiphera', 'mika', 'hilde', 'cassius', 'heidemarie', 'selena', 'nia', 'hugo', 'nine', 'orlea', 'adelheid']) act(() => useApp.getState().updateCharacter(id, { owned: true }));
    await userEvent.click(screen.getByTestId('nav-account'));
    const page = await screen.findByTestId('page-teams');
    // Nothing appears before Find recommended teams.
    await userEvent.click(within(page).getByTestId('weak-instinct'));
    expect(within(page).queryAllByTestId('team-pick')).toHaveLength(0);
    await userEvent.click(within(page).getByTestId('find-teams'));
    const picks = await within(page).findAllByTestId('team-pick');
    // Each team leads with an Instinct damage dealer; every member has a role under their name.
    for (const el of picks) {
      const first = el.querySelector('.team-member')!;
      expect(first.textContent).toContain('Main DPS');
      expect(['Olga', 'Arabella', 'Hilde'].some((n) => first.textContent!.includes(n))).toBe(true);
      expect(el.querySelectorAll('[data-testid="role-tag"]').length).toBe(3);
    }
    // No source labels on the teams.
    expect(within(page).queryByText(/Sproot ·|Prydwen\.gg/)).toBeNull();
    // Clicking a portrait changes the roster, and the result says it is out of date.
    await userEvent.click(within(page).getByTestId('roster-selena'));
    expect(useApp.getState().account.characters.selena.owned).toBe(false);
    expect(within(page).getByTestId('teams-outdated')).toBeInTheDocument();
    // Several weaknesses with no shared characters: a grid whose rows share no character.
    await userEvent.click(within(page).getByTestId('weak-passion'));
    await userEvent.click(within(page).getByTestId('weak-order'));
    await userEvent.click(within(page).getByTestId('no-shared'));
    await userEvent.click(within(page).getByTestId('find-teams'));
    const grid = await within(page).findByTestId('team-grid');
    const columns = [...grid.children].map((group) => [...group.querySelectorAll('[data-testid="team-pick"], [data-testid="team-empty"]')]);
    const cells = [0, 1, 2].flatMap((row) => columns.map((col) => col[row]));
    expect(cells.length).toBe(9);
    for (let r = 0; r < 3; r++) {
      const names = cells.slice(r * 3, r * 3 + 3).flatMap((el) => [...el.querySelectorAll('.team-member .ellipsis')].map((n) => n.textContent));
      expect(new Set(names).size).toBe(names.length);
    }
    // "Gear for a team" was removed at the owner's request (2026-10-16): no tabs on this page.
    expect(within(page).queryByText('Gear for a team')).toBeNull();
  });

  it('clears old teams on character changes and resets results without changing the roster', async () => {
    await renderApp();
    act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
    const before = structuredClone(useApp.getState().account.characters);
    await userEvent.click(screen.getByTestId('nav-account'));
    const page = await screen.findByTestId('page-teams');
    const picker = within(page).getByTestId('teams-for-select');
    await pickSearch(picker, 'arabella');
    await userEvent.click(within(page).getByTestId('teams-for-find'));
    expect(within(page).getAllByTestId('ct-row').length).toBeGreaterThan(0);
    await pickSearch(picker, 'olga');
    expect(within(page).queryByTestId('teams-for-result')).toBeNull();
    expect(within(page).queryAllByTestId('ct-row')).toHaveLength(0);
    expect(within(page).getByTestId('teams-results')).toHaveTextContent('Press Find teams');
    await userEvent.click(within(page).getByTestId('teams-for-find'));
    expect(within(page).getAllByTestId('ct-row').length).toBeGreaterThan(0);
    await userEvent.click(within(page).getByTestId('teams-reset'));
    expect(within(page).queryAllByTestId('team-pick')).toHaveLength(0);
    expect(within(page).queryAllByTestId('ct-row')).toHaveLength(0);
    expect(picker).toHaveAttribute('data-value', 'olga');
    await userEvent.click(within(page).getByTestId('weak-instinct'));
    await userEvent.click(within(page).getByTestId('find-teams'));
    expect((await within(page).findAllByTestId('team-pick')).length).toBeGreaterThan(0);
    await pickSearch(picker, 'arabella');
    expect(within(page).queryAllByTestId('team-pick')).toHaveLength(0);
    expect(useApp.getState().account.characters).toEqual(before);
  });

  it('keeps the previous teams on screen while finding again, so repeated clicks do not jump (the owner, 2026-10-29)', async () => {
    await renderApp();
    act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
    await userEvent.click(screen.getByTestId('nav-account'));
    const page = await screen.findByTestId('page-teams');
    await userEvent.click(within(page).getByTestId('weak-order'));
    await userEvent.click(within(page).getByTestId('find-teams'));
    const shown = (await within(page).findAllByTestId('team-pick')).length;
    fireEvent.click(within(page).getByTestId('find-teams'));
    // Still calculating: the old teams are still there (dimmed), no empty state in between.
    expect(within(page).getByTestId('teams-results')).toHaveAttribute('aria-busy', 'true');
    expect(within(page).getAllByTestId('team-pick')).toHaveLength(shown);
    await waitFor(() => expect(within(page).getByTestId('teams-results')).toHaveAttribute('aria-busy', 'false'));
    expect(within(page).getAllByTestId('team-pick')).toHaveLength(shown);
  });

  it('locks a team, shows New teams around it and avoids repeats across all rows (the owner, 2026-10-29)', async () => {
    await renderApp();
    act(() => { for (const c of gd.characters) useApp.getState().updateCharacter(c.id, { owned: true }); });
    await userEvent.click(screen.getByTestId('nav-account'));
    const page = await screen.findByTestId('page-teams');
    const names = (el: Element) => [...el.querySelectorAll('.team-member .ellipsis')].map((n) => n.textContent).join('+');
    for (const w of ['passion', 'instinct', 'order']) await userEvent.click(within(page).getByTestId(`weak-${w}`));
    expect(within(page).queryByTestId('no-shared-all')).toBeNull();
    await userEvent.click(within(page).getByTestId('no-shared'));
    await userEvent.click(within(page).getByTestId('no-shared-all'));
    await userEvent.click(within(page).getByTestId('find-teams'));
    await within(page).findByTestId('team-grid');
    const all = within(page).getAllByTestId('team-pick').flatMap((el) => [...el.querySelectorAll('.team-member .ellipsis')].map((n) => n.textContent));
    expect(new Set(all).size).toBe(all.length);
    expect(page).toHaveTextContent('No character appears twice anywhere');
    const before = within(page).getAllByTestId('team-pick').map(names);
    await userEvent.click(within(page).getAllByTestId('team-lock')[0]);
    expect(within(page).getAllByTestId('team-lock')[0]).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(page).getByTestId('teams-new'));
    await waitFor(() => expect(within(page).getAllByTestId('team-pick').map(names)).not.toEqual(before));
    const after = within(page).getAllByTestId('team-pick');
    expect(names(after[0])).toBe(before[0]);
    expect(after[0]).toHaveClass('locked');
    expect(after.slice(1).map(names).filter((n) => before.slice(1).includes(n))).toHaveLength(0);
    const again = after.flatMap((el) => [...el.querySelectorAll('.team-member .ellipsis')].map((n) => n.textContent));
    expect(new Set(again).size).toBe(again.length);
    await userEvent.click(within(page).getByTestId('teams-reset'));
    expect(within(page).queryAllByTestId('team-lock')).toHaveLength(0);
  });

  it('clears every build after confirmation, keeping Affinity and Ego', async () => {
    await renderApp();
    const frags = generateFragments(gd, { count: 12, seed: 5, levels: 'max' });
    act(() => {
      useApp.getState().addFragments(frags);
      useApp.getState().equip('olga', frags[0].id);
      useApp.getState().updateCharacter('olga', { ego: 3, affection: { atk: 24, def: 7, hp: 21 } });
      useApp.getState().equipPartner('olga', useApp.getState().addPartner('emilie'));
    });
    await userEvent.click(screen.getByTestId('nav-characters'));
    await userEvent.click(await screen.findByTestId('clear-all-builds'));
    // Three confirmations; the buttons swap sides on the second.
    await userEvent.click(await screen.findByTestId('confirm-ok'));
    expect(useApp.getState().account.inventory.some((f) => f.equippedBy)).toBe(true);
    const footer = (await screen.findByTestId('confirm-ok')).parentElement!;
    expect(footer.querySelector('button')?.getAttribute('data-testid')).toBe('confirm-ok');
    await userEvent.click(screen.getByTestId('confirm-ok'));
    await userEvent.click(await screen.findByTestId('confirm-ok'));
    // Fourth: "I accept" must be typed exactly; the button stays off until then.
    expect(await screen.findByTestId('confirm-ok')).toBeDisabled();
    await userEvent.type(screen.getByTestId('confirm-type'), 'i accept');
    expect(screen.getByTestId('confirm-ok')).toBeDisabled();
    expect(useApp.getState().account.inventory.some((f) => f.equippedBy)).toBe(true);
    await userEvent.clear(screen.getByTestId('confirm-type'));
    await userEvent.type(screen.getByTestId('confirm-type'), 'I accept');
    await userEvent.click(screen.getByTestId('confirm-ok'));
    await waitFor(() => expect(useApp.getState().account.inventory.some((f) => f.equippedBy)).toBe(false));
    const olga = useApp.getState().account.characters.olga;
    expect(olga).toMatchObject({ partnerInstanceId: null, ego: 3, affection: { atk: 24, def: 7, hp: 21 } });
    // The fragments come back with one undo.
    act(() => useApp.getState().undo());
    expect(useApp.getState().account.inventory.find((f) => f.id === frags[0].id)?.equippedBy).toBe('olga');
  });

  it('Adjust image saves a character framing for every showcase view, and Reset removes it (the owner, 2026-10-29)', async () => {
    localStorage.setItem('czno.charactersView', 'list');
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-characters'));
    const rows = await screen.findAllByTestId(/^char-row-/);
    const id = rows[0].getAttribute('data-testid')!.replace('char-row-', '');
    // CH5 (2026-11-23): the picture options sit behind the Picture toggle.
    const openAdjust = async () => {
      if (!screen.queryByTestId('list-adjust-image')) await userEvent.click(screen.getByTestId('list-picture-toggle'));
      await userEvent.click(screen.getByTestId('list-adjust-image'));
    };
    await openAdjust();
    const dialog = await screen.findByTestId('adjust-image-dialog');
    fireEvent.change(within(dialog).getByTestId('adjust-image-zoom'), { target: { value: '150' } });
    fireEvent.change(within(dialog).getByTestId('adjust-image-y'), { target: { value: '20' } });
    // Nothing is saved until Save.
    expect(useApp.getState().account.settings.showcaseFraming[id]).toBeUndefined();
    await userEvent.click(within(dialog).getByTestId('adjust-image-save'));
    expect(useApp.getState().account.settings.showcaseFraming[id]).toMatchObject({ y: 0.2, zoom: 1.5 });
    expect(screen.queryByTestId('adjust-image-dialog')).toBeNull();
    // Reopened: the saved framing; Reset goes back to the default and forgets it.
    await openAdjust();
    expect(within(await screen.findByTestId('adjust-image-dialog')).getByTestId('adjust-image-zoom')).toHaveValue('150');
    await userEvent.click(screen.getByTestId('adjust-image-reset'));
    expect(useApp.getState().account.settings.showcaseFraming[id]).toBeUndefined();
    expect(screen.getByTestId('adjust-image-zoom')).toHaveValue(String(Math.round(defaultFraming(id).zoom * 100)));
  });

  it('shows Characters as a priority list beside the showcase; drag and the arrows reorder, By build rank resets', async () => {
    localStorage.setItem('czno.charactersView', 'list');
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-characters'));
    expect(await screen.findByTestId('char-list-view')).toBeInTheDocument();
    const rows = screen.getAllByTestId(/^char-row-/);
    expect(rows).toHaveLength(gd.characters.length);
    // Click shows; the first row starts selected.
    expect(rows[0].className).toContain('active');
    await userEvent.click(rows[2]);
    expect(rows[2].className).toContain('active');
    // Drag (pointer events) the third character onto the top half of the first: it becomes priority 1.
    rows.forEach((r, i) => (r.getBoundingClientRect = () => ({ top: i * 60, bottom: i * 60 + 56, height: 56, left: 0, right: 200, width: 200, x: 0, y: i * 60, toJSON: () => ({}) })));
    const moved = rows[2].getAttribute('data-testid')!.replace('char-row-', '');
    fireEvent.pointerDown(rows[2], { button: 0, clientY: 150, pointerId: 1 });
    fireEvent.pointerMove(rows[2], { clientY: 80, pointerId: 1 });
    fireEvent.pointerMove(rows[2], { clientY: 10, pointerId: 1 });
    expect(rows[0].className).toContain('drop-before');
    // The dragged row follows the pointer.
    expect(rows[2].className).toContain('dragging');
    expect(rows[2].style.transform).toMatch(/^translateY\(-1\d\dpx\)$/);
    fireEvent.pointerUp(rows[2], { clientY: 10, pointerId: 1 });
    expect(useApp.getState().account.settings.characterOrder[0]).toBe(moved);
    // Dragging down works too (the dragged row, which follows the pointer, is not taken for the target).
    const down = screen.getAllByTestId(/^char-row-/);
    down.forEach((r, i) => (r.getBoundingClientRect = () => ({ top: i * 60, bottom: i * 60 + 56, height: 56, left: 0, right: 200, width: 200, x: 0, y: i * 60, toJSON: () => ({}) })));
    const first = down[0].getAttribute('data-testid')!.replace('char-row-', '');
    // The dragged row's own box moves with it: make it sit under the pointer, as in the app.
    fireEvent.pointerDown(down[0], { button: 0, clientY: 20, pointerId: 2 });
    down[0].getBoundingClientRect = () => ({ top: 230, bottom: 286, height: 56, left: 0, right: 200, width: 200, x: 0, y: 230, toJSON: () => ({}) });
    fireEvent.pointerMove(down[0], { clientY: 280, pointerId: 2 });
    expect(down[4].className).toContain('drop-after');
    fireEvent.pointerUp(down[0], { clientY: 280, pointerId: 2 });
    expect(useApp.getState().account.settings.characterOrder.indexOf(first)).toBe(4);
    // The order toolbar moves the selected character.
    const sel = () => useApp.getState().account.settings.characterOrder;
    const third = screen.getAllByTestId(/^char-row-/)[2].getAttribute('data-testid')!.replace('char-row-', '');
    await userEvent.click(screen.getByTestId(`char-row-${third}`));
    await userEvent.click(screen.getByTestId('order-up'));
    expect(sel().indexOf(third)).toBe(1);
    await userEvent.click(screen.getByTestId('order-top'));
    expect(sel()[0]).toBe(third);
    await userEvent.click(screen.getByTestId('order-down'));
    expect(sel()[1]).toBe(third);
    await userEvent.click(screen.getByTestId('order-bottom'));
    expect(sel().at(-1)).toBe(third);
    expect(screen.getByTestId('order-bottom')).toBeDisabled();
    // Typing a position moves the selected character there.
    const num = screen.getByTestId('order-num') as HTMLInputElement;
    expect(num.value).toBe(String(gd.characters.length));
    await userEvent.clear(num);
    await userEvent.type(num, '2{Enter}');
    expect(sel()[1]).toBe(third);
    expect(num.value).toBe('2');
    await userEvent.click(screen.getByTestId('reset-priority'));
    expect(useApp.getState().account.settings.characterOrder).toEqual([]);
    localStorage.removeItem('czno.charactersView');
  });

  it('shows Characters → Goals with grades and next steps, and runs Optimize roster before applying it', async () => {
    localStorage.setItem('czno.charactersView', 'goals');
    await renderApp();
    const list = generateFragments(gd, { count: 80, seed: 11, levels: 'max' });
    act(() => {
      useApp.getState().addFragments(list);
      for (const cid of ['renoa', 'rin']) {
        useApp.getState().updateCharacter(cid, { owned: true });
        // Any sets, so random sample pieces can form builds.
        const prof = gd.profilesByCharacter[cid][0];
        useApp.getState().setOptimizerConfig(cid, { ...defaultOptimizerConfig(gd, cid, prof), setRequirement: { mode: 'any' }, timeLimitSec: 5 });
      }
      for (const slot of SLOT_IDS) {
        const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
        if (f) useApp.getState().equip('renoa', f.id);
      }
    });
    await userEvent.click(screen.getByTestId('nav-characters'));
    expect(await screen.findByTestId('char-goals')).toBeInTheDocument();
    expect(screen.getByTestId('goal-row-renoa')).toBeInTheDocument();
    expect(screen.getByTestId('goal-row-rin')).toHaveTextContent('No pieces');
    await userEvent.click(screen.getByTestId('roster-open'));
    // The picker: None disables Start, All brings everyone back.
    await userEvent.click(await screen.findByTestId('roster-pick-none'));
    expect(screen.getByTestId('roster-start')).toBeDisabled();
    await userEvent.click(screen.getByTestId('roster-pick-all'));
    expect(screen.getByTestId('roster-start')).toBeEnabled();
    await userEvent.click(await screen.findByTestId('roster-start'));
    const result = await screen.findByTestId('roster-result', {}, { timeout: 30000 });
    expect(within(result).getByTestId('roster-row-rin')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('roster-apply'));
    await waitFor(() => expect(useApp.getState().account.inventory.filter((f) => f.equippedBy === 'rin').length).toBeGreaterThan(0));
    // One undo step brings the old builds back.
    act(() => useApp.getState().undo());
    expect(useApp.getState().account.inventory.filter((f) => f.equippedBy === 'rin')).toHaveLength(0);
    localStorage.removeItem('czno.charactersView');
  }, 60000);

  it('shows a tooltip when hovering a piece grade', async () => {
    await renderApp();
    const list = generateFragments(gd, { count: 12, seed: 4, levels: 'max' });
    act(() => {
      useApp.getState().addFragments(list);
      useApp.getState().equip('haru', list[0].id);
      useUi.getState().go('character', { characterId: 'haru' });
    });
    await screen.findByTestId('page-character');
    const badge = (await screen.findAllByTestId('rank-badge'))[0];
    // 5.0.137: on a piece card the grade is a button ("Why this grade"); its hover text is the button's title (no nested Tip).
    expect(badge.closest('button')).toHaveAttribute('title', expect.stringMatching(/weighted good rolls/));
  });

  it('locks the selected character from the List toolbar; rows show a small lock, not a button', async () => {
    localStorage.setItem('czno.charactersView', 'list');
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-characters'));
    const view = await screen.findByTestId('char-list-view');
    const row = screen.getAllByTestId(/^char-row-/)[2];
    const id = row.getAttribute('data-testid')!.replace('char-row-', '');
    await userEvent.click(row);
    expect(within(view).queryAllByTestId(/^lock-build-/)).toHaveLength(0);
    await userEvent.click(screen.getByTestId('list-lock-build'));
    expect(useApp.getState().account.characters[id]?.locked).toBe(true);
    expect(screen.getByTestId(`row-locked-${id}`)).toBeInTheDocument();
    expect(screen.getByTestId('list-lock-build')).toHaveTextContent('Unlock build');
    localStorage.removeItem('czno.charactersView');
  });

  it('keeps the List selection when coming back from a character with Back', async () => {
    localStorage.setItem('czno.charactersView', 'list');
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-characters'));
    await screen.findByTestId('char-list-view');
    const rows = screen.getAllByTestId(/^char-row-/);
    const picked = rows[4].getAttribute('data-testid')!.replace('char-row-', '');
    await userEvent.click(rows[4]);
    await userEvent.dblClick(rows[4]);
    await screen.findByTestId('page-character');
    act(() => useUi.getState().back());
    await screen.findByTestId('char-list-view');
    expect(screen.getByTestId(`char-row-${picked}`).className).toContain('active');
    localStorage.removeItem('czno.charactersView');
  });

  it('locks a build from the Characters page so the optimizer never takes its pieces', async () => {
    localStorage.setItem('czno.charactersView', 'grid'); // the Characters page opens on List when nothing is saved (2026-12-04), so ask for Grid
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-characters'));
    await userEvent.click(await screen.findByTestId('lock-build-olga'));
    expect(useApp.getState().account.characters.olga?.locked).toBe(true);
    await userEvent.click(screen.getByTestId('lock-build-olga'));
    expect(useApp.getState().account.characters.olga?.locked).toBe(false);
  });

  it('goes back and forward between pages with the mouse buttons and Alt+arrows', async () => {
    await renderApp();
    await userEvent.click(screen.getByTestId('nav-inventory'));
    await userEvent.click(screen.getByTestId('nav-optimizer'));
    fireEvent.mouseUp(window, { button: 3 });
    expect(useUi.getState().page).toBe('inventory');
    fireEvent.mouseUp(window, { button: 3 });
    expect(useUi.getState().page).toBe('dashboard');
    fireEvent.mouseUp(window, { button: 4 });
    expect(useUi.getState().page).toBe('inventory');
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    expect(useUi.getState().page).toBe('optimizer');
  });
});


describe('previous and next character navigation', () => {
  it('follows a filtered grid, keeps the tab, saves edits to the right character and stops at either end', async () => {
    localStorage.setItem('czno.charactersView', 'grid'); // the Characters page opens on List when nothing is saved (2026-12-04), so ask for Grid
    await renderApp();
    act(() => {
      useApp.getState().updateCharacter('olga', { owned: true, notes: 'Olga note' });
      useApp.getState().updateCharacter('renoa', { owned: true, notes: 'Renoa note' });
    });
    await userEvent.click(screen.getByTestId('nav-characters'));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Owned' }));
    expect(screen.getAllByTestId(/^char-card-/)).toHaveLength(2);
    await userEvent.click(screen.getByTestId('char-card-olga'));
    expect(screen.getByTestId('char-previous')).toBeDisabled();
    expect(screen.getByTestId('char-next')).toHaveAttribute('title', 'Next character: Renoa (Right arrow)');
    await userEvent.click(screen.getByTestId('tab-settings'));
    await userEvent.clear(screen.getByPlaceholderText(/Anything you want to remember/));
    await userEvent.type(screen.getByPlaceholderText(/Anything you want to remember/), 'Edited Olga');
    await userEvent.click(screen.getByTestId('char-next'));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Renoa');
    expect(screen.getByTestId('tab-settings')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByPlaceholderText(/Anything you want to remember/)).toHaveValue('Renoa note');
    expect(screen.getByTestId('char-next')).toBeDisabled();
    await userEvent.click(screen.getByTestId('char-previous'));
    expect(screen.getByPlaceholderText(/Anything you want to remember/)).toHaveValue('Edited Olga');
    expect(useApp.getState().account.characters.renoa.notes).toBe('Renoa note');
    expect(useApp.getState().account.inventory).toEqual([]);
  });

  it.each(['list', 'goals'] as const)('uses the visible %s order rather than the grid name order', async view => {
    localStorage.setItem('czno.charactersView', view);
    await renderApp();
    act(() => {
      useApp.getState().updateCharacter('olga', { owned: true });
      useApp.getState().updateCharacter('renoa', { owned: true });
      useApp.getState().updateSettings({ characterOrder: ['renoa', 'olga'] });
    });
    await userEvent.click(screen.getByTestId('nav-characters'));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Owned' }));
    const prefix = view === 'list' ? 'char-row-' : 'goal-row-';
    const rows = screen.getAllByTestId(new RegExp(`^${prefix}`));
    const ids = rows.map(row => row.getAttribute('data-testid')!.slice(prefix.length));
    expect(ids).toEqual(['renoa', 'olga']);
    if (view === 'list') await userEvent.dblClick(rows[0]); else await userEvent.click(rows[0]);
    expect(useUi.getState().characterBrowseOrder).toEqual(ids);
    await userEvent.click(screen.getByTestId('char-next'));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Olga');
    expect(screen.getByTestId('char-next')).toBeDisabled();
  });

  it('uses alphabetical navigation for a direct entry and disables both arrows for a single filtered match', async () => {
    localStorage.setItem('czno.charactersView', 'grid'); // the Characters page opens on List when nothing is saved (2026-12-04), so ask for Grid
    await renderApp();
    const sorted = [...gd.characters].sort((a, b) => a.name.localeCompare(b.name));
    act(() => useUi.getState().go('character', { characterId: sorted[0].id }));
    expect(screen.getByTestId('char-previous')).toBeDisabled();
    await userEvent.click(screen.getByTestId('char-next'));
    expect(useUi.getState().characterId).toBe(sorted[1].id);
    await userEvent.click(screen.getByTestId('nav-characters'));
    await userEvent.type(screen.getByTestId('char-search'), 'renoa');
    await userEvent.click(screen.getByTestId('char-card-renoa'));
    expect(screen.getByTestId('char-previous')).toBeDisabled();
    expect(screen.getByTestId('char-next')).toBeDisabled();
  });
});


describe('character arrow keys', () => {
  async function open() {
    await renderApp();
    act(() => useUi.getState().go('character', { characterId: 'olga', browseOrder: ['olga', 'renoa'] }));
  }
  it('browses in both directions, preserves the tab and respects boundaries', async () => {
    await open();
    await userEvent.click(screen.getByTestId('tab-recs'));
    screen.getByTestId('char-next').focus();
    fireEvent.keyDown(screen.getByTestId('char-next'), { key: 'ArrowRight' });
    expect(useUi.getState().characterId).toBe('renoa');
    expect(screen.getByTestId('tab-recs')).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(window, { key: 'ArrowRight', repeat: true });
    expect(useUi.getState().characterId).toBe('renoa');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(useUi.getState().characterId).toBe('olga');
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(useUi.getState().characterId).toBe('olga');
    act(() => useUi.getState().go('dashboard'));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(useUi.getState().page).toBe('dashboard');
  });
  it('leaves text editing, selectors, contenteditable, tabs and modified/handled keys alone', async () => {
    await open();
    await userEvent.click(screen.getByTestId('tab-settings'));
    const notes = screen.getByPlaceholderText(/Anything you want to remember/);
    notes.focus(); fireEvent.keyDown(notes, { key: 'ArrowRight' });
    expect(useUi.getState().characterId).toBe('olga');
    notes.blur();
    const select = document.createElement('select'), editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    document.body.append(select, editable);
    for (const target of [select, editable, screen.getByTestId('tab-settings')]) {
      fireEvent.keyDown(target, { key: 'ArrowRight' });
      expect(useUi.getState().characterId).toBe('olga');
    }
    select.remove(); editable.remove();
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { isComposing: true }]) {
      fireEvent.keyDown(window, { key: 'ArrowRight', ...modifiers });
      expect(useUi.getState().characterId).toBe('olga');
    }
    const handled = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }); handled.preventDefault();
    act(() => window.dispatchEvent(handled));
    expect(useUi.getState().characterId).toBe('olga');
  });
  it('does not navigate behind a dialog and preserves Alt+arrow history behavior', async () => {
    await open();
    const dialog = document.createElement('div'); dialog.setAttribute('role', 'dialog'); document.body.appendChild(dialog);
    fireEvent.keyDown(window, { key: 'ArrowRight' }); expect(useUi.getState().characterId).toBe('olga'); dialog.remove();
    fireEvent.keyDown(window, { key: 'ArrowRight' }); expect(useUi.getState().characterId).toBe('renoa');
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true }); expect(useUi.getState().characterId).toBe('olga');
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true }); expect(useUi.getState().characterId).toBe('renoa');
  });
});

describe('5.0.135 comfort round in the app', () => {
  it('stamps Show advanced details once: off for a new player, a saved value left alone', async () => {
    await renderApp();
    await waitFor(() => expect(useApp.getState().account.settings.showAdvancedDetails).toBe(false));
    cleanup();
    const saved = JSON.stringify({ ...emptyAccount(), settings: { ...emptyAccount().settings, showAdvancedDetails: true } });
    await renderApp(new MemoryStorageAdapter(saved));
    await waitFor(() => expect(useApp.getState().account.settings.showAdvancedDetails).toBe(true));
  });

  it('folds Game Reader, Game data and Profiles under More, remembers it, and keeps it open on one of those pages', async () => {
    localStorage.removeItem('czno.nav.moreOpen');
    await renderApp();
    expect(screen.queryByTestId('nav-scan')).toBeNull();
    expect(screen.getByTestId('nav-more')).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(screen.getByTestId('nav-more'));
    expect(screen.getByTestId('nav-data')).toBeTruthy();
    expect(localStorage.getItem('czno.nav.moreOpen')).toContain('true');
    await userEvent.click(screen.getByTestId('nav-data'));
    await userEvent.click(screen.getByTestId('nav-more'));
    // Folded again, but the open page keeps its group visible.
    expect(localStorage.getItem('czno.nav.moreOpen')).toContain('false');
    expect(screen.getByTestId('nav-data')).toBeTruthy();
    await userEvent.click(screen.getByTestId('nav-dashboard'));
    expect(screen.queryByTestId('nav-data')).toBeNull();
  });

  it('shows a Min and Max box for every stat (no "+ at most"), and Combat-only bonuses starts folded', async () => {
    await renderApp();
    act(() => {
      useApp.getState().updateSettings({ showAdvancedDetails: false });
      useApp.getState().updateCharacter('arabella', { owned: true });
      useUi.getState().go('optimizer', { characterId: 'arabella' });
    });
    expect(await screen.findAllByRole('spinbutton', { name: / maximum$/ })).toHaveLength(13);
    expect(screen.queryByTestId('goal-add-max')).toBeNull();
    expect(screen.queryAllByTestId('combat-bonus')).toHaveLength(0);
  });
});
