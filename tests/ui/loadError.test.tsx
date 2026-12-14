// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { LoadErrorScreen } from '@/ui/App';
import { useApp } from '@/state/store';
import { MemoryStorageAdapter } from '@/persistence/adapters';

afterEach(() => {
  cleanup();
  delete (window as { czno?: unknown }).czno;
});

/** The store fails to load first (as at startup), then the desktop API is present for the screen's buttons. */
async function showLoadError(czno?: unknown) {
  delete (window as { czno?: unknown }).czno;
  await useApp.getState().init(new MemoryStorageAdapter('{"schemaVersion":1,"inventory":42}'));
  if (czno) (window as { czno?: unknown }).czno = czno;
  render(<LoadErrorScreen />);
  await screen.findByText('Your saved data could not be opened');
}

it('offers the data, logs and crash-report folders on the recovery screen (2026-11-20)', async () => {
  const openDataFolder = vi.fn(async () => '');
  const openLogsFolder = vi.fn(async () => '');
  const openCrashReports = vi.fn(async () => '');
  await showLoadError({ app: { openDataFolder, openLogsFolder, openCrashReports } });
  await userEvent.click(screen.getByTestId('load-error-data-folder'));
  await userEvent.click(screen.getByTestId('load-error-logs-folder'));
  await userEvent.click(screen.getByTestId('load-error-crash-folder'));
  expect(openDataFolder).toHaveBeenCalledTimes(1);
  expect(openLogsFolder).toHaveBeenCalledTimes(1);
  expect(openCrashReports).toHaveBeenCalledTimes(1);
});

it('leaves the crash-report button out when the desktop app has none, and all folder buttons out of the browser', async () => {
  await showLoadError({ app: { openDataFolder: vi.fn(), openLogsFolder: vi.fn() } });
  expect(screen.getByTestId('load-error-logs-folder')).toBeInTheDocument();
  expect(screen.queryByTestId('load-error-crash-folder')).toBeNull();
  cleanup();
  await showLoadError();
  expect(screen.queryByTestId('load-error-data-folder')).toBeNull();
  expect(screen.queryByTestId('load-error-logs-folder')).toBeNull();
});
