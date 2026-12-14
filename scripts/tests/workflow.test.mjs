import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectBuild, writeRecord, readRecord, recordBuild, safePath } from '../artifact-record.mjs';
import { planCleanup, applyCleanup, assertIdle } from '../cleanup-project.mjs';
const scriptRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'czno-workflow-tests-'));
  const app = path.join(root, 'app'), releases = path.join(app, 'release-tauri');
  fs.mkdirSync(releases, { recursive: true });
  t.after(() => { safePath(os.tmpdir(), root); fs.rmSync(root, { recursive: true, force: true }); });
  const build = version => {
    const dir = path.join(releases, version); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `Ghostlys-CZN-Optimizer-${version}.exe`);
    fs.writeFileSync(file, `synthetic artifact ${version}`);
    fs.writeFileSync(`${file}.sha256`, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase() + '  test.exe\n');
    return file;
  };
  build('5.0.79'); build('5.0.80'); build('5.0.19');
  writeRecord(releases, { version: '5.0.80', channel: 'test' }, { version: '5.0.79', channel: 'test' });
  return { root, app, releases, build };
}
test('a numerically lower public 1.0 becomes latest and retains the actual previous build', t => {
  const f = fixture(t); f.build('1.0.0');
  recordBuild(f.releases, '1.0.0', 'release');
  const record = readRecord(f.releases);
  assert.equal(record.latest.version, '1.0.0'); assert.equal(record.previous.version, '5.0.80');
  const plan = planCleanup(f.app, { artifactsOnly: true });
  assert.deepEqual(plan.keep, ['1.0.0', '5.0.80']);
  assert.ok(plan.entries.some(e => e.path.includes('5.0.79')));
  assert.ok(!plan.entries.some(e => e.path.includes('1.0.0')));
});
test('dry run does not delete and apply preserves nested account data, inputs and both retained builds', t => {
  const f = fixture(t), data = path.join(f.releases, '5.0.19/CZN-Optimizer-Data');
  fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(path.join(data, 'account.json'), 'unique synthetic account');
  const inc = path.join(f.app, 'src-tauri/target/debug/incremental'); fs.mkdirSync(inc, { recursive: true }); fs.writeFileSync(path.join(inc, 'generated'), 'cache');
  const releaseCache = path.join(f.app, 'src-tauri/target/release'); fs.mkdirSync(releaseCache); fs.writeFileSync(path.join(releaseCache, 'keep'), 'cache');
  const plan = planCleanup(f.app);
  assert.ok(fs.existsSync(plan.entries[0].path)); assert.ok(fs.existsSync(inc));
  const result = applyCleanup(plan, { checkIdle: false });
  assert.equal(result.removedBytes, plan.bytes); assert.ok(!fs.existsSync(inc));
  assert.equal(fs.readFileSync(path.join(data, 'account.json'), 'utf8'), 'unique synthetic account');
  assert.ok(fs.existsSync(releaseCache)); assert.ok(fs.existsSync(path.join(f.releases, '5.0.19')));
  assert.equal(readRecord(f.releases).latest.version, '5.0.80');
  assert.equal(JSON.parse(fs.readFileSync(result.ledgerFile)).errors.length, 0);
});
test('a changed target invalidates preview before any deletion', t => {
  const f = fixture(t), plan = planCleanup(f.app, { artifactsOnly: true });
  fs.appendFileSync(plan.entries[0].path, 'changed');
  assert.throws(() => applyCleanup(plan, { checkIdle: false }), /changed since preview/);
  assert.ok(plan.entries.every(e => fs.existsSync(e.path)));
});
test('checksum mismatch refuses planning and leaves all artifacts intact', t => {
  const f = fixture(t); fs.appendFileSync(path.join(f.releases, '5.0.80/Ghostlys-CZN-Optimizer-5.0.80.exe'), 'tampered');
  assert.throws(() => planCleanup(f.app), /Checksum mismatch/);
  assert.ok(fs.existsSync(path.join(f.releases, '5.0.19')));
});
test('recorded file traversal and arbitrary cache paths are refused', t => {
  const f = fixture(t), record = readRecord(f.releases);
  record.latest.file = '../outside.exe'; fs.writeFileSync(path.join(f.releases, 'latest-build.json'), JSON.stringify(record));
  assert.throws(() => planCleanup(f.app), /does not match/);
  writeRecord(f.releases, { version: '5.0.80', channel: 'test' }, { version: '5.0.79', channel: 'test' });
  assert.throws(() => planCleanup(f.app, { verificationCache: '../real-user-data' }), /Only a completed/);
  assert.throws(() => safePath(f.app, f.root), /outside/);
});
test('junctions/symlinks inside a selected cache refuse the entire plan', t => {
  const f = fixture(t), inc = path.join(f.app, 'src-tauri/target/debug/incremental'), data = path.join(f.root, 'protected');
  fs.mkdirSync(inc, { recursive: true }); fs.mkdirSync(data); fs.writeFileSync(path.join(data, 'account.json'), 'keep');
  const link = path.join(inc, 'linked-data'); fs.symlinkSync(data, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => planCleanup(f.app), /Linked paths/);
  assert.equal(fs.readFileSync(path.join(data, 'account.json'), 'utf8'), 'keep');
  fs.unlinkSync(link);
});
test('first successful build without a previous fallback refuses cleanup', t => {
  const f = fixture(t); writeRecord(f.releases, { version: '5.0.80', channel: 'test' });
  assert.throws(() => planCleanup(f.app), /previous successful/);
});
test('same-version rebuild advances its hash while preserving the previous version', t => {
  const f = fixture(t), before = readRecord(f.releases), file = f.build('5.0.80');
  fs.appendFileSync(file, ' rebuilt'); fs.writeFileSync(`${file}.sha256`, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase());
  recordBuild(f.releases, '5.0.80', 'test', before);
  const after = readRecord(f.releases); assert.equal(after.previous.version, '5.0.79'); assert.notEqual(after.latest.sha256, before.latest.sha256);
});
test('only the explicitly selected completed verification dependency cache is removed', t => {
  const f = fixture(t), relative = 'my-data/bughunt/release-dependencies-2026-10-26/private-build-verification/node_modules';
  const selected = path.join(f.root, relative); fs.mkdirSync(selected, { recursive: true }); fs.writeFileSync(path.join(selected, 'dep'), 'generated');
  const working = path.join(f.app, 'node_modules'); fs.mkdirSync(working); fs.writeFileSync(path.join(working, 'keep'), 'dependency');
  applyCleanup(planCleanup(f.app, { verificationCache: relative }), { checkIdle: false });
  assert.ok(!fs.existsSync(selected)); assert.ok(fs.existsSync(working));
});
test('Windows launcher resolves 1.0 over 5.x without launching or changing Test data', { skip: process.platform !== 'win32' }, t => {
  const f = fixture(t); f.build('1.0.0'); recordBuild(f.releases, '1.0.0', 'release');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', path.join(scriptRoot, 'launch-test.ps1'), '-ResolveOnly', '-ReleasesPath', f.releases], { windowsHide: true, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout.trim(), path.join(f.releases, '1.0.0/Ghostlys-CZN-Optimizer-1.0.0.exe'));
});
test('Windows launcher refuses a tampered artifact', { skip: process.platform !== 'win32' }, t => {
  const f = fixture(t); fs.appendFileSync(path.join(f.releases, '5.0.80/Ghostlys-CZN-Optimizer-5.0.80.exe'), 'tampered');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', path.join(scriptRoot, 'launch-test.ps1'), '-ResolveOnly', '-ReleasesPath', f.releases], { windowsHide: true, encoding: 'utf8' });
  assert.notEqual(result.status, 0); assert.match(result.stderr, /checksum/);
});

