// Runs every check (typecheck, vitest, workflow tests, cargo test) and writes one short summary for the maintainer:
//   ../my-data/logs/checks-latest.txt   (PASS / FAIL per check, counts, and only the failing tests with their first error lines)
// Full outputs go next to it as checks-<name>.log. Usage: "Run All Checks.bat" or `node scripts/run-checks.mjs [--only vitest,cargo]`.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logs = path.resolve(app, '..', 'my-data', 'logs');
fs.mkdirSync(logs, { recursive: true });
const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? (process.argv[onlyArg + 1] ?? '').split(',') : null;
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const cargoBin = path.join(os.homedir(), '.cargo', 'bin');

const CHECKS = [
  { name: 'typecheck', cmd: npx, args: ['tsc', '--noEmit'], cwd: app },
  { name: 'vitest', cmd: npx, args: ['vitest', 'run', '--reporter=dot', '--maxWorkers=2'], cwd: app },
  { name: 'workflow', cmd: npm, args: ['run', 'test:workflow'], cwd: app },
  { name: 'cargo', cmd: 'cargo', args: ['test'], cwd: path.join(app, 'src-tauri') },
];

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const run = (c) => new Promise((resolve) => {
  const started = Date.now();
  let out = '';
  const env = { ...process.env, FORCE_COLOR: '0', PATH: `${cargoBin}${path.delimiter}${process.env.PATH}` };
  // One command string (no spaces in these args; the folder is set by cwd), so the shell needs no escaping.
  const child = spawn([c.cmd, ...c.args].join(' '), { cwd: c.cwd, env, shell: true });
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('error', (e) => { out += `\n${e.message}`; });
  child.on('close', (code) => resolve({ code: code ?? 1, out: strip(out), secs: Math.round((Date.now() - started) / 1000) }));
});

/** The few lines that matter: counts, failing test names and the first lines of each error. */
function summarize(name, out) {
  const lines = out.split(/\r?\n/);
  const pick = [];
  const add = (l) => { if (l.trim() && !pick.includes(l)) pick.push(l); };
  if (name === 'typecheck') lines.filter((l) => /error TS\d+/.test(l)).slice(0, 30).forEach(add);
  if (name === 'vitest') {
    lines.filter((l) => /^\s*(Test Files|Tests)\s/.test(l)).forEach(add);
    lines.forEach((l, i) => {
      if (/^\s*FAIL\s/.test(l)) {
        add(l);
        lines.slice(i + 1, i + 12).filter((x) => /Error|Expected|Received|expected|❯ .*:\d+/.test(x)).slice(0, 5).forEach((x) => add(`    ${x.trim()}`));
      }
    });
  }
  if (name === 'workflow') {
    lines.filter((l) => /^ℹ (tests|pass|fail|skipped)/.test(l)).forEach(add);
    lines.forEach((l, i) => {
      if (/^✖ /.test(l) && !/failing tests/.test(l)) {
        add(l);
        lines.slice(i + 1, i + 15).filter((x) => /Error|expected|actual|message|at .*\.mjs:\d+/.test(x)).slice(0, 4).forEach((x) => add(`    ${x.trim()}`));
      }
    });
  }
  if (name === 'cargo') {
    lines.filter((l) => /^test result|^error(\[|:)|FAILED|panicked/.test(l)).slice(0, 30).forEach(add);
  }
  return pick.slice(0, 80);
}

const stamp = new Date().toLocaleString('en-US', { timeZone: 'Pacific/Honolulu', hour12: false });
const version = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).version;
const report = [`Checks for ${version} at ${stamp} HST`];
let failed = 0;
for (const c of CHECKS) {
  if (only && !only.includes(c.name)) continue;
  process.stdout.write(`${c.name}... `);
  const r = await run(c);
  fs.writeFileSync(path.join(logs, `checks-${c.name}.log`), r.out);
  const ok = r.code === 0;
  if (!ok) failed++;
  console.log(ok ? `PASS (${r.secs}s)` : `FAIL (${r.secs}s)`);
  report.push('', `${ok ? 'PASS' : 'FAIL'} ${c.name} (${r.secs}s, exit ${r.code})`);
  const s = summarize(c.name, r.out);
  if (!ok && !s.length) s.push(...r.out.trim().split(/\r?\n/).slice(-15));
  report.push(...s.map((l) => `  ${l.trim()}`));
}
report.push('', failed ? `RESULT: ${failed} check(s) failed. Full output: my-data/logs/checks-<name>.log` : 'RESULT: all checks passed.');
fs.writeFileSync(path.join(logs, 'checks-latest.txt'), report.join('\n') + '\n');
console.log(`\nSummary written to ${path.join(logs, 'checks-latest.txt')}`);
process.exit(failed ? 1 : 0);
