import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const started = performance.now();
function elapsed(since) {
  return `${((performance.now() - since) / 1000).toFixed(2)}s`;
}

function step(label, command) {
  const since = performance.now();
  const result = spawnSync(command, { shell: true, stdio: 'inherit' });
  console.log(`[build] ${label}: ${elapsed(since)}`);
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (process.argv.includes('--renderer')) {
  step('Tauri build inputs', 'node scripts/check-build-inputs.mjs');
  step('Stage licenses', 'node scripts/stage-licenses.mjs');
  step('Stage OCR assets', 'node scripts/stage-tauri-ocr.mjs');
  step('Build renderer', 'npm run build:renderer');
  console.log(`[build] Tauri frontend hook total: ${elapsed(started)}`);
} else {
  // 1.0 RC19: the compiler embeds source paths (panic messages, crate paths). Remap the user's home, Cargo's folders and
  // this project so no Windows account name or local folder ends up in the exe. Applies to Test and release builds.
  const home = os.homedir();
  const cargoHome = process.env.CARGO_HOME || path.join(home, '.cargo');
  const rustup = process.env.RUSTUP_HOME || path.join(home, '.rustup');
  const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  // rustc uses the LAST matching prefix, so the broad home folder goes first and the specific folders after it.
  const remaps = [[home, '/home'], [cargoHome, '/cargo'], [rustup, '/rustup'], [project, '/czn']];
  const remapFlags = remaps.flatMap(([from, to]) => [from, from.replace(/\\/g, '/')].map((f) => `--remap-path-prefix=${f}=${to}`));
  // CARGO_ENCODED_RUSTFLAGS (0x1f-separated) keeps paths with spaces ("Visual Studio Code Project") in one piece; plain
  // RUSTFLAGS splits on spaces. Cargo ignores RUSTFLAGS when the encoded form is set, so any existing RUSTFLAGS is carried over.
  const existing = process.env.CARGO_ENCODED_RUSTFLAGS ? process.env.CARGO_ENCODED_RUSTFLAGS.split('\x1f') : (process.env.RUSTFLAGS ?? '').split(/\s+/);
  process.env.CARGO_ENCODED_RUSTFLAGS = [...existing.filter(Boolean), ...new Set(remapFlags)].join('\x1f');
  delete process.env.RUSTFLAGS;
  const testProfile = process.env.CZNO_RELEASE !== '1';
  step('Build inputs', 'node scripts/check-build-inputs.mjs');
  step('Typecheck', 'npm run typecheck');
  step('Headless start check', 'node scripts/check-start.mjs');
  step('Tauri build', testProfile ? 'tauri build --no-bundle -- --profile test-build' : 'tauri build --no-bundle');
  step('Package portable EXE', testProfile ? 'node scripts/package-tauri-single.mjs --test-profile' : 'node scripts/package-tauri-single.mjs');
  console.log(`[build] Total: ${elapsed(started)}`);
}
