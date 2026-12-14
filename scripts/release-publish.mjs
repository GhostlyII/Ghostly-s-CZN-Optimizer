// Publishes a signed release to the public GitHub repository with the `gh` CLI.
// DRY RUN by default: prints the exact command and the files, and uploads nothing. Add --yes to upload.
// Run it only on the owner's explicit go for that release. Usage: npm run release:publish [-- --version 1.0.0] [-- --yes]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspectBuild, readRecord } from './artifact-record.mjs';
import { isBeta } from './version-lib.mjs';
import { BETA_TAG, REPO, changelogEntry, exeName, parseArgs, readPublicKey, releaseFolder, sha256Hex, tagOf, verifyMinisign } from './updater-feed.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Everything that must be true before an upload. Returns the plan and a list of problems (empty = ready). */
export function planPublish(appRoot, version) {
  const problems = [];
  const releases = path.join(appRoot, 'release-tauri');
  const dir = releaseFolder(appRoot, version);
  const exe = path.join(dir, exeName(version));
  const files = [exe, `${exe}.sha256`, `${exe}.sig`, path.join(dir, 'latest.json')];
  for (const f of files) {
    if (!fs.existsSync(f)) problems.push(`Missing ${path.relative(appRoot, f)}${f.endsWith('.sig') || f.endsWith('latest.json') ? ' (run npm run release:sign first)' : ''}`);
  }
  if (problems.length) return { version, files, problems, command: [], beta: null, isBeta: isBeta(version) };
  try { inspectBuild(releases, version, 'release'); } catch (error) { problems.push(`Build record: ${error.message}`); }
  let record = null;
  try { record = readRecord(releases); } catch (error) { problems.push(`Build record: ${error.message}`); }
  const entry = [record?.latest, record?.previous].find(e => e?.version === version);
  if (!entry) problems.push(`Build ${version} is not in the successful-build record.`);
  else if (entry.channel !== 'release') problems.push(`Build ${version} is a Test build, not a release build.`);
  let feed = null;
  try { feed = JSON.parse(fs.readFileSync(files[3], 'utf8')); } catch { problems.push('latest.json is not readable.'); }
  if (feed) {
    const bytes = fs.readFileSync(exe);
    if (feed.version !== version) problems.push(`latest.json says version ${feed.version}, expected ${version}.`);
    if (String(feed.sha256).toLowerCase() !== sha256Hex(bytes)) problems.push('latest.json sha256 does not match the exe (it changed after signing?).');
    if (!String(feed.url).endsWith(`/${tagOf(version)}/${exeName(version)}`)) problems.push('latest.json url does not point to this release.');
    const publicKey = readPublicKey(path.join(appRoot, 'src-tauri/updater-public.key'));
    if (!publicKey) problems.push('src-tauri/updater-public.key is still the placeholder.');
    else if (!verifyMinisign(bytes, String(feed.signature), publicKey)) problems.push('The signature does not match the public key in the build.');
  }
  const notes = changelogEntry(fs.readFileSync(path.join(appRoot, 'docs/CHANGELOG.md'), 'utf8'), version);
  const command = [
    'gh', 'release', 'create', tagOf(version), ...files,
    '--repo', REPO, '--title', `Ghostly's CZN Optimizer ${version}`,
    '--notes', notes ? notes.items.map(i => `- ${i}`).join('\n') : `Version ${version}`,
    ...(version.includes('-') ? ['--prerelease'] : []),
  ];
  // The `beta` tag is a fixed prerelease whose latest.json is the Beta channel's feed. It always points to the newest
  // build, beta or release (a release is newer than the betas before it), so both kinds of publish replace it.
  const latestJson = files[3];
  const beta = {
    check: ['gh', 'release', 'view', BETA_TAG, '--repo', REPO],
    create: ['gh', 'release', 'create', BETA_TAG, '--repo', REPO, '--prerelease', '--title', 'Beta update channel',
      '--notes', 'Holds latest.json for the Beta update channel. Nothing to download here; get the app from the versioned releases.'],
    upload: ['gh', 'release', 'upload', BETA_TAG, latestJson, '--repo', REPO, '--clobber'],
  };
  return { version, files, problems, command, beta, isBeta: isBeta(version) };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const releases = path.join(root, 'release-tauri');
  const version = args.version && args.version !== true ? String(args.version) : readRecord(releases)?.latest.version;
  if (!version) throw new Error('No successful build is recorded. Build and sign first.');
  const plan = planPublish(root, version);
  const shown = a => (/[\s"']/.test(a) ? JSON.stringify(a.length > 60 ? `${a.slice(0, 57)}...` : a) : a);
  console.log(args.yes === true ? 'UPLOAD' : 'DRY RUN (nothing is uploaded; add --yes to upload)');
  console.log(`Release ${tagOf(version)} on ${REPO}`);
  for (const f of plan.files) console.log(`  ${path.relative(root, f)}${fs.existsSync(f) ? '' : '  (missing)'}`);
  if (plan.command.length) {
    console.log(`1. ${plan.isBeta ? 'Create the versioned prerelease' : 'Create the release'}: ${plan.command.map(shown).join(' ')}`);
    console.log(`2. Make sure the "${BETA_TAG}" prerelease exists (created only if missing): ${plan.beta.check.map(shown).join(' ')}  ||  ${plan.beta.create.map(shown).join(' ')}`);
    console.log(`3. Update the Beta channel feed to point to ${version}: ${plan.beta.upload.map(shown).join(' ')}`);
  }
  for (const p of plan.problems) console.log(`PROBLEM: ${p}`);
  if (args.yes !== true) { process.exitCode = plan.problems.length ? 1 : 0; return; }
  if (plan.problems.length) throw new Error('Not uploading: fix the problems above first.');
  const run = spawnSync(plan.command[0], plan.command.slice(1), { cwd: root, stdio: 'inherit' });
  if (run.status !== 0) throw new Error('gh did not finish the release.');
  const gh = argv => spawnSync(argv[0], argv.slice(1), { cwd: root, stdio: 'inherit' });
  if (gh(plan.beta.check).status !== 0 && gh(plan.beta.create).status !== 0) throw new Error(`The release is up, but the "${BETA_TAG}" prerelease could not be created.`);
  if (gh(plan.beta.upload).status !== 0) throw new Error(`The release is up, but the Beta feed (${BETA_TAG}/latest.json) was not updated. Run the upload command again.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exit(1); }
}
