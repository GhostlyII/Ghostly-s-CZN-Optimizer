import { useApp } from '../state/store';

/** The Chaos world the relic suggestions use (5.0.136): 'newest' (follows a new world), 'all', or a Chaos world id. One choice for every screen and profile. */
export function useRelicChaos(): string {
  return useApp((s) => s.account.settings.relicChaos ?? 'newest');
}

/** 5.0.138: the shared "Count Weakness Attacks" switch of the suggested relics (default off). */
export function useRelicCountWeakness(): boolean {
  return useApp((s) => s.account.settings.relicCountWeakness ?? false);
}

export function setRelicCountWeakness(v: boolean): void {
  useApp.getState().updateSettings({ relicCountWeakness: v });
}

export function setRelicChaos(v: string): void {
  useApp.getState().updateSettings({ relicChaos: v });
}
