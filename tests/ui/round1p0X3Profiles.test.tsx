// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useApp } from '@/state/store';
import { profileFacePath } from '@/ui/phase4/profileMeta';
import { ProfilesPage } from '@/ui/pages/ProfilesPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('uses the theme accent for profile tiles and picture rings while retaining the Open status', async () => {
  const { gd } = useApp.getState();
  const face = gd.characters.find((c) => profileFacePath(gd, { kind: 'character', id: c.id }))!;
  const meta = { createdAt: null, savedAt: null };
  vi.stubGlobal('czno', {
    profiles: {
      list: async () => ({
        active: 'main',
        profiles: [
          { ...meta, id: 'main', name: 'Main' },
          { ...meta, id: 'p1', name: 'Alt', picture: { kind: 'character', id: face.id } },
        ],
      }),
    },
  });
  render(<ProfilesPage />);
  const main = await screen.findByTestId('profile-colour-main');
  expect(main.style.background).toBe('var(--accent)');
  expect(main.style.color).toBe('var(--on-accent, #fff)');
  expect(screen.getByTestId('active-summary').querySelector<HTMLElement>('.profile-colour')?.style.background).toBe('var(--accent)');
  const picture = screen.getByTestId('profile-colour-p1');
  expect(picture).toHaveClass('has-face');
  expect(picture.querySelector('img')).not.toBeNull();
  expect(picture.style.getPropertyValue('--profile-ring')).toBe('');
  expect(within(screen.getByTestId('profile-main')).getByText('Open')).toHaveClass('ok');
});
