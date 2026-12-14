import { buildGameData, BUNDLED_RAW } from '../domain/gameData';
import { optimizerClient } from '../domain/optimizer/client';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions } from '../domain/optimizer/prepare';
import { parseAccount } from '../persistence/schema';
import { useApp } from '../state/store';

/**
 * Start-up self-test used by scripts/smoke-test.mjs against the packaged app (always with a
 * throw-away data folder). Checks game data, persistence round trip and the optimizer worker.
 */
export async function runSmokeTest(): Promise<{ ok: boolean; checks: { name: string; ok: boolean; detail: string }[] }> {
  const checks: { name: string; ok: boolean; detail: string }[] = [];
  const check = async (name: string, fn: () => Promise<string> | string) => {
    try {
      checks.push({ name, ok: true, detail: await fn() });
    } catch (err) {
      checks.push({ name, ok: false, detail: (err as Error).message });
    }
  };
  const st = useApp.getState();
  await check('renderer isolation', () => {
    const g = globalThis as Record<string, unknown>;
    const leaked = ['require', 'process', 'module', 'Buffer'].filter((k) => typeof g[k] !== 'undefined');
    if (leaked.length) throw new Error(`Node.js globals are visible to the page: ${leaked.join(', ')}`);
    return `no Node.js globals in the page; bridge offers only: ${Object.keys(window.czno ?? {}).sort().join(', ')}`;
  });
  await check('game data valid', () => {
    const { errors, data } = buildGameData(BUNDLED_RAW);
    if (!data || errors.length) throw new Error(errors.join('; '));
    return `${data.characters.length} characters, ${data.sets.length} sets, ${data.profiles.length} profiles`;
  });
  await check('partner data and artwork', async () => {
    const gd = st.gd;
    const paths = [gd.assets.characters.renoa?.portrait, gd.assets.partners.kiara?.portrait, gd.assets.sets['black-wing']?.pieces.shock].filter((p): p is string => !!p);
    if (paths.length !== 3) throw new Error('asset manifest is missing expected entries');
    for (const p of paths) {
      const img = new Image();
      img.src = `game/${p}`;
      await img.decode();
      if (!img.naturalWidth) throw new Error(`${p} did not load`);
    }
    return `${gd.partners.length} partners; character, partner and fragment images load (${paths.length} checked)`;
  });
  await check('storage round trip', async () => {
    if (!st.adapter) throw new Error('no storage adapter');
    const n = st.loadSampleData();
    await useApp.getState().flush();
    const res = await st.adapter.load();
    if (!res.ok || !res.json) throw new Error(res.ok ? 'nothing saved' : res.error);
    const parsed = parseAccount(JSON.parse(res.json));
    if (!parsed.ok) throw new Error(parsed.error);
    if (parsed.value.account.inventory.length !== n) throw new Error(`expected ${n} fragments, found ${parsed.value.account.inventory.length}`);
    return `${n} fragments saved to ${st.adapter.kind} storage (${st.adapter.location}) and read back`;
  });
  await check('optimizer worker', async () => {
    const s = useApp.getState();
    const cfg = defaultOptimizerConfig(s.gd, 'renoa', s.gd.profileById['renoa--game']);
    cfg.pool = defaultPoolOptions();
    cfg.topN = 3;
    cfg.timeLimitSec = 20;
    const pool = buildCandidatePool(s.account.inventory, 'renoa', cfg.pool);
    const req = buildSearchRequest(s.gd, 'renoa', undefined, s.account.settings, cfg, pool, 'smoke');
    const report = await optimizerClient().run(req).promise;
    if (!report.results.length) throw new Error(`no results (status ${report.status})`);
    return `${report.status}, ${report.results.length} builds, ${report.nodes} nodes in ${report.elapsedMs} ms, proven=${report.proven}`;
  });
  await check('screen reader (OCR engine)', async () => {
    if (!window.czno) throw new Error('no desktop bridge');
    // Draw a stat value the way the game shows it and read it back with the bundled engine.
    const canvas = document.createElement('canvas');
    canvas.width = 260;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(0, 0, 260, 64);
    ctx.fillStyle = '#505050';
    ctx.font = '38px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('+10.5%', 240, 33);
    const t0 = performance.now();
    const res = await window.czno.scan.selfTest(canvas.toDataURL('image/png'));
    if (!res.ok) throw new Error(res.error);
    if (res.result.replace(/\s+/g, '') !== '+10.5%') throw new Error(`read "${res.result}" instead of "+10.5%"`);
    return `read "+10.5%" correctly in ${Math.round(performance.now() - t0)} ms (bundled English model, no download)`;
  });
  return { ok: checks.every((c) => c.ok), checks };
}
