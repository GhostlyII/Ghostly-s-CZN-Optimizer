// One step for a new game patch (the owner, 2026-10-23): rip the game, import its data and art, check every
// value, run the tests, and build a new exe when the game data changed. A report says what is new.
// Usage: "Update Game Data.bat"   (or: node scripts/patch-update.mjs [path\to\manifest.ssra] [--rip <existing rip folder>] [--rip-now]
//        [--no-build] [--apply] [--only importers])
// The four importers (relics, relic pictures, bosses, character play styles) only PREVIEW by default (the owner, 2026-11-26): each prints an
// added / changed / removed diff and writes its proposal into my-data\importer-preview\<date>; the importers do not touch the app (the game tables
// and the art import still write into it on a default run, and meta.json is not stamped while importer changes wait). After the owner's OK,
// run again with --apply to write them into the app (and build). --only importers runs just that part (no tables, art, tests or build).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importerPlan, missingRipFolders, parseArgs, parseSummaries, pending, pickRip, ripperArgs, KNOWN_RIP } from './patch-update-lib.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tools = path.resolve(app, '..', 'tools');
const ripperDir = path.join(tools, 'CZN Ripper');
let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
const { noBuild, ripArg, apply, ripNow, only, patchDate } = opts;
if (patchDate && !/^\d{4}-\d\d-\d\d$/.test(patchDate)) {
  console.error(`--patch-date needs the official patch notes date as YYYY-MM-DD (got "${patchDate}").`);
  process.exit(1);
}
const pack = opts.pack ?? 'C:\\ProgramData\\Smilegate\\Games\\ChaosZeroNightmare\\bin\\appdata\\cznlive\\gameres\\manifest.ssra';
if (only && only !== 'importers') {
  console.error(`Unknown --only "${only}". The only part that can run alone is: importers.`);
  process.exit(1);
}
const report = [];
const log = (line = '') => {
  console.log(line);
  report.push(line);
};
const step = (title) => log(`\n=== ${title} ===`);
// Runs a step and shows its output live (the owner, 2026-10-24: say what is going on). A quiet step prints
// "still working" with the time every 15 s, so a long step never looks stuck. `echo` also keeps the
// output in the report; `live: false` hides it from the window (still shown on failure).
const run = (cmd, cmdArgs, { echo = true, live = true, cwd = app } = {}) =>
  new Promise((resolve) => {
    // npm is a .cmd script on Windows: run it through the shell as one fixed command line.
    const child = cmd === 'npm' ? spawn(`npm ${cmdArgs.join(' ')}`, { cwd, shell: true }) : spawn(cmd, cmdArgs, { cwd });
    const started = Date.now();
    let lastLine = Date.now();
    let out = '';
    let partial = '';
    const onData = (chunk) => {
      const text = partial + chunk.toString('utf8').replace(/\r/g, '');
      const lines = text.split('\n');
      partial = lines.pop() ?? '';
      for (const line of lines) {
        out += line + '\n';
        if (live && line.trim()) console.log(`  ${line}`);
        lastLine = Date.now();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const beat = setInterval(() => {
      if (Date.now() - lastLine < 15000) return;
      const s = Math.round((Date.now() - started) / 1000);
      console.log(`  ...still working (${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})`);
      lastLine = Date.now();
    }, 1000);
    const done = (code) => {
      clearInterval(beat);
      if (partial) out += partial;
      out = out.trimEnd();
      if (echo && out) report.push(out);
      if (code !== 0 && !live && out) console.log(out.split('\n').slice(-20).join('\n'));
      resolve({ ok: code === 0, out });
    };
    child.on('error', (e) => {
      out += String(e);
      done(1);
    });
    child.on('close', done);
  });
const fail = (msg) => {
  log(`\nSTOPPED: ${msg}`);
  writeReport(null);
  process.exit(1);
};
const writeReport = (version) => {
  const dir = version ? path.join(app, 'release-tauri', version) : path.join(app, 'release-tauri');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `patch-report-${today}.txt`);
  fs.writeFileSync(file, report.join('\n') + '\n');
  console.log(`\nReport saved: ${file}`);
};

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
// Rip auto-pick (2026-11-27): today's "SSRA Rip <date>" or "<date>_Rip", then the recorded 11202026_Rip; --rip <folder> always wins and
// --rip-now insists on today's own rip. The Ripper only runs when no rip is found (and then only because this script was started).
const listDirs = () => (fs.existsSync(ripperDir) ? fs.readdirSync(ripperDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);
const picked = pickRip({ ripperDir, now, ripArg, ripNow, hasDb: (dir) => fs.existsSync(path.join(dir, 'db')), listDirs });
const rip = picked.rip;
log(`Ghostly's CZN Optimizer - new patch update, ${today}${only ? ' (importers only)' : ''}${apply ? ' (APPLY)' : ''}`);

// 1. Rip only what the app uses (the same folders as tools\CZN Ripper\Rip Game Data.bat).
step(only ? '1/2 Find the rip' : '1/7 Rip the game files');
if (picked.found) {
  log(`Using the rip in ${rip}`);
  if (!picked.today) {
    const ripped = fs.statSync(path.join(rip, 'db')).mtime;
    const manifest = fs.existsSync(pack) ? fs.statSync(pack).mtime : null;
    if (picked.recorded) log(`This is the recorded rip ${KNOWN_RIP} (no newer rip was found).`);
    else if (!picked.fromArg) log('This is the newest rip found (none is dated today).');
    if (manifest && manifest > ripped) log(`NOTE: the game's file list (${manifest.toISOString().slice(0, 10)}) is newer than this rip (${ripped.toISOString().slice(0, 10)}). If the game was patched since, rip again (Rip Game Data.bat) and pass --rip <folder>, or add --rip-now.`);
  }
} else if (ripArg) {
  // --rip names an existing rip; it never rips into a folder of the caller's choosing (bug hunt 2026-10-24).
  fail(`there is no rip (no db folder) in ${rip}.`);
} else {
  if (!fs.existsSync(pack)) fail(`game files not found at ${pack}. Pass the manifest.ssra path as the first argument.`);
  const cli = path.join(ripperDir, 'ChaosZeroNightmareRipper-CLI.exe');
  log(`Ripping into ${rip} (a few minutes)...`);
  const r = await run(cli, ripperArgs(pack, rip), { echo: false, cwd: ripperDir });
  if (!r.ok || !fs.existsSync(path.join(rip, 'db'))) fail(`the ripper reported an error:\n${r.out.split('\n').slice(-15).join('\n')}`);
  log('Rip done.');
}
// Every folder the scripts read must be in the rip (2026-11-29): an older or partial rip would silently leave new cards, bosses or relics without pictures.
const missing = missingRipFolders(rip, fs.existsSync);
if (missing.length) fail(`the rip in ${rip} is missing ${missing.join(', ')}. Rip again with "tools\\CZN Ripper\\Rip Game Data.bat" (it rips every folder the app needs; rename or delete a partial rip of today first), then pass --rip "<new rip folder>".`);

// 2. Python tools (made once in tools\python-env).
const py = path.join(tools, 'python-env', 'Scripts', 'python.exe');
if (!fs.existsSync(py)) {
  log('Setting up the Python tools once (downloads Pillow and texture2ddecoder)...');
  if (!(await run('py', ['-m', 'venv', path.join(tools, 'python-env')])).ok) fail('Python 3 was not found. Install it from https://www.python.org/ (tick "Add to PATH").');
  if (!(await run(py, ['-m', 'pip', 'install', '--quiet', 'Pillow', 'texture2ddecoder'])).ok) fail('could not install the Python packages.');
}

// The four importers (relics, relic pictures, bosses, character play styles). Preview by default: nothing in the app changes, each importer's
// proposal goes to my-data\importer-preview\<date> and its added / changed / removed list is shown (and kept in the report). --apply writes into the app.
async function runImporters() {
  const previewDir = path.join(app, '..', 'my-data', 'importer-preview', today);
  step(`${only ? '2/2' : '4/7'} Importers: relics, relic pictures, bosses, character play${apply ? ' (APPLY)' : ' (preview only, the app is not changed)'}`);
  if (!apply) {
    fs.rmSync(previewDir, { recursive: true, force: true }); // only this run's own dated folder
    fs.mkdirSync(previewDir, { recursive: true });
  }
  const rows = [];
  for (const imp of importerPlan({ rip, apply, previewDir })) {
    log(`\n-- ${imp.title}`);
    const r = await run(py, imp.args);
    if (!r.ok) fail(`the importer "${imp.id}" failed (see above).`);
    rows.push(...parseSummaries(r.out));
  }
  const waiting = apply ? [] : pending(rows);
  if (apply) log('Importers applied: the files in data\\game and public\\game are updated.');
  else if (waiting.length) log(`\nPreview: ${waiting.map((r) => `${r.label} +${r.added} ~${r.changed} -${r.removed}`).join('; ')}.\nNothing was changed in the app. Proposals: ${previewDir}\nAfter the owner's OK: "Update Game Data.bat" --apply (add --only importers to skip the rest).`);
  else log('\nPreview: the four importers would change nothing (the app already matches this rip).');
  return { pending: waiting, previewDir };
}

// 5.0.132: card pictures follow the character cards. The art step runs before the importers are applied, so after --apply the card art
// is made again from the cards just written (a new character's cards get their pictures in the same run; unchanged ones are skipped).
async function cardArtAfterApply() {
  if (!apply) return;
  log('\n-- Card art for the applied character cards');
  if (!(await run(py, [path.join('scripts', 'data-extraction', 'build_card_art.py'), '.', rip])).ok) fail('the card art step failed (see above).');
}

if (only === 'importers') {
  await runImporters();
  await cardArtAfterApply();
  writeReport(null);
  process.exit(0);
}

step('2/7 Import the game tables');
if (!(await run(py, ['-I', 'scripts/data-extraction/import_game_tables.py', '.', rip])).ok) fail('the table import failed (see above).');
step('3/7 Import the art (several minutes)');
if (!(await run(py, ['-I', 'scripts/data-extraction/update_art_from_rip.py', '.', rip], { echo: false })).ok) fail('the art import failed.');
log('Art updated.');
const importers = await runImporters();
await cardArtAfterApply();

// 3. Check: every value against the game, what is new, and what new characters still lack.
step('5/7 Check the app against the game');
const check = await run(py, ['-I', 'scripts/data-extraction/check_against_rip.py', '.', rip]);
const roster = await run(py, ['-I', 'scripts/check_roster.py']);

// The game version is the official patch notes date (the owner, 2026-12-03; was the rip date), given with --patch-date YYYY-MM-DD.
const metaPath = path.join(app, 'data', 'game', 'meta.json');
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
const dataChanged = (await run('git', ['status', '--porcelain', '--', 'data', 'public'], { echo: false, live: false })).out.trim() !== '';
if (dataChanged && importers.pending.length) {
  log(`Dashboard game note (meta.json) left unchanged: importer changes are still waiting for the owner's OK.`);
} else if (dataChanged && !patchDate) {
  log(`Game version (meta.json) left unchanged: pass --patch-date YYYY-MM-DD with the official patch notes date.`);
} else if (dataChanged) {
  const count = JSON.parse(fs.readFileSync(path.join(app, 'data', 'game', 'characters.json'), 'utf8')).characters.filter((c) => (c.status ?? 'released') === 'released').length;
  meta.dataVersion = patchDate.replaceAll('-', '.');
  meta.compiledOn = today;
  meta.gameState = `Global server, game patch of ${patchDate} (official patch notes date). All ${count} released combatants are included.`;
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n');
}

step('6/7 Tests');
const tests = await run('npm', ['test', '--silent'], { echo: false, live: false });
log(tests.out.split('\n').filter((l) => /Tests |Test Files|FAIL/.test(l)).join('\n') || tests.out.split('\n').slice(-10).join('\n'));
if (!tests.ok) fail('some tests failed. Nothing was built; send the report to the maintainer.');

step('7/7 Build');
let version = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).version;
if (importers.pending.length) {
  log(`Skipped: the importer changes above are only a preview. After the owner's OK run "Update Game Data.bat" --apply (or --only importers --apply), then build once.`);
} else if (!dataChanged) {
  log('The game data did not change, so no new build is needed.');
} else if (noBuild) {
  log('Skipped (--no-build).');
} else {
  // The shared bump script updates all five files that carry the version, including package-lock.json and
  // Cargo.lock (2026-11-12: editing only three left Cargo.lock behind, and the --locked license step stopped).
  // 2026-12-03: test builds are betas of the next release (1.0.0-beta.<YYMMDDHHMM>, Hawaii time).
  const bump = await run(process.execPath, [path.join(app, 'scripts', 'version-bump.mjs')], { echo: false });
  if (!bump.ok) fail(`the version bump failed:\n${bump.out}`);
  version = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).version;
  log(`Building ${version} (several minutes)...`);
  const build = await run('npm', ['run', 'build', '--silent'], { echo: false });
  if (!build.ok) fail(`the build failed:\n${build.out.split('\n').slice(-20).join('\n')}`);
  log(`Built: release-tauri\\${version}\\Ghostlys-CZN-Optimizer-${version}.exe`);
}

// Summary: what needs a person.
step('Summary');
const newLines = check.out.split('\n').filter((l) => /^\s+(characters with class art|partners|sets):/.test(l));
const diffs = check.out.split('\n').filter((l) => /DIFF/.test(l));
log(`Game version note: ${meta.gameState}`);
log(diffs.length ? `${diffs.length} value(s) differ from the game - send this report to the maintainer:\n${diffs.join('\n')}` : 'Every checked value matches the game.');
log(newLines.length ? `New in the game:\n${newLines.join('\n')}` : 'New in the game: (see step 4)');
const required = (roster.out.split('REQUIRED')[1] ?? '').split('Expected')[0].split('\n').filter((l) => l.startsWith('  '));
log(required.length ? `Still required before release:\n${required.join('\n')}` : 'Nothing required is missing.');
log(newLines.some((l) => !/none$/.test(l)) ? 'New characters, partners or sets: they are added by hand (game data first; guides later).' : '');
if (importers.pending.length) log(`Importer changes waiting for the owner's OK (preview in ${importers.previewDir}): ${importers.pending.map((r) => `${r.label} +${r.added} ~${r.changed} -${r.removed}`).join('; ')}`);
writeReport(dataChanged && !noBuild && !importers.pending.length ? version : null);
