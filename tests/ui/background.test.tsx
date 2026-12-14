// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AppBackground, AppearanceSettings } from '@/ui/components/Appearance';
import { useApp } from '@/state/store';
import { emptyAccount } from '@/persistence/schema';
import { bundledGameData } from '@/domain/gameData';

afterEach(() => { cleanup(); delete window.czno; });

it('updates the mounted background immediately when picking, replacing and removing a picture', async () => {
  const one = 'data:image/png;base64,b25l';
  const two = 'data:image/png;base64,dHdv';
  const pick = vi.fn().mockResolvedValueOnce({ canceled: false, files: [{ dataUrl: one }] }).mockResolvedValueOnce({ canceled: false, files: [{ dataUrl: two }] });
  window.czno = { files: { openImages: pick }, background: { get: vi.fn().mockResolvedValue(null), set: vi.fn().mockResolvedValue({ ok: true }), remove: vi.fn().mockResolvedValue({ ok: true }) } } as unknown as NonNullable<Window['czno']>;
  useApp.setState({ account: emptyAccount(), gd: bundledGameData() });
  render(<><AppBackground /><AppearanceSettings /></>);
  await userEvent.click(screen.getByText('My picture'));
  await waitFor(() => expect(screen.getByTestId('app-background').querySelector('.app-bg-img')?.getAttribute('style')).toContain(one));
  // Both consumers remain mounted; replacing must update the existing AppBackground subscriber.
  await userEvent.click(screen.getByRole('button', { name: 'Choose another' }));
  await waitFor(() => expect(screen.getByTestId('app-background').querySelector('.app-bg-img')?.getAttribute('style')).toContain(two));
  await userEvent.click(screen.getByRole('button', { name: /^Remove$/ }));
  await waitFor(() => expect(screen.queryByTestId('app-background')).not.toBeInTheDocument());
});
