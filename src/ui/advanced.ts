import { useApp } from '../state/store';

/**
 * "Show advanced details" (5.0.135, new-user comfort round): when off, expert-only lines (search counts, extra stat layers, the
 * Optimizer's proof text, inventory view options) are folded away; nothing is removed. People who used the app before 5.0.135 start
 * with it on (App.tsx stamps the setting once at start-up), new players start with it off. A profile not stamped yet counts as on
 * when it has fragments.
 */
export function useAdvanced(): boolean {
  return useApp((s) => s.account.settings.showAdvancedDetails ?? s.account.inventory.length > 0);
}
