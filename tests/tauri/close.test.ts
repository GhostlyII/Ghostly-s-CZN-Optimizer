// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ handlers: new Map<string, (event?: unknown) => void>(), calls: [] as string[], invoke: vi.fn(), dispose: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: mocks.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async (event: string, callback: () => void) => { mocks.handlers.set(event, callback); return () => mocks.handlers.delete(event); } }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({}) }));
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({}) }));
vi.mock('@/scanner/tauri/scan', () => ({ createTauriScan: () => ({ dispose: mocks.dispose }) }));
import { installTauriBridge } from '@/tauri/bridge';
const settle = async () => { for (let n = 0; n < 30; n++) await Promise.resolve(); };
beforeEach(() => {
  mocks.calls.length = 0; mocks.handlers.clear();
  mocks.invoke.mockReset().mockImplementation(async (command: string) => { mocks.calls.push(command); });
  mocks.dispose.mockReset().mockImplementation(async () => { mocks.calls.push('dispose'); });
  installTauriBridge();
});
afterEach(() => { delete window.czno; });
describe('graceful desktop close handshake', () => {
  it('flushes before cleanup, flushes final changes, then acknowledges native close', async () => {
    const unsub = window.czno!.app.onBeforeClose(async () => { mocks.calls.push('flush'); });
    mocks.handlers.get('app:before-close')!(); await settle();
    expect(mocks.calls).toEqual(['flush', 'dispose', 'flush', 'app_close_ready']); unsub();
  });
  it('does not close or clean up while the save is pending, even after another close request', async () => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const unsub = window.czno!.app.onBeforeClose(() => pending);
    mocks.handlers.get('app:before-close')!(); mocks.handlers.get('app:before-close')!(); await settle();
    expect(mocks.calls).toEqual([]);
    release(); await settle();
    expect(mocks.calls).toEqual(['dispose', 'app_close_ready']); unsub();
  });
  it('cancels close on save failure and permits a later successful retry', async () => {
    const flush = vi.fn().mockRejectedValueOnce(new Error('Shared save failed')).mockResolvedValue(undefined);
    const error = vi.fn(); window.addEventListener('czno:close-error', error);
    const unsub = window.czno!.app.onBeforeClose(flush);
    mocks.handlers.get('app:before-close')!(); await settle();
    expect(mocks.calls).toEqual(['app_cancel_close']); expect(error).toHaveBeenCalledTimes(1);
    mocks.calls.length = 0;
    mocks.handlers.get('app:before-close')!(); await settle();
    expect(mocks.calls).toEqual(['dispose', 'app_close_ready']);
    unsub(); window.removeEventListener('czno:close-error', error);
  });
  it('keeps the app open when native helper cleanup fails', async () => {
    mocks.invoke.mockImplementation(async (command: string) => { mocks.calls.push(command); if (command === 'app_close_ready') throw new Error('Sync still stopping'); });
    const unsub = window.czno!.app.onBeforeClose(async () => {});
    mocks.handlers.get('app:before-close')!(); await settle();
    expect(mocks.calls).toEqual(['dispose', 'app_close_ready', 'app_cancel_close']); unsub();
  });
  it('routes Exit through the window-close request instead of bypassing the handshake', async () => {
    await window.czno!.app.requestClose!(); expect(mocks.calls).toEqual(['app_request_close']);
  });
});
