// Updater release scripts (1.0 round): signature check, feed building, publish dry run and the export refusal.
// Uses the throwaway TEST key fixtures from src-tauri/tests/fixtures; no real key, password or network is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeRecord, safePath } from '../artifact-record.mjs';
import { buildFeed, changelogEntry, downloadUrl, feedUrl, readPublicKey, signingFileProblem, verifyMinisign } from '../updater-feed.mjs';
import { signArgs, writeFeed } from '../release-sign.mjs';
import { BETA_VERSION, compareVersions, displayVersion, hstStamp, nextBetaVersion, stampText } from '../version-lib.mjs';
import { bump } from '../version-bump.mjs';
import { planPublish } from '../release-publish.mjs';

const scriptRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fixtures = path.join(scriptRoot, '..', 'src-tauri', 'tests', 'fixtures');
const PUB = fs.readFileSync(path.join(fixtures, 'TEST-public.key'), 'utf8').trim();
const SIG = fs.readFileSync(path.join(fixtures, 'test-payload.bin.sig'), 'utf8').trim();
const PAYLOAD = fs.readFileSync(path.join(fixtures, 'test-payload.bin'));
const CHANGELOG = '# Changelog\n\n## 1.0.0 - 2026-12-20\n\n- **Updates:** the app can now **update itself** from `GitHub`.\n- See [the guide](GUIDE.md) for more.\n\n## 0.9.0 - 2026-01-01\n\n- Older item\n';

/** A temporary app folder holding a signed "release" build of the test payload. */
function app(t, { version = '1.0.0', channel = 'release', key = PUB, sig = true, feed = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'czno-updater-tests-'));
  t.after(() => { safePath(os.tmpdir(), root); fs.rmSync(root, { recursive: true, force: true }); });
  const releases = path.join(root, 'release-tauri'), dir = path.join(releases, version);
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(root, 'docs')); fs.mkdirSync(path.join(root, 'src-tauri'));
  const exe = path.join(dir, `Ghostlys-CZN-Optimizer-${version}.exe`);
  fs.writeFileSync(exe, PAYLOAD);
  fs.writeFileSync(`${exe}.sha256`, crypto.createHash('sha256').update(PAYLOAD).digest('hex').toUpperCase() + '  x.exe\n');
  fs.writeFileSync(path.join(root, 'docs/CHANGELOG.md'), CHANGELOG);
  fs.writeFileSync(path.join(root, 'src-tauri/updater-public.key'), key);
  writeRecord(releases, { version, channel });
  if (sig) fs.writeFileSync(`${exe}.sig`, SIG);
  if (sig && feed) writeFeed({ appRoot: root, version, sigFile: `${exe}.sig` });
  return { root, dir, exe };
}

test('the app-style signature check accepts the signed file and refuses changes or another key', () => {
  assert.equal(verifyMinisign(PAYLOAD, SIG, PUB), true);
  assert.equal(verifyMinisign(Buffer.concat([PAYLOAD, Buffer.from('x')]), SIG, PUB), false);
  assert.equal(verifyMinisign(PAYLOAD, SIG, 'PLACEHOLDER'), false);
  assert.equal(verifyMinisign(PAYLOAD, 'garbage', PUB), false);
  const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(12);
  const otherKey = Buffer.from(`untrusted comment: other\n${Buffer.concat([Buffer.from('Ed'), crypto.randomBytes(8), other]).toString('base64')}\n`).toString('base64');
  assert.equal(verifyMinisign(PAYLOAD, SIG, otherKey), false);
});

test('the placeholder public key counts as not configured', t => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'czno-key-')), 'k.key');
  t.after(() => fs.rmSync(path.dirname(f), { recursive: true, force: true }));
  fs.writeFileSync(f, '# note\nPLACEHOLDER - replace this\n');
  assert.equal(readPublicKey(f), null);
  fs.writeFileSync(f, `${PUB}\n`);
  assert.equal(readPublicKey(f), PUB);
  assert.equal(readPublicKey(`${f}.missing`), null);
});

test('changelog entries become plain short notes', () => {
  const e = changelogEntry(CHANGELOG, '1.0.0');
  assert.equal(e.date, '2026-12-20');
  assert.deepEqual(e.items, ['Updates: the app can now update itself from GitHub.', 'See the guide for more.']);
  assert.equal(changelogEntry(CHANGELOG, '2.0.0'), null);
  assert.equal(changelogEntry(CHANGELOG, '1.0'), null);
});

