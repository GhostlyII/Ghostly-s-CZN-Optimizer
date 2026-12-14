// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { OverlayPage } from '@/ui/overlay/OverlayPage';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
const { listen } = vi.hoisted(() => ({ listen: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen }));

listen.mockResolvedValue(() => {});

it('requests a scan through the overlay command and shows a failed delivery', async () => {
  invoke.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('delivery failed')).mockResolvedValueOnce(undefined);
  render(<OverlayPage />);

  fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
  expect(invoke).toHaveBeenCalledWith('overlay_scan');
  await screen.findByText('Could not start a scan. Try Scan again.');

  fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
  expect(screen.queryByText('Could not start a scan. Try Scan again.')).toBeNull();
  expect(invoke.mock.calls.filter(([command]) => command === 'overlay_scan')).toHaveLength(2);
});

it('clears the failed-scan line when a new overlay update arrives', async () => {
  cleanup();
  let push!: (e: { payload: unknown }) => void;
  listen.mockImplementation(async (_name: string, cb: (e: { payload: unknown }) => void) => ((push = cb), () => {}));
  invoke.mockReset();
  invoke.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('delivery failed'));
  render(<OverlayPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
  await screen.findByText('Could not start a scan. Try Scan again.');
  await act(async () => push({ payload: { state: 'piece', title: 'T', advice: 'upgrade', chance: 0.5, grade: 'A', line: 'Fresh line', change: null, unknownPiece: false } }));
  expect(screen.queryByText('Could not start a scan. Try Scan again.')).toBeNull();
  expect(screen.getByText('Fresh line')).toBeTruthy();
});
