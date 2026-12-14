import { ShieldAlert } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { gameElevation, refreshGameElevation, subscribeGameElevation } from '../../state/helperPause';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';

/** Shown as the tooltip of every button that clicks into the game while this copy is not running as administrator. */
export const ADMIN_TIP = 'The game runs as administrator, so this needs the app as administrator too: use the Restart as administrator button next to it.';

/**
 * Buttons that click into the game are greyed out only when this copy is not running as administrator and the game is (the owner, 2026-11-23: there is
 * no reason to press them when a restart is needed anyway). "Unknown" from Windows counts as administrator, as the runs themselves treat it.
 * The game is known once a run has picked its window this session; it is then looked at again (read only) every few seconds. Game not known,
 * or not administrator: nothing is blocked, and a run that meets a blocked click still stops with its own message.
 */
export function useNeedsAdmin(): boolean {
  const info = useApp((s) => s.appInfo);
  const game = useSyncExternalStore(subscribeGameElevation, gameElevation);
  const appKnownNotAdmin = !!window.czno && info !== null && info.elevated === false;
  useEffect(() => {
    const api = window.czno?.scan;
    if (!api || !appKnownNotAdmin) return;
    void refreshGameElevation(api);
    const t = setInterval(() => void refreshGameElevation(api), 8000);
    return () => clearInterval(t);
  }, [appKnownNotAdmin]);
  return appKnownNotAdmin && game !== null && game !== 'no';
}

export function useRestartAsAdmin(): () => Promise<void> {
  const toast = useUi((s) => s.toast);
  const confirm = useUi((s) => s.confirm);
  return async () => {
    const ok = await confirm({
      title: 'Restart as administrator?',
      body: 'Windows only lets an app click into a game that runs as administrator if the app does too. Ghostly’s CZN Optimizer saves your data, closes, and Windows asks for permission to start it again as administrator. Your progress is kept.',
      confirmLabel: 'Restart',
    });
    if (!ok) return;
    await useApp.getState().flush();
    const res = await window.czno?.scan.restartAsAdmin();
    if (res && !res.ok) toast(res.error, 'error');
  };
}

/** One Restart as administrator button for a group of greyed-out buttons; renders nothing when this copy is already administrator. */
export function RestartAdminButton(props: { testId?: string }) {
  const needs = useNeedsAdmin();
  const restart = useRestartAsAdmin();
  if (!needs) return null;
  return (
    <button className="btn sm" onClick={() => void restart()} title="Windows only lets an app click into a game that runs as administrator if the app does too." data-testid={props.testId ?? 'restart-admin'}>
      <ShieldAlert size={13} /> Restart as administrator
    </button>
  );
}
