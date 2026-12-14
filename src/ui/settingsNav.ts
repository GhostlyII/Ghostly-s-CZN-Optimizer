import { useUi } from '../state/ui';

export const SETTINGS_TAB_IDS = ['appearance', 'calculation', 'performance', 'backups', 'helpers', 'shortcuts', 'about'] as const;
export type SettingsTabId = (typeof SETTINGS_TAB_IDS)[number];
export const isSettingsTab = (v: unknown): v is SettingsTabId => typeof v === 'string' && (SETTINGS_TAB_IDS as readonly string[]).includes(v);

/** Opens Settings on one tab: a fresh open reads the one-use key; an already-open Settings page hears the event. */
export function openSettingsTab(tab: SettingsTabId): void {
  try {
    sessionStorage.setItem('czno.settingsTabOnce', tab);
  } catch {
    /* Settings then opens on its first tab */
  }
  const wasOpen = useUi.getState().page === 'settings';
  useUi.getState().go('settings');
  if (wasOpen) window.dispatchEvent(new CustomEvent('czno:settings-tab', { detail: tab }));
}
