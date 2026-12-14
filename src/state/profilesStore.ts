import { useEffect } from 'react';
import { create } from 'zustand';
import type { ProfileList } from '../shared/czno-api';

/** The profile id used where the app runs without profiles (browser, tests). */
export const NO_PROFILES_ID = 'default';

interface ProfilesState {
  /** The profile list from the desktop app (null until loaded, and in the browser). */
  list: ProfileList | null;
  loaded: boolean;
}

/** One shared profile list: the status bar, the Profiles page and quick search all read it, so a change shows everywhere at once. */
export const useProfilesStore = create<ProfilesState>(() => ({ list: null, loaded: false }));

let loading = false;
let again = false;
/** Loads the profile list again; call after create / rename / delete / open / picture changes. */
export function refreshProfiles(): void {
  const api = typeof window !== 'undefined' ? window.czno?.profiles : undefined;
  if (!api) {
    useProfilesStore.setState({ list: null, loaded: true });
    return;
  }
  if (loading) {
    again = true; // a change came in while loading: load once more so the newer list wins
    return;
  }
  loading = true;
  void api
    .list()
    .then((list) => useProfilesStore.setState({ list, loaded: true }))
    .catch(() => useProfilesStore.setState({ list: null, loaded: true }))
    .finally(() => {
      loading = false;
      if (again) {
        again = false;
        refreshProfiles();
      }
    });
}

/** Subscribes to the shared list (loading it again when a component mounts) and gives the refresh function. */
export function useSharedProfiles(): [ProfileList | null, () => void] {
  const list = useProfilesStore((s) => s.list);
  useEffect(() => {
    refreshProfiles();
  }, []);
  return [list, refreshProfiles];
}

/** The open profile's id: NO_PROFILES_ID without the desktop profiles, null while the list is still loading. */
export function useActiveProfileId(): string | null {
  const [list] = useSharedProfiles();
  const loaded = useProfilesStore((s) => s.loaded);
  if (typeof window !== 'undefined' && !window.czno?.profiles) return NO_PROFILES_ID;
  return loaded ? list?.active ?? null : null;
}

/** Sets the open profile's picture to a character's face (the same call the Profiles page makes). Null result = done; otherwise the error text. */
export async function setActiveProfileCharacterPicture(characterId: string): Promise<string | null> {
  const api = typeof window !== 'undefined' ? window.czno?.profiles : undefined;
  if (!api) return 'Profiles need the desktop app.';
  try {
    const active = (await api.list()).active;
    const res = await api.setPicture(active, { kind: 'character', id: characterId });
    if (!res.ok) return res.error;
    refreshProfiles();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Tests only. */
export function resetProfilesStore(): void {
  loading = false;
  again = false;
  useProfilesStore.setState({ list: null, loaded: false });
}