test('release-sign writes latest.json from the exe, its signature and the changelog', t => {
  const a = app(t);
  const feed = JSON.parse(fs.readFileSync(path.join(a.dir, 'latest.json'), 'utf8'));
  assert.deepEqual(Object.keys(feed).sort(), ['date', 'notes', 'sha256', 'signature', 'url', 'version']);
  assert.equal(feed.version, '1.0.0'); assert.equal(feed.date, '2026-12-20');
  assert.equal(feed.sha256, crypto.createHash('sha256').update(PAYLOAD).digest('hex'));
  assert.equal(feed.url, downloadUrl('1.0.0'));
  assert.match(feed.url, /^https:\/\/github\.com\/GhostlyII\/Ghostly-s-CZN-Optimizer\/releases\/download\/v1\.0\.0\/Ghostlys-CZN-Optimizer-1\.0\.0\.exe$/);
  assert.equal(feed.signature, SIG); assert.equal(feed.notes.length, 2);
  assert.equal(buildFeed({ version: '1.0.1', notes: [], exeBytes: PAYLOAD, signature: `${SIG}\n` }).signature, SIG);
});

test('publish is ready only for a signed release build, and prints but never runs the command', t => {
  const a = app(t);
  const plan = planPublish(a.root, '1.0.0');
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.command.slice(0, 4), ['gh', 'release', 'create', 'v1.0.0']);
  assert.ok(plan.command.includes('--repo') && !plan.command.some(x => /\.key$/i.test(x)));
  assert.equal(plan.files.length, 4);
  assert.ok(!plan.command.includes('--prerelease'));
});

test('publish refuses a test build, a placeholder key, a missing signature and a changed exe', t => {
  assert.match(planPublish(app(t, { channel: 'test' }).root, '1.0.0').problems.join('|'), /Test build/);
  assert.match(planPublish(app(t, { key: '# x\nPLACEHOLDER\n' }).root, '1.0.0').problems.join('|'), /placeholder/);
  assert.match(planPublish(app(t, { sig: false }).root, '1.0.0').problems.join('|'), /release:sign/);
  const changed = app(t); fs.appendFileSync(changed.exe, 'x');
  assert.ok(planPublish(changed.root, '1.0.0').problems.length > 0);
});

test('the publish command is a dry run unless --yes, and --yes still refuses when anything is wrong', t => {
  const a = app(t, { channel: 'test' });
  const scripts = path.join(a.root, 'scripts'); fs.mkdirSync(scripts);
  for (const n of ['release-publish.mjs', 'updater-feed.mjs', 'artifact-record.mjs', 'version-lib.mjs']) fs.copyFileSync(path.join(scriptRoot, n), path.join(scripts, n));
  const dry = spawnSync(process.execPath, [path.join(scripts, 'release-publish.mjs')], { encoding: 'utf8' });
  assert.match(dry.stdout, /DRY RUN/); assert.match(dry.stdout, /PROBLEM: .*Test build/); assert.notEqual(dry.status, 0);
  const yes = spawnSync(process.execPath, [path.join(scripts, 'release-publish.mjs'), '--yes'], { encoding: 'utf8' });
  assert.notEqual(yes.status, 0); assert.match(yes.stderr, /Not uploading/);
  const ok = app(t); const okScripts = path.join(ok.root, 'scripts'); fs.mkdirSync(okScripts);
  for (const n of ['release-publish.mjs', 'updater-feed.mjs', 'artifact-record.mjs', 'version-lib.mjs']) fs.copyFileSync(path.join(scriptRoot, n), path.join(okScripts, n));
  const clean = spawnSync(process.execPath, [path.join(okScripts, 'release-publish.mjs')], { encoding: 'utf8' });
  assert.equal(clean.status, 0, clean.stdout + clean.stderr); assert.match(clean.stdout, /DRY RUN/); assert.match(clean.stdout, /gh release create v1\.0\.0/);
});

