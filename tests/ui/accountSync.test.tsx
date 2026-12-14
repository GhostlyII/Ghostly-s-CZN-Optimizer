// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AccountSyncPanel } from '@/ui/components/AccountSync';
import { useUi } from '@/state/ui';
import { useApp } from '@/state/store';

afterEach(() => { cleanup(); delete window.czno; });

it('requires explicit disclosure acceptance before requesting certificate trust', async () => {
  const request = vi.fn(async (action: string) => action === 'status' ? { engine: true, trusted: false, thumbprint: 'ABC123', running: false } : { ok: true });
  window.czno = { accountSync: { request } } as unknown as NonNullable<Window['czno']>;
  render(<AccountSyncPanel onSnapshot={vi.fn()} />);
  await userEvent.click(screen.getByTestId('sync-disclaimer'));
  expect(screen.getByTestId('sync-disclosure')).toHaveTextContent('certmgr.msc');
  expect(screen.getByTestId('sync-disclosure')).toHaveTextContent('certlm.msc');
  await waitFor(() => expect(screen.getByTestId('sync-thumbprint')).toHaveTextContent('ABC123'));
  expect(screen.getByTestId('sync-trust')).toBeDisabled();
  expect(request.mock.calls.some(([action]) => action === 'trust')).toBe(false);
  await userEvent.click(screen.getByTestId('sync-accept'));
  await userEvent.click(screen.getByTestId('sync-trust'));
  // First use asks for consent (ui/helperConsent.ts): a "Very high" risk warning that needs "I consent".
  await waitFor(() => expect(useUi.getState().confirmReq?.typeToConfirm).toBe('I consent'));
  expect(useUi.getState().confirmReq?.body).toMatch(/Risk: Very high/);
  expect(request.mock.calls.some(([action]) => action === 'trust')).toBe(false);
  act(() => useUi.getState().confirmReq!.resolve(true));
  await waitFor(() => expect(request).toHaveBeenCalledWith('trust', { accepted: true }));
  expect(useApp.getState().account.settings.helperConsents.sync).toBeTruthy();
});

it('does not allow Start sync before the app runs as administrator, and says why (2026-11-20)', async () => {
  const request = vi.fn(async (action: string) => action === 'status' ? { engine: true, trusted: false, consented: true, thumbprint: 'ABC123', running: false, routingPresent: false } : { ok: true });
  window.czno = { accountSync: { request } } as unknown as NonNullable<Window['czno']>;
  useApp.setState({ appInfo: { elevated: false } as never });
  render(<AccountSyncPanel onSnapshot={vi.fn()} />);
  await waitFor(() => expect(screen.getByTestId('sync-admin-hint')).toHaveTextContent('Restart as administrator'));
  expect(screen.getByTestId('sync-start')).toBeDisabled();
  expect(request.mock.calls.some(([a]) => a === 'start' || a === 'trust')).toBe(false);
  // Running as administrator: no hint, Start is available.
  cleanup();
  useApp.setState({ appInfo: { elevated: true } as never });
  render(<AccountSyncPanel onSnapshot={vi.fn()} />);
  // Running as administrator, the server must still be chosen first (5.0.135).
  useApp.getState().updateSettings({ syncRegion: undefined });
  await waitFor(() => expect(screen.getByTestId('sync-start')).toBeDisabled());
  await userEvent.selectOptions(screen.getByTestId('sync-region'), 'global');
  await waitFor(() => expect(screen.getByTestId('sync-start')).toBeEnabled());
  expect(screen.queryByTestId('sync-admin-hint')).toBeNull();
  useApp.setState({ appInfo: null });
});

it('says so when the certificate is removed but the redirect stays because this copy is not an administrator (2026-11-20)', async () => {
  const request = vi.fn(async (action: string) => {
    if (action === 'status') return { engine: true, trusted: false, consented: true, thumbprint: 'ABC123', running: false, routingPresent: true };
    if (action === 'stop') return { ok: true, routing: 'needs-admin: Access to the path is denied.' };
    return { ok: true };
  });
  window.czno = { accountSync: { request } } as unknown as NonNullable<Window['czno']>;
  useUi.setState({ toasts: [] });
  render(<AccountSyncPanel onSnapshot={vi.fn()} />);
  await userEvent.click(await screen.findByTestId('sync-stop'));
  await waitFor(() => expect(useUi.getState().toasts.some((t) => /certificate was removed, but the game-server redirect is still in place/.test(t.text))).toBe(true));
});

