// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '@/ui/App';
import { openProfile } from '@/ui/pages/ProfilesPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { useResults } from '@/state/results';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { emptyAccount } from '@/persistence/schema';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { buildExport } from '@/domain/io/exportFormat';
import { hasImportChanges, planImport, type ImportPlan } from '@/domain/io/importer';
import { searchInputsKey } from '@/ui/searchInputs';
import { defaultOptimizerConfig } from '@/domain/optimizer/prepare';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { StatsTable } from '@/ui/components/BuildPanel';
import { pickSearch } from '../helpers/searchSelect';

const initial = useApp.getState(), initialUi = useUi.getState(), gd = bundledGameData();
beforeEach(async () => {
  useApp.setState({ ...initial, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'dashboard', characterId: null, confirmReq: null, toasts: [] }, true);
  useResults.setState({ byCharacter: {}, team: null });
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(async () => { cleanup(); delete window.czno; await useApp.getState().flush(); vi.restoreAllMocks(); });

it('shows a failed Before combat goal even when the In combat value meets it', () => {
  const st = defaultCharacterState(gd, 'hugo');
  st.baseStats = { atk: 690, def: 200, hp: 600 };
  st.potentialLevels = Object.fromEntries(gd.characterById.hugo.potentials.map(p => [p.rank, 0]));
  st.partner.atkPct = 20;
  const stats = computeBuildStats(gd, prepareCharacter(gd, 'hugo', st, useApp.getState().account.settings), []);
  const { rerender } = render(<StatsTable stats={stats} attribute="order" constraints={[{ stat: 'atk', min: 700, basis: 'screen' }]} />);
  expect(screen.getByTitle(/Before combat stat goal ≥ 700: current 690, not met/)).toHaveClass('bad');
  rerender(<StatsTable stats={stats} attribute="order" constraints={[{ stat: 'atk', min: 700, basis: 'combat' }]} />);
  expect(screen.getByTitle(/In combat stat goal ≥ 700: current 828, met/)).toHaveClass('ok');
  // Review 5.0.98 F3: both layers on one stat; the met In combat goal must not hide the failed Before combat goal.
  rerender(<StatsTable stats={stats} attribute="order" constraints={[{ stat: 'atk', min: 700, basis: 'combat' }, { stat: 'atk', min: 700, basis: 'screen' }]} />);
  const badge = screen.getByTestId('stat-goal-atk');
  expect(badge).toHaveClass('bad');
  expect(badge).toHaveTextContent('stat goal ≥ 700');
  expect(badge.getAttribute('title')).toMatch(/In combat stat goal ≥ 700: current 828, met[\s\S]*Before combat stat goal ≥ 700: current 690, not met/);
});

it.each(['account', 'shared'])('keeps the profile open after a failed %s write', async kind => {
  const adapter = useApp.getState().adapter!;
  if (kind === 'account') vi.spyOn(adapter, 'save').mockResolvedValue({ ok: false, error: 'Disk full' });
  else Object.assign(adapter, { saveShared: async () => { throw new Error('Shared settings read-only'); } });
  const switchProfile = vi.fn();
  window.czno = { profiles: { switch: switchProfile } } as unknown as NonNullable<typeof window.czno>;
  useApp.getState().updateSettings({ defaultTopN: 17 });
  const result = await openProfile('alt');
  expect(result.ok).toBe(false);
  expect(useApp.getState().save.state).toBe('error');
  expect(switchProfile).not.toHaveBeenCalled();
  expect(useApp.getState().account.settings.defaultTopN).toBe(17);
});

it('retains missing saved-build references through delete, save/reload, Undo and Redo', async () => {
  const f = generateFragments(gd, { count: 1, seed: 92 })[0];
  const st = useApp.getState(); st.addFragments([f]);
  st.saveLoadout('renoa', 'Saved', { [f.slot]: f.id }, 'manual');
  st.deleteFragments([f.id]);
  expect(useApp.getState().account.loadouts[0].slots[f.slot]).toBe(f.id);
  st.undo(); expect(useApp.getState().account.inventory.some(x => x.id === f.id)).toBe(true);
  st.redo(); expect(useApp.getState().account.inventory).toHaveLength(0);
  await st.flush();
  await st.init(st.adapter!);
  expect(useApp.getState().account.loadouts[0].slots[f.slot]).toBe(f.id);
});

it('does not delete the Inventory selection behind a dialog, but still deletes from Inventory', async () => {
  useApp.getState().addFragments(generateFragments(gd, { count: 6, seed: 92 }));
  useApp.getState().updateSettings({ confirmDestructive: false });
  useUi.getState().go('inventory'); render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Select all shown' }));
  fireEvent.click(screen.getByTestId('inv-add'));
  const close = within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' });
  close.focus(); fireEvent.keyDown(close, { key: 'Delete' });
  expect(useApp.getState().account.inventory).toHaveLength(6);
  fireEvent.click(close);
  fireEvent.keyDown(screen.getByTestId('page-inventory'), { key: 'Delete' });
  expect(useApp.getState().account.inventory).toHaveLength(0);
});

it('enables the actual preview for a valid character-settings-only export', async () => {
  useApp.getState().updateCharacter('renoa', { owned: true });
  const st = useApp.getState();
  const text = JSON.stringify(buildExport('profiles', st.account, gd));
  const plan = planImport(gd, emptyAccount(), text, 'settings.json');
  expect(plan.ok).toBe(true); if (!plan.ok) return;
  expect(hasImportChanges(plan.plan, { mode: 'merge', identical: 'skip', importEquipment: false })).toBe(true);
  useUi.getState().go('import'); render(<App />);
  const file = new File([text], 'settings.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => text });
  await act(async () => fireEvent.change(screen.getByTestId('import-file-input'), { target: { files: [file] } }));
  expect(screen.getByTestId('import-apply')).not.toBeDisabled();
  expect(screen.getByTestId('import-preview')).toHaveTextContent('Character settings: 1');
});

it('refuses a file over the import size limit with a friendly message and reads nothing (2026-11-20)', async () => {
  useUi.getState().go('import'); render(<App />);
  const file = new File(['{}'], 'huge.json', { type: 'application/json' });
  Object.defineProperty(file, 'size', { value: 101 * 1024 * 1024 });
  const read = vi.fn(async () => '{}');
  Object.defineProperty(file, 'text', { value: read });
  await act(async () => fireEvent.change(screen.getByTestId('import-file-input'), { target: { files: [file] } }));
  expect(await screen.findByText(/"huge.json" is larger than 100 MB/)).toBeInTheDocument();
  expect(read).not.toHaveBeenCalled();
  expect(screen.queryByTestId('import-apply')).toBeNull();
});

it('recognizes roster and assignment-only plans without enabling a truly empty merge', () => {
  const plan: ImportPlan = { fileName: 'sync', format: 'hub-czn', items: [], messages: [], counts: { total: 0, new: 0, update: 0, identical: 0, unchanged: 0, invalid: 0 } };
  const options = { mode: 'merge' as const, identical: 'skip' as const, importEquipment: false };
  expect(hasImportChanges(plan, options)).toBe(false);
  expect(hasImportChanges({ ...plan, ownedCharacters: ['renoa'] }, options)).toBe(true);
  expect(hasImportChanges({ ...plan, partnerAssignments: { renoa: 'card' } }, options)).toBe(false);
  expect(hasImportChanges({ ...plan, partnerAssignments: { renoa: 'card' } }, { ...options, importEquipment: true })).toBe(true);
});

it('invalidates results for gear, progression, models and locks while ignoring appearance', () => {
  const st = useApp.getState(); st.addFragments(generateFragments(gd, { count: 6, seed: 92 }));
  const key = () => searchInputsKey(gd, useApp.getState().account);
  const before = key(); st.updateSettings({ theme: 'eye-saver' }); expect(key()).toBe(before);
  st.updateCharacter('renoa', { baseStats: { atk: 500, def: 200, hp: 400 } }); expect(key()).not.toBe(before);
  const after = key(); st.updateFragment(st.account.inventory[0]?.id ?? useApp.getState().account.inventory[0].id, { locked: true }); expect(key()).not.toBe(after);
});

it('warns when character-specific teams become stale and clears the warning after another search', async () => {
  const st = useApp.getState(); for (const c of gd.characters) st.updateCharacter(c.id, { owned: true });
  useUi.getState().go('account'); render(<App />);
  await pickSearch(screen.getByTestId('teams-for-select'), 'rossweisse');
  fireEvent.click(screen.getByTestId('teams-for-find'));
  expect(screen.getByTestId('teams-for-result').querySelectorAll('[data-testid="ct-row"]').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button', { name: /^None$/ }));
  expect(screen.getByTestId('teams-for-outdated')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('teams-for-find'));
  expect(screen.queryByTestId('teams-for-outdated')).toBeNull();
  expect(screen.getByTestId('teams-for-result').querySelectorAll('[data-testid="ct-row"], [data-testid="team-pick"]')).toHaveLength(0);
});

it('marks optimizer results stale, removes proof and blocks applying after base stats change', async () => {
  const st = useApp.getState(); st.addFragments(generateFragments(gd, { count: 12, seed: 92, levels: 'max' }));
  st.updateCharacter('haru', { owned: true });
  const cfg = defaultOptimizerConfig(gd, 'haru', gd.profilesByCharacter.haru[0], st.account.settings);
  cfg.setRequirement = { mode: 'any' }; cfg.constraints = []; cfg.timeLimitSec = 1;
  st.setOptimizerConfig('haru', cfg); useUi.getState().go('optimizer', { characterId: 'haru' }); render(<App />);
  fireEvent.click(screen.getByTestId('opt-auto-update'));
  fireEvent.click(screen.getByTestId('opt-run'));
  await screen.findAllByTestId('result-card');
  await act(async () => st.updateCharacter('haru', { baseStats: { atk: 9999, def: 999, hp: 9999 } }));
  await waitFor(() => expect(screen.getByTestId('opt-results-outdated')).toBeInTheDocument());
  expect(screen.queryByText('Proven optimal')).toBeNull();
  expect(screen.getAllByTestId('result-equip')[0]).toBeDisabled();
  fireEvent.click(screen.getAllByTestId('result-more')[0]);
  expect(screen.getAllByTestId('result-save')[0]).toBeDisabled();
});
