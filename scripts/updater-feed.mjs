// Shared helpers for the 1.0 updater release scripts (release-sign.mjs, release-publish.mjs, export-public.mjs).
// Nothing here reads, stores or asks for a password or a private key.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const REPO = 'GhostlyII/Ghostly-s-CZN-Optimizer';
export const REPO_URL = `https://github.com/${REPO}`;
export const PLACEHOLDER_KEY = /^\s*PLACEHOLDER/i;

export const exeName = version => `Ghostlys-CZN-Optimizer-${version}.exe`;
export const tagOf = version => `v${version}`;
/** The two feeds the app reads (src-tauri/src/updater.rs holds the same addresses): Stable = newest full release, Beta = the fixed `beta` prerelease. */
export const BETA_TAG = 'beta';
export const feedUrl = channel => channel === 'beta' ? `${REPO_URL}/releases/download/${BETA_TAG}/latest.json` : `${REPO_URL}/releases/latest/download/latest.json`;
export const downloadUrl = version => `${REPO_URL}/releases/download/${tagOf(version)}/${exeName(version)}`;
export const sha256Hex = data => crypto.createHash('sha256').update(data).digest('hex');

/** The public key text from src-tauri/updater-public.key, or null while it is still the placeholder. */
export function readPublicKey(file) {
  if (!fs.existsSync(file)) return null;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('#'));
  return !line || PLACEHOLDER_KEY.test(line) ? null : line;
}

/** The changelog entry for one version: its date and plain-text items (markdown marks removed, long ones shortened). */
export function changelogEntry(text, version) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(l => new RegExp(`^##\\s+v?${version.replace(/\./g, '\\.')}(?=\\s|$)`).test(l.trim()));
  if (start < 0) return null;
  const head = /^##\s+v?\d+(?:\.\d+)*(?:-beta\.\d+)?\s*(?:[-–]\s*(.+))?$/.exec(lines[start].trim());
  const items = [];
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line.trim())) break;
    const m = /^[-*]\s+(.+)$/.exec(line.trim());
    if (m) items.push(plain(m[1]));
  }
  return { date: head?.[1]?.trim() ?? '', items: items.slice(0, 8) };
}
function plain(text) {
  const t = text.replace(/\*\*/g, '').replace(/`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
  return t.length > 220 ? `${t.slice(0, 217).trimEnd()}...` : t;
}

/** latest.json: what the app's update check reads. `signature` is the text of the .sig file `tauri signer sign` wrote. */
export function buildFeed({ version, date, notes, exeBytes, signature }) {
  return {
    version,
    date: date || new Date().toISOString().slice(0, 10),
    notes,
    url: downloadUrl(version),
    sha256: sha256Hex(exeBytes),
    signature: signature.trim(),
  };
}

/**
 * Checks a Tauri/minisign signature (both are base64 of minisign's text files) the way the app does, so a wrong key or
 * file is caught before publishing. Returns true or false; never throws on bad input.
 */
export function verifyMinisign(data, signatureB64, publicKeyB64) {
  try {
    const sigLines = Buffer.from(signatureB64.trim(), 'base64').toString('utf8').split(/\r?\n/);
    const keyLines = Buffer.from(publicKeyB64.trim(), 'base64').toString('utf8').split(/\r?\n/);
    const sig = Buffer.from(sigLines[1], 'base64'); // 2 bytes algorithm, 8 bytes key id, 64 bytes signature
    const key = Buffer.from(keyLines[1], 'base64'); // 2 bytes algorithm, 8 bytes key id, 32 bytes key
    if (sig.length !== 74 || key.length !== 42 || !sig.subarray(2, 10).equals(key.subarray(2, 10))) return false;
    const prehashed = sig.toString('latin1', 0, 2) === 'ED';
    if (!prehashed && sig.toString('latin1', 0, 2) !== 'Ed') return false;
    const message = prehashed ? crypto.createHash('blake2b512').update(data).digest() : data;
    const publicKey = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]), format: 'der', type: 'spki' });
    return crypto.verify(null, message, publicKey, sig.subarray(10));
  } catch {
    return false;
  }
}

/**
 * Why a file must never be copied into the public export, or null. Signing keys and anything that looks like one are refused;
 * the two public key files (the real one and the test fixture) are the only .key files allowed, and are still read to be sure.
 */
const ALLOWED_PUBLIC = new Set(['src-tauri/updater-public.key', 'src-tauri/tests/fixtures/TEST-public.key']);
const PRIVATE_KEY_TEXT = /encrypted\s+secret\s+key|BEGIN [A-Z ]*PRIVATE KEY/i;
export function signingFileProblem(file, readText) {
  const rel = file.replace(/\\/g, '/');
  const base = rel.split('/').pop();
  const keyLike = /\.(key|pem|p12|pfx|jks|keystore)$/i.test(base) || /(^|[._-])(secret|private)[._-]?key/i.test(base) || /^czn-updater/i.test(base);
  if (keyLike && !ALLOWED_PUBLIC.has(rel)) return `${rel}: key or signing file`;
  const text = readText();
  if (text == null) return null;
  if (PRIVATE_KEY_TEXT.test(text)) return `${rel}: contains a private key`;
  // A tauri key file is base64 of the minisign text; check each long single-line base64 blob once.
  for (const blob of text.match(/[A-Za-z0-9+/=]{60,}/g) ?? []) {
    try {
      if (PRIVATE_KEY_TEXT.test(Buffer.from(blob, 'base64').toString('utf8'))) return `${rel}: contains an encoded private key`;
    } catch { /* not base64 */ }
  }
  return null;
}

/** Plain argument parser: --flag, --name value. */
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) { out[a.slice(2)] = next; i++; } else out[a.slice(2)] = true;
  }
  return out;
}

export const releaseFolder = (root, version) => path.join(root, 'release-tauri', version);
