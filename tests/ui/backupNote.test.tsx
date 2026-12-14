// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { backupSafetyNote } from '@/ui/format';
import { SettingsPage } from '@/ui/pages/SettingsPage';

afterEach(cleanup);

it('says when the newest backup was made and that backups share this drive (2026-11-20)', () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  expect(backupSafetyNote([])).toMatch(/^No backup has been made yet\. Backups are saved on this same drive/);
  const note = backupSafetyNote([{ createdAt: hoursAgo(30) }, { createdAt: hoursAgo(3) }, { createdAt: hoursAgo(80) }]);
  expect(note).toMatch(/^Newest backup: 3 h ago\./);
  expect(note).toMatch(/same drive, so a disk failure would take them too/);
  expect(note).toMatch(/Import \/ Export > Full backup/);
});

it('shows the note on the Settings page, newest first', async () => {
  await useApp.getState().init(new MemoryStorageAdapter());
  await act(async () => {
    await useApp.getState().createBackup('first');
  });
  render(<SettingsPage />);
  await userEvent.click(screen.getByTestId('settings-tab-backups')); // Settings is split into tabs (Phase 4, ST1)
  await waitFor(() => expect(screen.getByTestId('backup-safety-note')).toHaveTextContent(/Newest backup: (just now|\d+s ago)\./));
  expect(screen.getByTestId('backup-safety-note')).toHaveTextContent(/USB drive or a cloud folder/);
});
