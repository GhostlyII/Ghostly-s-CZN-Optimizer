// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildExport } from '@/domain/io/exportFormat';
import { applyImport, planImport, previewForMode, previewPartnerCount } from '@/domain/io/importer';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { ImportPage } from '@/ui/pages/ImportPage';
import { forgetLastImport } from '@/ui/phase4/undoImport';

const now = new Date().toISOString();
const partner = (id: string, uid: string) => ({ id, partnerId: useApp.getState().gd.partners[0].id, level: 5, ascend: 0, limitBreak: 0, locked: false, notes: '', gameUid: uid, createdAt: now, updatedAt: now });

async function seed() {
  const text = JSON.stringify([
    { slot: 'Shock', set: 'Black Wing', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [['Crit Rate', 2], ['Crit DMG', 4], ['ATK%', 1.3], ['HP', 12]] },
    { slot: 'Shock', set: 'Black Wing', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [['Crit Rate', 2.5], ['Crit DMG', 4], ['ATK%', 1.3], ['HP', 12]] },
  ]);
  const gd = useApp.getState().gd;
  const r = planImport(gd, useApp.getState().account, text, 'seed.json');
  if (!r.ok) throw new Error(r.error);
  await useApp.getState().applyImportPlan(r.plan, { mode: 'merge', identical: 'skip', importEquipment: false });
  act(() => useApp.setState((s) => ({ account: { ...s.account, partners: [partner('p1', 'u1'), partner('p2', 'u2')] } })));
}

describe('full backup re-import in the same profile', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    useUi.setState({ toasts: [], confirmReq: null });
    forgetLastImport();
    await seed();
  });
  afterEach(() => cleanup());

  it('Add / update recognizes every piece and leaves the count unchanged', () => {
    const { gd, account } = useApp.getState();
    expect(account.inventory).toHaveLength(2);
    const res = planImport(gd, account, JSON.stringify(buildExport('backup', account, gd)), 'backup.json');
    if (!res.ok) throw new Error(res.error);
    expect(previewForMode(res.plan, 'merge').counts).toMatchObject({ total: 2, new: 0, unchanged: 2 });
    expect(previewForMode(res.plan, 'restore-backup').counts).toMatchObject({ total: 2, new: 2, unchanged: 0 });
    const out = applyImport(account, res.plan, { mode: 'merge', identical: 'skip', importEquipment: true });
    expect(out.account.inventory).toHaveLength(2);
    expect(out.summary.added).toBe(0);
  });

  it('a changed piece in the backup is updated, not copied', () => {
    const { gd, account } = useApp.getState();
    const env = buildExport('backup', { ...account, inventory: account.inventory.map((f, i) => (i === 0 ? { ...f, notes: 'edited' } : f)) }, gd);
    const res = planImport(gd, account, JSON.stringify(env), 'backup.json');
    if (!res.ok) throw new Error(res.error);
    const out = applyImport(account, res.plan, { mode: 'merge', identical: 'skip', importEquipment: true });
    expect(out.account.inventory).toHaveLength(2);
    expect(out.summary.updated).toBe(1);
  });

  it('the restore preview counts the partners in the backup', () => {
    const { gd, account } = useApp.getState();
    const res = planImport(gd, account, JSON.stringify(buildExport('backup', account, gd)), 'backup.json');
    if (!res.ok) throw new Error(res.error);
    expect(previewPartnerCount(res.plan, 'restore-backup')).toBe(2);
  });

  it('the preview shows the partner count and the already-have count on the page', async () => {
    const { gd, account } = useApp.getState();
    const text = JSON.stringify(buildExport('backup', account, gd));
    render(<ImportPage />);
    const file = new File([text], 'backup.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    await act(async () => fireEvent.drop(screen.getByTestId('import-dropzone'), { dataTransfer: { files: [file] } }));
    const preview = await screen.findByTestId('import-preview');
    expect(within(preview).getByTestId('import-counts')).toHaveTextContent('2 partners');
    await userEvent.click(within(preview).getByText('Add / update fragments'));
    expect(within(preview).getByTestId('import-counts')).toHaveTextContent('0 new, 0 to update, 2 already have');
  });
});

describe('Undo import across page visits', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    useUi.setState({ toasts: [], confirmReq: null });
    forgetLastImport();
  });
  afterEach(() => cleanup());

  const dropAndImport = async () => {
    const text = JSON.stringify([{ slot: 'Shock', set: 'Black Wing', rarity: 'Legendary', level: 5, main: { stat: 'ATK', value: 22 }, subs: [['Crit Rate', 2], ['Crit DMG', 4], ['ATK%', 1.3], ['HP', 12]] }]);
    const file = new File([text], 'dropped.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    await act(async () => fireEvent.drop(screen.getByTestId('import-dropzone'), { dataTransfer: { files: [file] } }));
    await userEvent.click(within(await screen.findByTestId('import-preview')).getByTestId('import-apply'));
    await screen.findByTestId('import-undo');
  };

  it('stays after leaving the page and coming back when nothing changed', async () => {
    const first = render(<ImportPage />);
    await dropAndImport();
    first.unmount();
    render(<ImportPage />);
    expect(screen.getByTestId('import-undo')).toBeTruthy();
  });

  it('goes away when the inventory changed after the import', async () => {
    const first = render(<ImportPage />);
    await dropAndImport();
    first.unmount();
    act(() => useApp.setState((s) => ({ account: { ...s.account, inventory: s.account.inventory.map((f) => ({ ...f, notes: 'edited' })) } })));
    render(<ImportPage />);
    await waitFor(() => expect(screen.queryByTestId('import-undo')).toBeNull());
  });
});
