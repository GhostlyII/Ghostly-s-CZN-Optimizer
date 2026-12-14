import { invoke } from '@tauri-apps/api/core';
import { useApp } from '../state/store';
import { OptimizerClient } from '../domain/optimizer/client';
import { generateFragments } from '../domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions } from '../domain/optimizer/prepare';
import { runSearch } from '../domain/optimizer/search';
import { SLOT_IDS } from '../domain/types';

/** Explicit opt-in harness; runs only on a separate feasibility data directory. */
export async function runTauriFeasibility(): Promise<void> {
  const checks: { name: string; ok: boolean; detail: unknown }[] = [];
  async function check(name: string, fn: () => unknown | Promise<unknown>) {
    try { checks.push({ name, ok: true, detail: await fn() }); }
    catch (e) { checks.push({ name, ok: false, detail: String(e) }); }
  }
  const start = performance.now();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { unsub(); reject(new Error('Account initialization timed out')); }, 30000);
    const ready = () => {
      if (useApp.getState().status !== 'loading') { clearTimeout(timer); unsub(); resolve(); }
    };
    const unsub = useApp.subscribe(ready);
    ready();
  });
  const s = useApp.getState();
  await check('isolated native account', async () => {
    if (s.status !== 'ready' || s.adapter?.kind !== 'tauri') throw new Error(`status=${s.status}, storage=${s.adapter?.kind}`);
    const info = await window.czno!.app.info();
    return { inventory: s.account.inventory.length, characters: Object.keys(s.account.characters).length, info };
  });
  await check('no Node globals', () => {
    const leaks = ['require','process','module','Buffer'].filter(k => typeof (globalThis as Record<string,unknown>)[k] !== 'undefined');
    if (leaks.length) throw new Error(leaks.join(','));
    return 'No Node runtime or globals in WebView';
  });
  await check('Rust storage round trip', async () => {
    await useApp.getState().flush();
    const text = JSON.stringify(s.account);
    const saved = await window.czno!.storage.save(text);
    if (!saved.ok) throw new Error(saved.error);
    const read = await window.czno!.storage.load();
    if (!read.ok || read.json !== text) throw new Error('Native save/load mismatch');
    const backup = await window.czno!.backups.create('manual', 'Step 1 native storage proof', text);
    if (!backup.ok) throw new Error(backup.error);
    return { saved, backup, path: read.path };
  });
  await check('game artwork local decode', async () => {
    const paths = [s.gd.assets.characters.renoa?.portrait, s.gd.assets.partners.kiara?.portrait, s.gd.assets.sets['black-wing']?.pieces.shock];
    for (const path of paths) {
      const img = new Image(); img.src = `game/${path}`; await img.decode();
      if (!img.naturalWidth) throw new Error(`Failed artwork ${path}`);
    }
    return paths;
  });
  // Tiny deterministic search proves worker execution and parity without a long account search.
  await check('optimizer module workers and parity', async () => {
    const inventory = SLOT_IDS.flatMap((slot,i) => generateFragments(s.gd, { count: 8, seed:1298+i, slots:[slot], levels:'max', sets:['black-wing'] }));
    const cfg = defaultOptimizerConfig(s.gd, 'renoa', s.gd.profilesByCharacter.renoa[0]);
    cfg.pool = defaultPoolOptions(); cfg.constraints = []; cfg.setRequirement = { mode: 'any' };
    cfg.topN = 3; cfg.timeLimitSec = 20;
    const pool = buildCandidatePool(inventory,'renoa',cfg.pool);
    const req = buildSearchRequest(s.gd,'renoa',undefined,s.account.settings,cfg,pool,'tauri-spike');
    const inline = runSearch(req);
    const client = new OptimizerClient();
    try {
      const worker = await client.run(req).promise;
      const parallel = await client.runParallel({ ...req, requestId:'tauri-parallel' },2).promise;
      const compare = (r: typeof worker) => {
        if (!r.results.length || r.results.length !== inline.results.length || r.results.some((x,i)=>Math.abs(x.score-inline.results[i].score)>1e-7)) throw new Error('Worker / inline score mismatch');
      };
      compare(worker); compare(parallel);
      // Private fields are inspected only by this harness: distinguish native workers from inline fallback.
      const internal = client as unknown as { worker: Worker | null; workerFailed: boolean; pool: Worker[] };
      if (!internal.worker || internal.workerFailed || internal.pool.length < 2) throw new Error('Expected real module workers, not inline fallback');
      return { scores:worker.results.map(x=>x.score), parallelScores:parallel.results.map(x=>x.score), worker:!!internal.worker, pool:internal.pool.length, proven:worker.proven, elapsedMs:worker.elapsedMs };
    } finally {
      const internal = client as unknown as { worker: Worker | null; pool: Worker[] };
      internal.worker?.terminate(); internal.pool.forEach(w=>w.terminate());
    }
  });
  await check('packaged helper and read-only boundary', async () => {
    const elevated = await window.czno!.scan.selfElevated();
    if (!elevated.ok) throw new Error(elevated.error);
    const input = await window.czno!.scan.input();
    if (!input.ok || !Number.isFinite(input.result.lastInput)) throw new Error('Read-only input status failed');
    const missing = await window.czno!.scan.window('0');
    if (!missing.ok || missing.result.exists) throw new Error('Invalid window did not return exists=false');
    const click = await window.czno!.scan.click('0', 1600, 1200, 200, 100);
    const drag = await window.czno!.scan.drag('0', 1600, 1200, 200, 400, 200, 150);
    if (!click.ok || click.result.status !== 'no-scan' || !drag.ok || drag.result.status !== 'no-scan') throw new Error('Input without an active session was not refused');
    let removed = false;
    try { await invoke('scan_helper', { requestJson: '{"cmd":"self"}' }); } catch { removed = true; }
    if (!removed) throw new Error('Old duplicate helper entry point remains registered');
    return { elevated: elevated.result, inputStatus: 'read only', missingWindow: 'rejected', gameInput: 'no-scan; nothing sent', oldHelperRemoved: removed };
  });
  await check('native capture through public scan.read', async () => {
    // Ask Rust for this exact WebView window; never select or capture the game for this proof.
    const hwnd = await invoke<string>('spike_window');
    const own = await window.czno!.scan.window(hwnd);
    // The Windows PowerShell helper may transliterate the smart apostrophe.
    if (!own.ok || !own.result.exists || !/^Ghostly[’']s CZN Optimizer/.test(own.result.title ?? '')) throw new Error('Not the isolated shell window');
    const patch = document.createElement('div');
    patch.style.cssText = 'position:fixed;left:40px;top:80px;width:100px;height:100px;background:rgb(42,84,126);z-index:2147483647';
    document.body.append(patch);
    try {
      await new Promise(resolve => setTimeout(resolve, 250));
      const wire = await invoke<ArrayBuffer>('scan_capture', { hwnd });
      const header = new DataView(wire);
      const width = header.getUint32(0, true), height = header.getUint32(4, true);
      if (!width || !height || wire.byteLength !== 8 + width * height * 4) throw new Error('Capture binary header/length mismatch');
      const read = await window.czno!.scan.read({hwnd, refWidth:innerWidth, refHeight:innerHeight, regions:[], probes:[{key:'patch',x:80,y:120}]});
      if (!read.ok) throw new Error(read.error);
      if (read.result.colors.patch?.join(',') !== '42,84,126') throw new Error(`Unexpected captured patch: ${JSON.stringify(read.result.colors)}`);
      if (read.result.width !== width || read.result.height !== height) throw new Error('Reader/capture dimensions differ');
      return {width,height,wireBytes:wire.byteLength,color:read.result.colors.patch,ms:read.result.ms,target:'isolated shell only'};
    } finally { patch.remove(); }
  });
  // Public bridge proof; game screenshot/reader parity remains a separate package.
  await check('packaged local OCR engine', async () => {
    const time=performance.now();
      const canvas=document.createElement('canvas');canvas.width=260;canvas.height=64;
      const ctx=canvas.getContext('2d')!;ctx.fillStyle='#e8e8e8';ctx.fillRect(0,0,260,64);ctx.fillStyle='#505050';ctx.font='38px "Segoe UI", Arial, sans-serif';ctx.textAlign='right';ctx.textBaseline='middle';ctx.fillText('+10.5%',240,33);
      const result = await window.czno!.scan.selfTest(canvas.toDataURL('image/png'));
      if (!result.ok) throw new Error(result.error);
      if(result.result.replace(/\s+/g,'')!=='+10.5%')throw new Error(`OCR returned ${JSON.stringify(result.result)}`);
      return {text:result.result,elapsedMs:performance.now()-time,source:'public scan.selfTest; packaged local worker/core/model; synthetic text only'};
  });
  await invoke('spike_report', { report: { ok:checks.every(c=>c.ok), checks, elapsedMs:performance.now()-start, userAgent:navigator.userAgent, version:__APP_VERSION__ } });
}
