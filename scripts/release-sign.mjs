// Signs the newest release build for the in-app updater and writes its update feed (latest.json).
// the owner runs this himself: `npm run release:sign` (or `npm run release:sign -- --version 1.0.0`).
// `tauri signer sign` asks for the key's password in this window. This script never reads, receives or stores the
// password or the key; it only passes the key's file path on. Needs a release build (npm run build:release) first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspectBuild, readRecord } from './artifact-record.mjs';
import { buildFeed, changelogEntry, parseArgs, readPublicKey, releaseFolder, verifyMinisign } from './updater-feed.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Which build to sign: --version, else the version the successful-build record names as latest. */
export function pickVersion(releases, wanted) {
  if (wanted && wanted !== true) return String(wanted);
  const record = readRecord(releases);
  if (!record) throw new Error('No successful build is recorded in release-tauri. Build first (npm run build:release).');
  return record.latest.version;
}

/** Writes release-tauri/<version>/latest.json from the exe, its .sig file and the changelog entry. */
export function writeFeed({ appRoot, version, sigFile }) {
  const releases = path.join(appRoot, 'release-tauri');
  const build = inspectBuild(releases, version, 'release'); // the checksum file must match the exe
  const exe = path.join(releases, build.file);
  const entry = changelogEntry(fs.readFileSync(path.join(appRoot, 'docs/CHANGELOG.md'), 'utf8'), version);
  const feed = buildFeed({
    version,
    date: entry?.date,
    notes: entry?.items ?? [],
    exeBytes: fs.readFileSync(exe),
    signature: fs.readFileSync(sigFile, 'utf8'),
  });
  const target = path.join(releaseFolder(appRoot, version), 'latest.json');
  fs.writeFileSync(target, JSON.stringify(feed, null, 2) + '\n');
  return { feed, target, exe };
}

/** Node arguments that run the local tauri CLI without a shell, so paths with spaces stay one argument each. */
export function signArgs(keyFile, exe, appRoot = root) {
  const cli = path.join(appRoot, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
  return [cli, 'signer', 'sign', '-f', keyFile, exe];
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const releases = path.join(root, 'release-tauri');
  const version = pickVersion(releases, args.version);
  let build;
  try { build = inspectBuild(releases, version, 'release'); } catch (error) { throw new Error(`Cannot sign ${version}: ${error.message}`); }
  const record = readRecord(releases);
  const recorded = [record?.latest, record?.previous].find(e => e?.version === version);
  if (recorded && recorded.channel !== 'release') {
    throw new Error(`Build ${version} is a Test build. Only a release build (npm run build:release) is signed for the updater.`);
  }
  const exe = path.join(releases, build.file);
  const keyFile = args.key && args.key !== true
    ? path.resolve(String(args.key))
    : process.env.TAURI_SIGNING_PRIVATE_KEY_PATH || path.join(os.homedir(), 'Documents', 'CZN Signing', 'czn-updater-2026-12.key');
  if (!fs.existsSync(keyFile)) throw new Error(`Signing key not found: ${keyFile}\nPass --key <path to czn-updater.key> or set TAURI_SIGNING_PRIVATE_KEY_PATH.`);
  const publicKey = readPublicKey(path.join(root, 'src-tauri/updater-public.key'));
  if (!publicKey) throw new Error('src-tauri/updater-public.key is still the placeholder. Put the .pub text from `tauri signer generate` in it and rebuild first.');
  const sigFile = `${exe}.sig`;
  fs.rmSync(sigFile, { force: true });
  console.log(`Signing ${path.basename(exe)}. Type the key password when asked.`);
  // The password prompt comes from tauri itself (inherited console); nothing is passed on the command line.
  const run = spawnSync(process.execPath, signArgs(keyFile, exe), { cwd: root, stdio: 'inherit' });
  if (run.status !== 0 || !fs.existsSync(sigFile)) throw new Error('Signing did not finish. Nothing was written.');
  // Check it against the public key that is inside the build, the same way the app will.
  const sig = fs.readFileSync(sigFile, 'utf8');
  if (!verifyMinisign(fs.readFileSync(exe), sig, publicKey)) {
    fs.rmSync(sigFile, { force: true });
    throw new Error('The signature does not match src-tauri/updater-public.key. Use the key that goes with it. Nothing was written.');
  }
  const { feed, target } = writeFeed({ appRoot: root, version, sigFile });
  console.log(JSON.stringify({ signed: exe, signature: sigFile, feed: target, version: feed.version, sha256: feed.sha256, notes: feed.notes.length }, null, 2));
  console.log('Next: npm run release:publish   (a dry run; add --yes only when you are ready to upload)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exit(1); }
}
