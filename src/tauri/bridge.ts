import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import type { CznoApi, ScanResult } from '../shared/czno-api';
import { createTauriScan } from '../scanner/tauri/scan';
import { useUi, type PageId } from '../state/ui';

/** Handed to the copy started by "Restart as administrator": the page, and the app's own saved
 * progress in localStorage (Equip in game to reopen, scans), which the old copy may not have written to
 * disk before it closed. */
interface Resume { ui?: { page: PageId; characterId: string | null }; storage?: Record<string, string> }
function resumeSnapshot(): string {
  const storage: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith('czno.')) storage[key] = localStorage.getItem(key) ?? '';
    }
  } catch { /* nothing to carry over */ }
  const { page, characterId } = useUi.getState();
  return JSON.stringify({ ui: { page, characterId }, storage } satisfies Resume);
}

/** In the restarted copy, before the app's code loads: put the saved progress back. Returns the page to reopen. */
export async function takeRestartResume(): Promise<Resume['ui'] | null> {
  try {
    const text = await invoke<string | null>('app_take_resume');
    if (!text) return null;
    const resume = JSON.parse(text) as Resume;
    for (const [key, value] of Object.entries(resume.storage ?? {})) if (key.startsWith('czno.')) localStorage.setItem(key, value);
    return resume.ui ?? null;
  } catch {
    return null;
  }
}

export function installTauriBridge(): boolean {
  if (!isTauri()) return false;
  const store = <T>(action: string, payload?: object): Promise<T> => invoke('storage_request', { action, payload });
  const desk = <T>(action: string, payload?: object): Promise<T> => invoke('desktop_request', { action, payload });
  const result = async <T>(work: () => Promise<T>): Promise<T | { ok: false; error: string }> => {
    try { return await work(); } catch (error) { return { ok: false, error: String(error) }; }
  };
  const desktop = {
    ownWindowHandles: () => invoke<string[]>('app_own_windows'),
    focusApp: () => invoke<void>('app_focus'),
    restartAsAdmin: async (): Promise<ScanResult<void>> => {
      await scan.dispose();
      try { await invoke('app_restart_admin', { resume: resumeSnapshot() }); return { ok: true, result: undefined }; }
      catch (error) {
        // Declining UAC must not leave the app's reader permanently disposed.
        scan = createTauriScan(invoke, desktop); api.scan = scan;
        return { ok: false, error: String(error) };
      }
    },
  };
  let scan = createTauriScan(invoke, desktop);
  const api: CznoApi = {
    accountSync: { request: (action, payload) => invoke('account_sync_request', { action, payload }) },
    isElectron: false, runtime: 'tauri', scan,
    profiles: {
      list: () => store('profiles.list'),
      create: name => store('profiles.create', { name }),
      rename: (id, name) => store('profiles.rename', { id, name }),
      setPicture: (id, picture) => store('profiles.setPicture', { id, picture }),
      switch: id => store('profiles.switch', { id }),
      remove: id => store('profiles.delete', { id }),
    },
    storage: {
      load: () => store('load'), save: text => store('save', { text }), preserveUnreadable: () => store('preserve'),
      loadShared: () => store('shared.load'), saveShared: text => store('shared.save', { text }),
    },
    backups: {
      list: () => store('backups.list'),
      create: (kind, label, text) => store('backups.create', { kind, label, text }),
      read: id => store('backups.read', { id }), remove: id => store('backups.remove', { id }),
      openFolder: () => desk('backups.openFolder'),
    },
    files: {
      saveText: (defaultName, text) => desk('files.saveText', { defaultName, text }),
      savePng: async (defaultName, dataUrl) => { try { return await desk('files.savePng', { defaultName, dataUrl }); } catch (error) { return { canceled: true, error: String(error) }; } },
      openText: async (start?: 'snapshots') => { try { return await desk('files.openText', { start }); } catch (error) { return { canceled: false, error: String(error) }; } },
      openImages: multi => desk('files.openImages', { multi }),
    },
    background: {
      get: () => desk('background.get'), set: dataUrl => result(() => desk<{ ok: boolean; error?: string }>('background.set', { dataUrl })),
      remove: () => desk('background.remove'),
    },
    portraits: {
      list: () => desk('portraits.list'),
      set: (characterId, dataUrl) => result(() => desk<{ ok: boolean; error?: string }>('portraits.set', { characterId, dataUrl })),
      remove: characterId => desk('portraits.remove', { characterId }),
    },
    app: {
      info: () => invoke('app_info'), openDataFolder: () => desk('app.openDataFolder'),
      log: (entry, pngDataUrl) => result(() => desk<{ ok: true; picture: string | null }>('app.log', { entry, pngDataUrl })),
      openLogsFolder: () => desk('app.openLogsFolder'), openSnapshotsFolder: () => desk('app.openSnapshotsFolder'), openDocs: () => desk('app.openDocs'),
      diagnostics: () => desk<string>('app.diagnostics'),
      crashReport: text => result(() => desk<{ ok: true; name: string; path: string }>('app.crashReport', { text })),
      openCrashReports: () => desk('app.openCrashReports'),
      openExternal: url => desk('app.openExternal', { url }),
      updateCheck: (channel) => invoke('update_check', { channel }),
      updateInstall: (channel) => invoke('update_install', { channel }),
      requestClose: () => invoke<void>('app_request_close'),
      cancelClose: () => invoke<void>('app_cancel_close'),
      onBeforeClose: callback => {
        let active = true;
        let running = false;
        const error = (message: string) => window.dispatchEvent(new CustomEvent('czno:close-error', { detail: message }));
        const subscriptions = [
          listen('app:before-close', () => {
            if (!active || running) return;
            running = true;
            let disposed = false;
            // Save acknowledgement comes first. Native cleanup cannot exit before this resolves.
            void Promise.resolve().then(callback).then(async () => { disposed = true; await scan.dispose(); }).then(callback).then(() => invoke('app_close_ready'))
              .catch(async reason => {
                if (disposed) { scan = createTauriScan(invoke, desktop); api.scan = scan; }
                await invoke('app_cancel_close').catch(() => undefined);
                if (active) error(reason instanceof Error ? reason.message : String(reason));
              }).finally(() => { running = false; });
          }),
          listen<string>('app:close-error', event => { if (active) error(event.payload); }),
        ];
        return () => { active = false; subscriptions.forEach(subscription => { void subscription.then(unlisten => unlisten()); }); };
      },
      closeReady: () => { void invoke('app_close_ready'); },
      // After the change the window is always shown again (restore, show, focus): turning it on or off must never leave the window hidden.
      setAlwaysOnTop: async on => { await getCurrentWindow().setAlwaysOnTop(on); await invoke('app_focus').catch(() => undefined); },
      resetWindowSize: () => desk('app.resetWindowSize'),
      setZoom: factor => { void getCurrentWebview().setZoom(Math.min(2, Math.max(0.5, factor))); },
      smokeReport: report => { void invoke('spike_report', { report }); },
    },
  };
  window.czno = api;
  return true;
}