test('the public export refuses signing keys but allows the two public key files', () => {
  const secret = Buffer.from(['untrusted comment: rsign ', 'encrypted', ' secret', ' key\nRWRTY0Iy'].join('')).toString('base64');
  assert.match(signingFileProblem('czn-updater.key', () => secret), /key or signing file/);
  assert.match(signingFileProblem('keys/anything.pem', () => null), /key or signing file/);
  assert.match(signingFileProblem('keys/backup.p12', () => null), /key or signing file/);
  assert.match(signingFileProblem('notes/private-key.txt', () => 'x'), /key or signing file/);
  assert.match(signingFileProblem('docs/oops.md', () => `pasted: ${secret}`), /encoded private key/);
  assert.match(signingFileProblem('docs/oops2.md', () => ['-----BEGIN', ' RSA PRIVATE', ' KEY-----'].join('')), /private key/);
  assert.equal(signingFileProblem('src-tauri/updater-public.key', () => PUB), null);
  assert.equal(signingFileProblem('src-tauri/tests/fixtures/TEST-public.key', () => PUB), null);
  assert.equal(signingFileProblem('src-tauri/tests/fixtures/test-payload.bin.sig', () => SIG), null);
  assert.equal(signingFileProblem('src/ui/updates.ts', () => 'export const x = 1;'), null);
  // A look-alike public file name elsewhere is still refused, and so is a private key placed in an allowed file.
  assert.match(signingFileProblem('other/updater-public.key', () => PUB), /key or signing file/);
  assert.match(signingFileProblem('src-tauri/updater-public.key', () => secret), /private key/);
  assert.match(fs.readFileSync(path.join(scriptRoot, 'export-public.mjs'), 'utf8'), /signingFileProblem/);
});

test('release-sign runs the tauri CLI without a shell and keeps paths with spaces whole', () => {
  const key = '%USERPROFILE%/Documents/CZN Signing/czn-updater.key';
  const exe = '%USERPROFILE%/Documents/Visual Studio Code Project/app/release-tauri/1.0.0/app.exe';
  const args = signArgs(key, exe, 'C:/App Root');
  assert.deepEqual(args.slice(1), ['signer', 'sign', '-f', key, exe]);
  assert.match(args[0], /@tauri-apps[\\/]cli[\\/]tauri\.js$/);
  assert.ok(fs.existsSync(signArgs(key, exe)[0]), 'the local tauri CLI entry exists');
  assert.doesNotMatch(fs.readFileSync(path.join(scriptRoot, 'release-sign.mjs'), 'utf8'), /shell:\s*(true|process)/);
});

const BETA = '1.0.0-beta.2612031530';

test('beta versions: stamp in Hawaii time, next version, ordering and display', () => {
  assert.equal(hstStamp(new Date('2026-12-03T01:30:00Z')), '2612021530'); // Hawaii is 10 hours behind UTC
  assert.equal(hstStamp(new Date('2026-12-04T01:30:00Z')), '2612031530');
  assert.equal(stampText('2612031530'), '2026-12-03 15:30');
  assert.equal(nextBetaVersion('5.0.143', '2612031530'), BETA); // old test numbering -> first beta of 1.0.0
  assert.equal(nextBetaVersion(BETA, '2612040900'), '1.0.0-beta.2612040900'); // a beta keeps its release
  assert.equal(nextBetaVersion('1.0.0', '2701010000'), '1.0.1-beta.2701010000'); // after 1.0.0 betas are for 1.0.1
  assert.equal(nextBetaVersion('1.0.0', '2701010000', '1.1.0'), '1.1.0-beta.2701010000');
  assert.throws(() => nextBetaVersion('1.0.0', '1234'));
  const order = ['5.0.143', BETA, '1.0.0-beta.2612040900', '1.0.0', '1.0.1-beta.2701010000', '1.0.1', '1.1.0'];
  for (let i = 1; i < order.length; i++) assert.ok(compareVersions(order[i - 1], order[i]) < 0, `${order[i - 1]} < ${order[i]}`);
  assert.equal(compareVersions(BETA, BETA), 0);
  assert.equal(displayVersion(BETA, 'Dahlia'), 'Beta 1.0.0 (2026-12-03 15:30) - Dahlia');
  assert.equal(displayVersion('1.0.0', 'Dahlia'), 'Release 1.0 - Dahlia');
  assert.equal(displayVersion('1.0.1', 'Dahlia'), 'Release 1.0.1 - Dahlia');
  assert.ok(BETA_VERSION.test(BETA) && !BETA_VERSION.test('1.0.0') && !BETA_VERSION.test('1.0.0-beta.1'));
});

