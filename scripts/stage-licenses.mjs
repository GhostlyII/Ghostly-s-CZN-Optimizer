// Preserve license and NOTICE texts with the portable EXE, not just on the build machine.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const sections = [];
const inventory = [];
const missing = [];
const seen = new Set();
const texts = new Map();
function notice(text) {
  const content = text.replaceAll('\r\n', '\n').split('\n').map(line => line.trimEnd()).join('\n').trim();
  if (!texts.has(content)) texts.set(content, `license-${texts.size + 1}`);
  return texts.get(content);
}
function licenseFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^(licen[cs]e|copying|notice|copyright)([._-]|$)/i.test(entry.name)) files.push(path.join(dir, entry.name));
    if (entry.isDirectory() && /^(licen[cs]es?|notices?)$/i.test(entry.name)) {
      for (const name of fs.readdirSync(path.join(dir, entry.name))) {
        const f = path.join(dir, entry.name, name);
        if (fs.statSync(f).isFile()) files.push(f);
      }
    }
  }
  return files.sort();
}
function add(ecosystem, name, version, license, dir, extra = []) {
  const files = [...new Set([...licenseFiles(dir), ...extra])];
  const upstream = path.join(root, 'docs/licenses/upstream', `${name.replaceAll('/', '-')}-${version}.txt`);
  if (!files.length && fs.existsSync(upstream)) files.push(upstream);
  const label = f => f === upstream ? `upstream/${path.basename(f)}` : path.relative(dir, f).replaceAll('\\', '/');
  inventory.push({ ecosystem, name, version, license, source: ecosystem === 'Cargo' ? `https://crates.io/api/v1/crates/${name}/${version}/download` : `https://www.npmjs.com/package/${name}/v/${version}`, files: files.map(label) });
  if (!files.length) missing.push(`${ecosystem}: ${name}@${version}`);
  sections.push(`## ${ecosystem}: ${name}@${version}\n\nDeclared license: ${license ?? 'not specified'}\n`);
  for (const file of files) sections.push(`${label(file)}: see ${notice(fs.readFileSync(file, 'utf8'))}\n`);
}
function visitNode(name, from = root) {
  let dir = from;
  let pkgDir;
  while (true) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) { pkgDir = candidate; break; }
    const up = path.dirname(dir);
    if (up === dir) throw new Error(`Cannot resolve shipped package ${name}`);
    dir = up;
  }
  if (seen.has(pkgDir)) return;
  seen.add(pkgDir);
  const p = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  add('npm', p.name, p.version, p.license, pkgDir);
  for (const dep of Object.keys(p.dependencies ?? {})) visitNode(dep, pkgDir);
}
// These run in the frontend or OCR worker. Build/test tools are deliberately excluded.
for (const name of ['react', 'react-dom', 'zustand', 'zod', 'lucide-react', '@tanstack/react-virtual', '@tauri-apps/api', 'tesseract.js']) visitNode(name);
// The model is data, not an imported JS dependency; preserve its upstream Apache license below.
const model = require('@tesseract.js-data/eng/package.json');
inventory.push({ ecosystem: 'model', name: model.name, version: model.version, license: 'Apache-2.0 (traineddata); MIT (npm manifest)', files: ['OCR-MODEL-LICENSE.txt'] });
sections.push(`## English OCR model\n\nSee ${notice(fs.readFileSync(path.join(root, 'docs/licenses/OCR-MODEL-LICENSE.txt'), 'utf8'))}\n`);
for (const name of ['leptonica', 'emscripten']) sections.push(`## OCR component: ${name}\n\nSee ${notice(fs.readFileSync(path.join(root, 'docs/licenses/upstream', `${name}.txt`), 'utf8'))}\n`);
const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--offline', '--format-version', '1', '--filter-platform', 'x86_64-pc-windows-msvc'], { cwd: path.join(root, 'src-tauri'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
// Include all resolved crates, including build-time crates: conservative coverage for generated code.
for (const p of metadata.packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
  if (!p.source) continue; // our local crates are covered by the app's own MIT license
  const dir = path.dirname(p.manifest_path);
  add('Cargo', p.name, p.version, p.license, dir, p.license_file ? [path.resolve(dir, p.license_file)] : []);
}
if (missing.length) throw new Error(`License text missing; review before packaging:\n${missing.join('\n')}`);
const out = path.join(root, 'docs/licenses');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'APP-LICENSE.txt'));
fs.writeFileSync(path.join(out, 'DEPENDENCY-LICENSES.txt'), '# Distributed dependency notices\n\nGenerated from the installed npm tree and locked Cargo metadata. Identical texts are included once and referenced below; copyright notices are retained. Optional sync engine licenses remain in its Python distribution and wheel .dist-info folders.\n\n' + sections.join('\n') + '\n# Full license and notice texts\n\n' + [...texts].map(([content, id]) => `## ${id}\n\n${content}\n`).join('\n'));
fs.writeFileSync(path.join(out, 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
console.log(`Staged full notices for ${inventory.length} dependencies/model entries.`);
