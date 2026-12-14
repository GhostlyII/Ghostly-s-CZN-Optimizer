// Dry-run by default. Deletes only generated artifacts and explicitly selected caches.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readRecord, safePath, VERSION } from './artifact-record.mjs';

export function assertIdle() {
  if (process.platform !== 'win32') return;
  const script = "$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(cargo|rustc|rustdoc|Ghostlys-CZN-Optimizer.*|ghostly-czn-optimizer)\\.exe$' } | Select-Object ProcessId,Name) | ConvertTo-Json -Compress";
  const value = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, encoding: 'utf8' }).trim();
  if (value && value !== '[]') throw new Error(`Cleanup deferred while app/compiler processes are running: ${value}`);
}
function measure(root) {
  let bytes = 0, files = 0;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const absolute = safePath(root, path.join(root, entry.name));
    const stat = fs.lstatSync(absolute);
    if (stat.isDirectory()) { const sub = measure(absolute); bytes += sub.bytes; files += sub.files; }
    else if (stat.isFile()) { bytes += stat.size; files++; }
    else throw new Error(`Unsupported cache entry: ${absolute}`);
  }
  return { bytes, files };
}
export function planCleanup(app, { artifactsOnly = false, verificationCache = null } = {}) {
  app = path.resolve(app);
  const project = path.dirname(app), releases = safePath(app, path.join(app, 'release-tauri'));
  const record = readRecord(releases);
  if (!record?.previous) throw new Error('Current and previous successful builds must be recorded before cleanup.');
  const keep = new Set([record.latest.version, record.previous.version]), entries = [];
  for (const dir of fs.readdirSync(releases, { withFileTypes: true })) {
    if (!VERSION.test(dir.name) || keep.has(dir.name)) continue;
    const folder = safePath(releases, path.join(releases, dir.name));
    if (!fs.lstatSync(folder).isDirectory()) continue;
    for (const name of [`Ghostlys-CZN-Optimizer-${dir.name}.exe`, `Ghostlys-CZN-Optimizer-${dir.name}.exe.sha256`]) {
      const file = safePath(releases, path.join(folder, name));
      if (!fs.existsSync(file)) continue;
      if (!fs.lstatSync(file).isFile()) throw new Error(`Artifact is not a regular file: ${file}`);
      entries.push({ path: file, kind: 'artifact', bytes: fs.statSync(file).size, files: 1 });
    }
  }
  const caches = [];
  if (!artifactsOnly) caches.push(safePath(app, path.join(app, 'src-tauri/target/debug/incremental')));
  if (verificationCache) {
    if (artifactsOnly || !/^my-data\/bughunt\/release-dependencies-\d{4}-\d{2}-\d{2}\/private-build-verification\/node_modules$/.test(verificationCache)) throw new Error('Only a completed private verification dependency cache can be selected.');
    caches.push(safePath(project, path.join(project, verificationCache)));
  }
  for (const cache of caches) if (fs.existsSync(cache)) {
    if (!fs.lstatSync(cache).isDirectory()) throw new Error(`Cache is not a directory: ${cache}`);
    entries.push({ path: cache, kind: 'cache', ...measure(cache) });
  }
  return { app, options: { artifactsOnly, verificationCache }, keep: [...keep], entries, bytes: entries.reduce((sum, item) => sum + item.bytes, 0) };
}
export function applyCleanup(plan, { checkIdle = true } = {}) {
  if (checkIdle) assertIdle();
  // Recreate the allowlist immediately before any deletion; do not trust a saved plan as authority.
  const fresh = planCleanup(plan.app, plan.options);
  if (JSON.stringify(fresh) !== JSON.stringify(plan)) throw new Error('Cleanup targets changed since preview; run the preview again.');
  const project = path.dirname(plan.app), ledgerDir = safePath(project, path.join(project, 'my-data/cleanup-ledger'));
  fs.mkdirSync(ledgerDir, { recursive: true });
  const ledgerFile = safePath(ledgerDir, path.join(ledgerDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.json`));
  const ledger = { startedAt: new Date().toISOString(), keep: plan.keep, removed: [], emptyDirectoriesRemoved: [], errors: [], removedBytes: 0 };
  const save = () => fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n');
  save();
  for (const item of fresh.entries) {
    try {
      // Validate containment and links again at the actual deletion boundary.
      safePath(project, item.path);
      if (item.kind === 'cache') { measure(item.path); fs.rmSync(item.path, { recursive: true }); }
      else fs.unlinkSync(item.path);
      ledger.removed.push(item); ledger.removedBytes += item.bytes;
      save();
    } catch (error) { ledger.errors.push({ path: item.path, error: String(error) }); save(); throw error; }
  }
  for (const folder of new Set(fresh.entries.filter(e => e.kind === 'artifact').map(e => path.dirname(e.path)))) {
    safePath(path.join(plan.app, 'release-tauri'), folder);
    if (fs.readdirSync(folder).length === 0) { fs.rmdirSync(folder); ledger.emptyDirectoriesRemoved.push(folder); }
  }
  ledger.finishedAt = new Date().toISOString(); save();
  return { ledgerFile, removedBytes: ledger.removedBytes, removedEntries: ledger.removed.length };
}
export function retainArtifacts(app) {
  const plan = planCleanup(app, { artifactsOnly: true });
  return plan.entries.length ? applyCleanup(plan) : { removedBytes: 0, removedEntries: 0 };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const args = process.argv.slice(2);
    for (let i = 0; i < args.length; i++) if (!['--apply', '--artifacts-only', '--verification-cache'].includes(args[i])) throw new Error(`Unknown argument: ${args[i]}`); else if (args[i] === '--verification-cache') i++;
    const index = args.indexOf('--verification-cache');
    if (index >= 0 && !args[index + 1]) throw new Error('Verification cache path is required.');
    const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const plan = planCleanup(app, { artifactsOnly: args.includes('--artifacts-only'), verificationCache: index >= 0 ? args[index + 1] : null });
    console.log(JSON.stringify({ mode: args.includes('--apply') ? 'apply' : 'preview', ...plan }, null, 2));
    if (args.includes('--apply')) console.log(JSON.stringify(applyCleanup(plan), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