it('says how many sync copies are kept and that they hold the account id (2026-11-20)', async () => {
  const request = vi.fn(async (action: string) => (action === 'status' ? { engine: true, trusted: false, consented: true, thumbprint: 'ABC123', running: false, snapshotCopies: 4 } : { ok: true }));
  window.czno = { accountSync: { request }, app: { openSnapshotsFolder: vi.fn() } } as unknown as NonNullable<Window['czno']>;
  render(<AccountSyncPanel onSnapshot={vi.fn()} />);
  await waitFor(() => expect(screen.getByTestId('sync-snapshot-note')).toHaveTextContent(/4 copies saved\. The 10 latest game sync copies are kept here\..*contain your game account ID/));
});

it('does not pass incomplete or failed captures to the importer', async () => {
  const onSnapshot = vi.fn();
  const request = vi.fn(async () => ({ engine: true, trusted: true, running: true, capture: { complete: false, pieces: 3, characters: 0, error: null } }));
  window.czno = { accountSync: { request } } as unknown as NonNullable<Window['czno']>;
  render(<AccountSyncPanel onSnapshot={onSnapshot} />);
  await waitFor(() => expect(screen.getByTestId('account-sync')).toHaveTextContent('3 fragments'));
  expect(screen.getByTestId('sync-preview')).toBeDisabled();
  expect(onSnapshot).not.toHaveBeenCalled();
});

it('shows a complete stopped snapshot only after account confirmation', async () => {
  const onSnapshot = vi.fn();
  const confirm = vi.fn().mockResolvedValue(false);
  useUi.setState({ confirm });
  const request = vi.fn(async (action: string) => action === 'status'
    ? { engine: true, trusted: true, running: false, capture: { complete: true, error: null } }
    : { text: '{"inventory":{}}', account: '123', region: 'global' });
  window.czno = { accountSync: { request } } as unknown as NonNullable<Window['czno']>;
  render(<AccountSyncPanel onSnapshot={onSnapshot} />);
  await waitFor(() => expect(screen.getByTestId('sync-preview')).toBeEnabled());
  await userEvent.click(screen.getByTestId('sync-preview'));
  await waitFor(() => expect(confirm).toHaveBeenCalled());
  expect(onSnapshot).not.toHaveBeenCalled();
  confirm.mockResolvedValue(true);
  await userEvent.click(screen.getByTestId('sync-preview'));
  await waitFor(() => expect(onSnapshot).toHaveBeenCalledWith('{"inventory":{}}', 'Game sync (global)', { account: '123', region: 'global' }));
});

it('force-ends stuck sync processes after a confirmation, and reports what it did', async () => {
  const request = vi.fn(async (action: string) =>
    action === 'status' ? { engine: true, trusted: false, thumbprint: 'ABC123', running: false } : action === 'forceend' ? { ok: true, ended: 2, routing: 'removed', certificateTrusted: false } : { ok: true },
  );
  window.czno = { accountSync: { request } } as unknown as NonNullable<Window['czno']>;
  const confirm = vi.fn().mockResolvedValue(false);
  useUi.setState({ confirm });
  render(<AccountSyncPanel onSnapshot={vi.fn()} />);
  await userEvent.click(await screen.findByTestId('sync-force-end'));
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Force end sync?', danger: true })));
  // Cancelled: nothing is ended.
  expect(request.mock.calls.some(([a]) => a === 'forceend')).toBe(false);
  confirm.mockResolvedValue(true);
  await userEvent.click(screen.getByTestId('sync-force-end'));
  await waitFor(() => expect(request).toHaveBeenCalledWith('forceend'));
  await waitFor(() => expect(useUi.getState().toasts.at(-1)?.text).toMatch(/2 sync processes ended/));
});

it('offers Update sync component for an engine installed from an older manifest (2026-10-29)', async () => {
  const request = vi.fn(async (action: string) => action === 'status' ? { engine: false, outdatedEngine: true, trusted: true, thumbprint: 'ABC123', running: false } : { ok: true });
  window.czno = { accountSync: { request } } as unknown as NonNullable<Window['czno']>;
  render(<AccountSyncPanel onSnapshot={vi.fn()} />);
  await waitFor(() => expect(screen.getByTestId('sync-install')).toHaveTextContent('Update sync component'));
  expect(screen.getByTestId('sync-install')).toBeEnabled();
  expect(screen.getByTestId('account-sync')).toHaveTextContent('security update');
  await userEvent.click(screen.getByTestId('sync-install'));
  await waitFor(() => expect(request).toHaveBeenCalledWith('install'));
});
