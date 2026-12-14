// Headless render pass (fullpass.mjs on the dev server; nothing visible opens, the game is never touched) plus a short summary
// for the maintainer: ../my-data/logs/render-latest.txt (per page: states, problems and page errors, with the screenshot of each problem,
// and a small "look at these" list: one screenshot per page and size). Usage: "Run Render Check.bat" or
//   node scripts/run-render.mjs [--only teams,relics] [--sizes 1280x720,1760x990,2560x1440] [--themes dark]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const myData = path.resolve(app, '..', 'my-data');
const logs = path.join(myData, 'logs');
fs.mkdirSync(logs, { recursive: true });
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def; };
const version = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).version;
const out = path.join(myData, `render-${version}`);
const args = [path.join(app, 'scripts', 'bughunt', 'fullpass.mjs'), '--sizes', arg('sizes', '1280x720,1760x990,2560x1440'), '--themes', arg('themes', 'dark'), '--out', out];
const only = arg('only', '');
if (only) args.push('--only', only);
const account = arg('account', '');
if (account) args.push('--account', account);
if (process.argv.includes('--visible')) { console.error('This runner never opens the real app.'); process.exit(1); }

console.log(`Rendering into ${out} ...`);
let raw = '';
const code = await new Promise((resolve) => {
  const child = spawn(process.execPath, args, { cwd: app });
  child.stdout.on('data', (d) => { raw += d; });
  child.stderr.on('data', (d) => { raw += d; });
  child.on('close', (c) => resolve(c ?? 1));
});
fs.writeFileSync(path.join(logs, 'render-run.log'), raw);

const rel = (p) => path.relative(myData, path.join(out, p)).replaceAll('\\', '/');
const lines = [`Render for ${version} (${new Date().toLocaleString('en-US', { timeZone: 'Pacific/Honolulu', hour12: false })} HST), exit ${code}`, `Folder: my-data/${path.relative(myData, out).replaceAll('\\', '/')}`];
const file = path.join(out, 'findings.json');
if (!fs.existsSync(file)) {
  lines.push('', 'NO findings.json: the run failed. Last lines of my-data/logs/render-run.log:', ...raw.trim().split(/\r?\n/).slice(-20));
} else {
  const f = JSON.parse(fs.readFileSync(file, 'utf8'));
  const states = f.states ?? [];
  const bad = states.filter((s) => (s.problems?.length || s.pageErrors?.length));
  lines.push(`States: ${states.length}, with problems: ${bad.length}`);
  if (f.notes?.length) lines.push('Notes:', ...f.notes.slice(0, 8).map((n) => `  ${String(n).slice(0, 200)}`));
  if (bad.length) {
    // Each distinct problem once, with how many states show it and the first screenshot (the same flag repeats on every tab).
    const groups = new Map();
    for (const s of bad) {
      const items = [...(s.problems ?? []).map((p) => `problem: ${typeof p === 'string' ? p : JSON.stringify(p)}`), ...(s.pageErrors ?? []).map((e) => `page error: ${String(e)}`)];
      for (const it of items) {
        const key = it.slice(0, 400);
        const g = groups.get(key) ?? { n: 0, first: `[${s.combo}] ${s.name} -> ${s.shots?.[0] ? rel(s.shots[0]) : '(no shot)'}` };
        g.n++;
        groups.set(key, g);
      }
    }
    lines.push('', `PROBLEMS (${groups.size} distinct; page errors first):`);
    const sorted = [...groups.entries()].sort((x, y) => Number(y[0].startsWith('page error')) - Number(x[0].startsWith('page error')) || y[1].n - x[1].n);
    for (const [k, g] of sorted.slice(0, 50)) lines.push(`- ${k.slice(0, 240)}`, `    x${g.n}, first: ${g.first}`);
  }
  // One screenshot per page per size for the maintainer to look at (renders can't judge alignment or empty space on their own).
  const seen = new Set();
  const look = [];
  for (const s of states) {
    const key = `${s.combo}|${String(s.name).split(':')[0]}`;
    if (seen.has(key) || !s.shots?.[0]) continue;
    seen.add(key);
    look.push(`  ${rel(s.shots[0])}  (${s.name})`);
  }
  lines.push('', `LOOK AT (${look.length}, one per page and size):`, ...look.slice(0, 80));
}
lines.push('', 'Unseen by renders: native scrollbars, Windows dialogs, the game window, real mouse drags.');
fs.writeFileSync(path.join(logs, 'render-latest.txt'), lines.join('\n') + '\n');
console.log(`\nSummary written to ${path.join(logs, 'render-latest.txt')}`);
process.exit(code);
