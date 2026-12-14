// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { OverlayLinesPage } from '@/ui/overlay/OverlayLinesPage';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
const { listen } = vi.hoisted(() => ({ listen: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen }));

afterEach(cleanup);

it('shows text only on rows with a range, placed at the reference line heights', async () => {
  let push!: (e: { payload: unknown }) => void;
  listen.mockImplementation(async (_name: string, cb: (e: { payload: unknown }) => void) => ((push = cb), () => {}));
  invoke.mockResolvedValue(null);
  render(<OverlayLinesPage />);
  for (let i = 0; i < 4; i++) expect(screen.getByTestId(`overlay-lines-row-${i}`).textContent).toBe('');
  await act(async () => push({ payload: { ranges: ['→ 11–14', null, '→ 11.9–13.5%', null] } }));
  expect(screen.getByTestId('overlay-lines-row-0').textContent).toBe('→ 11–14');
  expect(screen.getByTestId('overlay-lines-row-1').textContent).toBe('');
  expect(screen.getByTestId('overlay-lines-row-2').textContent).toBe('→ 11.9–13.5%');
  expect(screen.getByTestId('overlay-lines-row-3').textContent).toBe('');
  expect(invoke).toHaveBeenCalledWith('overlay_lines_state');
  expect(listen.mock.calls[0][0]).toBe('overlay-lines:update');
  // Row 0 is at the top of the window, row 3 at (702 - 475) / 289 of its height.
  expect(screen.getByTestId('overlay-lines-row-0').style.top).toBe('0%');
  expect(parseFloat(screen.getByTestId('overlay-lines-row-3').style.top)).toBeCloseTo((227 / 289) * 100, 3);
});

it('starts from the state the window already holds', async () => {
  listen.mockResolvedValue(() => {});
  invoke.mockResolvedValue({ ranges: [null, '→ 3.0–3.8%', null, null] });
  render(<OverlayLinesPage />);
  expect((await screen.findByText('→ 3.0–3.8%')).closest('[data-testid="overlay-lines-row-1"]')).toBeTruthy();
});
