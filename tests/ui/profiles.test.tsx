// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfilesPage } from '@/ui/pages/ProfilesPage';
import { useUi } from '@/state/ui';

const initialUi = useUi.getState();
afterEach(() => {
  cleanup();
  delete (window as { czno?: unknown }).czno;
  useUi.setState(initialUi, true);
});

function fakeProfiles() {
  const state = { active: 'main', profiles: [{ id: 'main', name: 'Main', createdAt: null, savedAt: null }] as { id: string; name: string; createdAt: string | null; savedAt: string | null }[] };
  const api = {
    list: vi.fn(async () => JSON.parse(JSON.stringify(state))),
    create: vi.fn(async (name: string) => {
      const id = `p${state.profiles.length}`;
      state.profiles.push({ id, name: name.trim(), createdAt: 'now', savedAt: null });
      return { ok: true as const, id };
    }),
    rename: vi.fn(async () => ({ ok: true as const })),
    switch: vi.fn(async () => ({ ok: true as const })),
    remove: vi.fn(async (id: string) => {
      state.profiles = state.profiles.filter((p) => p.id !== id);
      return { ok: true as const };
    }),
  };
  (window as { czno?: unknown }).czno = { profiles: api };
  return { api, state };
}

describe('Profiles page (one profile per game account)', () => {
  it('says profiles need the desktop app in the browser', () => {
    render(<ProfilesPage />);
    expect(screen.getByText('Profiles need the desktop app.')).toBeTruthy();
  });

  it('starts with one profile, adds an account by name, and offers to open it', async () => {
    const { api } = fakeProfiles();
    const confirm = vi.fn(async () => false);
    useUi.setState({ confirm });
    render(<ProfilesPage />);
    await screen.findByTestId('profile-main');
    expect(screen.getByText('Open')).toBeTruthy();
    // The open profile has no Open or Delete button.
    expect(screen.queryByTestId('profile-open-main')).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId('profile-add')));
    fireEvent.change(screen.getByTestId('profile-name'), { target: { value: '  Alt  ' } });
    await act(async () => fireEvent.click(screen.getByTestId('profile-name-save')));
    expect(api.create).toHaveBeenCalledWith('  Alt  ');
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Open "Alt" now?' }));
    expect(api.switch).not.toHaveBeenCalled();
    await screen.findByTestId('profile-p1');
    expect(screen.getByTestId('profile-open-p1')).toBeTruthy();
  });

  it('deletes another profile only after typing its name', async () => {
    const { api, state } = fakeProfiles();
    state.profiles.push({ id: 'p1', name: 'Alt', createdAt: 'now', savedAt: null });
    const confirm = vi.fn(async () => true);
    useUi.setState({ confirm });
    render(<ProfilesPage />);
    await screen.findByTestId('profile-p1');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Delete/ })));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ typeToConfirm: 'Alt', danger: true }));
    expect(api.remove).toHaveBeenCalledWith('p1');
    await waitFor(() => expect(screen.queryByTestId('profile-p1')).toBeNull());
  });
});