test('release preparation keeps both lockfiles coherent and prevalidates destinations', t => {
  const f = fixture(t), scripts = path.join(f.app, 'scripts'); fs.mkdirSync(scripts);
  const script = path.join(scripts, 'release-prepare.mjs'); fs.copyFileSync(path.join(scriptRoot, 'release-prepare.mjs'), script);
  fs.copyFileSync(path.join(scriptRoot, 'version-lib.mjs'), path.join(scripts, 'version-lib.mjs'));
  fs.writeFileSync(path.join(f.app, 'package.json'), JSON.stringify({ version: '5.0.80' }));
  fs.writeFileSync(path.join(f.app, 'package-lock.json'), JSON.stringify({ version: '5.0.80', packages: { '': { version: '5.0.80' } } }));
  fs.mkdirSync(path.join(f.app, 'src-tauri'));
  fs.writeFileSync(path.join(f.app, 'src-tauri/tauri.conf.json'), '{"version": "5.0.80"}');
  fs.writeFileSync(path.join(f.app, 'src-tauri/Cargo.toml'), 'version = "5.0.80"\n');
  // A missing destination must leave all original metadata unchanged.
  let result = spawnSync(process.execPath, [script, '1.0.0', 'Example'], { encoding: 'utf8' });
  assert.notEqual(result.status, 0); assert.equal(JSON.parse(fs.readFileSync(path.join(f.app, 'package.json'))).version, '5.0.80');
  fs.writeFileSync(path.join(f.app, 'src-tauri/Cargo.lock'), '[[package]]\nname = "ghostly-czn-optimizer"\nversion = "5.0.80"\n');
  result = spawnSync(process.execPath, [script, '1.0.0', 'Example'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.app, 'package-lock.json'))).packages[''].version, '1.0.0');
  assert.match(fs.readFileSync(path.join(f.app, 'src-tauri/Cargo.lock'), 'utf8'), /version = "1\.0\.0"/);
});

