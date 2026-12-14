// End-to-end roster recommendation checks on synthetic, disposable browser data. No native/game input.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
const root = process.cwd();
const out = path.resolve(root, '../my-data/bughunt/automatic-recommendations-2026-10-26');
fs.mkdirSync(out, { recursive: true });
const socket = net.createServer(); await new Promise(r => socket.listen(0, '127.0.0.1', r));
const port = socket.address().port; await new Promise(r => socket.close(r));
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
let browser;
const results = [];
try {
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise(r => setTimeout(r, 300)); }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const [width, height] of [[1600, 900], [1080, 680]]) for (const theme of ['dark', 'eye-saver']) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(url); await page.getByTestId('nav-dashboard').waitFor();
    const before = await page.evaluate(async theme => {
      const { useApp } = await import('/src/state/store.ts');
      const { emptyAccount } = await import('/src/persistence/schema.ts');
      const { defaultCharacterState, prepareCharacter } = await import('/src/domain/calc/stats.ts');
      const { defaultOptimizerConfig } = await import('/src/domain/optimizer/prepare.ts');
      const { standardBuild } = await import('/src/domain/calc/buildRank.ts');
      const gd = useApp.getState().gd, a = emptyAccount(); a.settings.theme = theme;
      a.settings.characterOrder = ['adelheid', 'renoa']; a.settings.optimizerThreads = 1;
      for (const cid of ['adelheid', 'renoa']) {
        const profile = gd.profilesByCharacter[cid][0];
        a.characters[cid] = { ...defaultCharacterState(gd, cid), owned: true, activeProfileId: cid === 'renoa' ? profile.id : null };
        const cfg = { ...defaultOptimizerConfig(gd, cid, profile, a.settings), timeLimitSec: 2 };
        a.optimizerConfigs[cid] = cfg;
        const p = prepareCharacter(gd, cid, a.characters[cid], a.settings, []);
        a.inventory.push(...standardBuild(gd, p, cfg.objective, profile).map(f => ({ ...f, id: `${cid}-${f.id}`, equippedBy: cid })));
      }
      useApp.setState({ account: a });
      return { manualId: a.characters.renoa.activeProfileId, manualConfig: JSON.stringify(a.optimizerConfigs.renoa), inventory: JSON.stringify(a.inventory) };
    }, theme);
    await page.getByRole('button', { name: 'I understand', exact: true }).click({ timeout: 800 }).catch(() => {});
    await page.getByTestId('nav-characters').click();
    await page.getByRole('button', { name: 'Goals', exact: true }).click();
    await page.getByTestId('roster-open').click();
    await page.screenshot({ path: path.join(out, `${width}-${theme}-start.png`), animations: 'disabled' });
    await page.getByTestId('roster-start').click();
    await page.getByTestId('roster-result').waitFor({ timeout: 45000 });
    assert.match(await page.getByTestId('roster-row-adelheid').innerText(), /Automatic/);
    assert.match(await page.getByTestId('roster-row-renoa').innerText(), /Your selection/);
    const unchanged = await page.evaluate(async () => { const { useApp } = await import('/src/state/store.ts'); const a = useApp.getState().account; return { auto: a.characters.adelheid.automaticProfileId, manual: a.characters.renoa.activeProfileId, inventory: JSON.stringify(a.inventory) }; });
    assert.equal(unchanged.auto ?? null, null); assert.equal(unchanged.manual, before.manualId); assert.equal(unchanged.inventory, before.inventory);
    const flags = await page.evaluate(`(${fs.readFileSync(path.join(root, 'scripts/bughunt/checks.js'), 'utf8')})()`);
    assert.deepEqual(flags, []);
    await page.screenshot({ path: path.join(out, `${width}-${theme}-plan.png`), animations: 'disabled' });
    await page.getByTestId('roster-apply').click();
    await page.getByTestId('roster-dialog').waitFor({ state: 'detached' });
    const after = await page.evaluate(async () => {
      const { useApp } = await import('/src/state/store.ts'); await useApp.getState().flush();
      const a = useApp.getState().account;
      return { manual: a.characters.renoa.activeProfileId, manualConfig: JSON.stringify(a.optimizerConfigs.renoa), auto: a.characters.adelheid.automaticProfileId, autoPinned: a.characters.adelheid.activeProfileId, autoConfig: a.optimizerConfigs.adelheid.profileId, count: a.inventory.length };
    });
    assert.equal(after.manual, before.manualId); assert.equal(after.manualConfig, before.manualConfig);
    assert.ok(after.auto); assert.equal(after.autoPinned, null); assert.equal(after.autoConfig, after.auto); assert.equal(after.count, 12);
    await page.reload(); await page.getByTestId('nav-dashboard').waitFor();
    const persisted = await page.evaluate(async () => { const { useApp } = await import('/src/state/store.ts'); return useApp.getState().account.characters.adelheid.automaticProfileId; });
    assert.equal(persisted, after.auto);
    await page.getByTestId('nav-characters').click();
    await page.getByRole('button', { name: 'Grid', exact: true }).click();
    await page.getByTestId('char-card-adelheid').click(); await page.getByTestId('tab-recs').click();
    await page.getByTestId('set-active-profile').click();
    await page.getByTestId('char-optimize').click();
    assert.equal(await page.getByTestId('opt-profile').getAttribute('data-value'), after.auto);
    assert.deepEqual(errors, []);
    results.push({ width, height, theme, after, flags, errors }); await page.close();
  }
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  console.log(`${results.length} roster comparison/apply/persistence/manual-default cases passed; ${out}`);
} finally { await browser?.close(); vite.kill(); }
