import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const RECORD = 'latest-build.json';
export const VERSION = /^\d+\.\d+\.\d+(?:-beta\.\d{10})?$/; // 1.0.0 or 1.0.0-beta.2612031530
export const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();

// Reject lexical escapes and junctions/symlinks before inspecting or mutating a path.
export function safePath(root, target) {
  root = path.resolve(root); target = path.resolve(target);
  const relative = path.relative(root, target);
  if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) throw new Error(`Path is outside the intended root: ${target}`);
  let current = root;
  for (const part of ['', ...relative.split(path.sep)]) {
    if (part) current = path.join(current, part);
    try { if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`Linked paths are protected: ${current}`); }
    catch (error) { if (error.code === 'ENOENT') break; throw error; }
  }
  return target;
}
export function inspectBuild(releases, version, channel = 'test') {
  if (!VERSION.test(version) || !['test', 'release'].includes(channel)) throw new Error('Invalid build version or channel.');
  const file = `${version}/Ghostlys-CZN-Optimizer-${version}.exe`;
  const absolute = safePath(releases, path.join(releases, file));
  if (!fs.statSync(absolute).isFile()) throw new Error('Build artifact must be a regular file.');
  const sha256 = hash(absolute);
  const sidecar = safePath(releases, `${absolute}.sha256`);
  if (fs.readFileSync(sidecar, 'utf8').trim().split(/\s+/)[0].toUpperCase() !== sha256) throw new Error(`Checksum mismatch: ${version}`);
  return { version, channel, file, bytes: fs.statSync(absolute).size, sha256 };
}
export function readRecord(releases) {
  const file = safePath(releases, path.join(releases, RECORD));
  if (!fs.existsSync(file)) return null;
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (record.schemaVersion !== 1 || !record.latest || !('previous' in record)) throw new Error('Invalid successful-build record.');
  for (const entry of [record.latest, record.previous].filter(Boolean)) {
    const checked = inspectBuild(releases, entry.version, entry.channel);
    if (entry.file !== checked.file || entry.bytes !== checked.bytes || entry.sha256 !== checked.sha256) throw new Error('Successful-build record does not match its artifact.');
  }
  if (record.previous?.version === record.latest.version) throw new Error('Current and previous build must be distinct.');
  return record;
}
export function writeRecord(releases, latest, previous = null) {
  // Validate every retained artifact before advancing the pointer; no numeric version comparison.
  const entries = [latest, previous].filter(Boolean).map(e => inspectBuild(releases, e.version, e.channel));
  if (previous && latest.version === previous.version) throw new Error('Current and previous build must be distinct.');
  const file = safePath(releases, path.join(releases, RECORD));
  const temporary = safePath(releases, `${file}.tmp-${process.pid}`);
  const record = { schemaVersion: 1, recordedAt: new Date().toISOString(), latest: entries[0], previous: entries[1] ?? null };
  fs.writeFileSync(temporary, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  try { fs.renameSync(temporary, file); } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  return record;
}
export function recordBuild(releases, version, channel, before = readRecord(releases)) {
  return writeRecord(releases, { version, channel }, before?.latest.version === version ? before.previous : before?.latest);
}