test('packaging records a verified build and automatically prunes only obsolete artifacts', t => {
  try { assertIdle(); } catch { t.skip('App/compiler is active; real packaging intentionally defers retention.'); return; }
  const f = fixture(t), scripts = path.join(f.app, 'scripts'); fs.mkdirSync(scripts);
  for (const name of ['package-tauri-single.mjs', 'artifact-record.mjs', 'cleanup-project.mjs']) fs.copyFileSync(path.join(scriptRoot, name), path.join(scripts, name));
  fs.writeFileSync(path.join(f.app, 'package.json'), '{"version":"1.0.0"}');
  const target = path.join(f.app, 'src-tauri/target/release'); fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'ghostly-czn-optimizer.exe'), 'verified synthetic package');
  const data = path.join(f.releases, '5.0.19/CZN-Optimizer-Data'); fs.mkdirSync(data); fs.writeFileSync(path.join(data, 'account.json'), 'preserve');
  const result = spawnSync(process.execPath, [path.join(scripts, 'package-tauri-single.mjs')], { encoding: 'utf8', env: { ...process.env, CZNO_RELEASE: '1' } });
  assert.equal(result.status, 0, result.stderr); assert.doesNotMatch(result.stderr, /cleanup deferred/);
  assert.equal(readRecord(f.releases).latest.version, '1.0.0'); assert.equal(readRecord(f.releases).previous.version, '5.0.80');
  assert.ok(!fs.existsSync(path.join(f.releases, '5.0.79')));
  assert.equal(fs.readFileSync(path.join(data, 'account.json'), 'utf8'), 'preserve');
});

test('a local build (no CZNO_RELEASE) is packaged and recorded as a test build, with no dev/ folder', t => {
  const f = fixture(t), scripts = path.join(f.app, 'scripts'); fs.mkdirSync(scripts);
  for (const name of ['package-tauri-single.mjs', 'artifact-record.mjs', 'cleanup-project.mjs']) fs.copyFileSync(path.join(scriptRoot, name), path.join(scripts, name));
  fs.writeFileSync(path.join(f.app, 'package.json'), '{"version":"5.0.81"}');
  const release = path.join(f.app, 'src-tauri/target/release'); fs.mkdirSync(release, { recursive: true });
  fs.writeFileSync(path.join(release, 'ghostly-czn-optimizer.exe'), 'stale release package');
  const target = path.join(f.app, 'src-tauri/target/test-build'); fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'ghostly-czn-optimizer.exe'), 'synthetic local package');
  const result = spawnSync(process.execPath, [path.join(scripts, 'package-tauri-single.mjs'), '--test-profile'], { encoding: 'utf8', env: { ...process.env, CZNO_RELEASE: '' } });
  assert.equal(result.status, 0, result.stderr);
  const exe = path.join(f.releases, '5.0.81', 'Ghostlys-CZN-Optimizer-5.0.81.exe');
  assert.equal(fs.readFileSync(exe, 'utf8'), 'synthetic local package');
  assert.ok(fs.existsSync(`${exe}.sha256`));
  assert.ok(!fs.existsSync(path.join(f.releases, '5.0.81', 'dev')));
  assert.equal(readRecord(f.releases).latest.version, '5.0.81');
  assert.equal(readRecord(f.releases).latest.channel, 'test');
});

// Lane D (2026-11-27): the rip-importer fixture tests run with the workflow tests.
import './laneD-importers.test.mjs';
// 1.0 updater round: signing feed, publish dry run, export refusal.
import './updater-scripts.test.mjs';