test('version:bump writes the stamped beta to all five files and refuses a plain release', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'czno-bump-'));
  t.after(() => { safePath(os.tmpdir(), root); fs.rmSync(root, { recursive: true, force: true }); });
  fs.mkdirSync(path.join(root, 'src-tauri'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'x', version: '5.0.143', releaseName: 'Dahlia' }, null, 2) + '\n');
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ version: '5.0.143', packages: { '': { version: '5.0.143' } } }, null, 2) + '\n');
  fs.writeFileSync(path.join(root, 'src-tauri/tauri.conf.json'), '{\n  "version": "5.0.143"\n}\n');
  fs.writeFileSync(path.join(root, 'src-tauri/Cargo.toml'), '[package]\nname = "x"\nversion = "5.0.143"\n');
  fs.writeFileSync(path.join(root, 'src-tauri/Cargo.lock'), '[[package]]\nname = "ghostly-czn-optimizer"\nversion = "5.0.143"\n');
  const r = bump(root, ['--stamp', '2612031530']);
  assert.deepEqual([r.from, r.version, r.display], ['5.0.143', BETA, 'Beta 1.0.0 (2026-12-03 15:30) - Dahlia']);
  const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
  assert.equal(JSON.parse(read('package.json')).version, BETA);
  assert.equal(JSON.parse(read('package.json')).releaseName, 'Dahlia');
  assert.equal(JSON.parse(read('package-lock.json')).packages[''].version, BETA);
  assert.match(read('src-tauri/tauri.conf.json'), new RegExp(`"version": "${BETA}"`));
  assert.match(read('src-tauri/Cargo.toml'), new RegExp(`^version = "${BETA}"`, 'm'));
  assert.match(read('src-tauri/Cargo.lock'), new RegExp(`version = "${BETA}"`));
  assert.equal(bump(root, ['--stamp', '2612040900']).version, '1.0.0-beta.2612040900');
  assert.throws(() => bump(root, ['1.0.0']), /release:prepare/);
  assert.equal(bump(root, ['1.2.0-beta.2701010000']).version, '1.2.0-beta.2701010000');
});

test('a beta build is recorded, signed and planned like a release, and the beta feed is refreshed for both', t => {
  const a = app(t, { version: BETA });
  const plan = planPublish(a.root, BETA);
  assert.deepEqual(plan.problems, []);
  assert.equal(plan.isBeta, true);
  assert.deepEqual(plan.command.slice(0, 4), ['gh', 'release', 'create', `v${BETA}`]);
  assert.ok(plan.command.includes('--prerelease'));
  assert.deepEqual(plan.beta.upload.slice(0, 4), ['gh', 'release', 'upload', 'beta']);
  assert.ok(plan.beta.upload.includes('--clobber') && plan.beta.upload.some(x => x.endsWith('latest.json')));
  assert.deepEqual(plan.beta.check.slice(0, 4), ['gh', 'release', 'view', 'beta']);
  assert.ok(plan.beta.create.includes('--prerelease'));
  const feed = JSON.parse(fs.readFileSync(path.join(a.dir, 'latest.json'), 'utf8'));
  assert.equal(feed.version, BETA);
  assert.ok(feed.url.endsWith(`/v${BETA}/Ghostlys-CZN-Optimizer-${BETA}.exe`));
  const r = app(t);
  const rp = planPublish(r.root, '1.0.0');
  assert.equal(rp.isBeta, false);
  assert.ok(!rp.command.includes('--prerelease'));
  assert.ok(rp.beta.upload.includes('--clobber'));
  assert.equal(changelogEntry('# C\n\n## 1.0.0-beta.2612031530 - 2026-12-03\n\n- First beta\n\n## 1.0.0 - 2026-12-20\n\n- Release\n', BETA).date, '2026-12-03');
  assert.deepEqual(changelogEntry('## 1.0.0-beta.2612031530 - 2026-12-03\n- First beta\n', BETA).items, ['First beta']);
  assert.equal(changelogEntry('## 1.0.0-beta.2612031530 - 2026-12-03\n- x\n', '1.0.0'), null);
});

test('the two update feeds match the ones inside the app', () => {
  assert.equal(feedUrl('beta'), 'https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer/releases/download/beta/latest.json');
  assert.equal(feedUrl('stable'), 'https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer/releases/latest/download/latest.json');
  const rust = fs.readFileSync(path.join(scriptRoot, '..', 'src-tauri', 'src', 'updater.rs'), 'utf8');
  assert.ok(rust.includes(feedUrl('beta')) && rust.includes(feedUrl('stable')));
});
