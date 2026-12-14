// Version scheme (the owner, 2026-12-03): releases are 1.0.0, 1.0.1, 1.1.0 ...; beta/test builds are semver prereleases
// <next release>-beta.<YYMMDDHHMM> with the stamp in Hawaii time (1.0.0-beta.2612031530). No password or key is touched here.
import fs from 'node:fs';
import path from 'node:path';

export const RELEASE_VERSION = /^\d+\.\d+\.\d+$/;
export const BETA_VERSION = /^\d+\.\d+\.\d+-beta\.\d{10}$/;
/** Any version a build may carry: a release, or a beta of the next release. */
export const BUILD_VERSION = /^\d+\.\d+\.\d+(?:-beta\.\d{10})?$/;
/** Version text as it can appear in a file name or a changelog heading (same shape, no anchors). */
export const BUILD_VERSION_SOURCE = String.raw`\d+\.\d+\.\d+(?:-beta\.\d{10})?`;

export const isBeta = version => BETA_VERSION.test(version);

/** YYMMDDHHMM in Pacific/Honolulu (HST, no daylight saving). */
export function hstStamp(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Honolulu', hourCycle: 'h23', year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date).map(p => [p.type, p.value]));
  return `${parts.year}${parts.month}${parts.day}${parts.hour}${parts.minute}`;
}

/** The release a beta stamp is for, e.g. "2026-12-03 15:30". */
export function stampText(stamp) {
  const m = /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(stamp);
  return m ? `20${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : '';
}

/**
 * The beta version for the next build. `current` is the version in package.json; `target` optionally names the release
 * the beta is for (e.g. 1.1.0 for a feature release). Without it: a beta keeps its release; a release 1.0.0 -> 1.0.1;
 * the old 5.x test numbering (before the 1.0 scheme) -> 1.0.0.
 */
export function nextBetaVersion(current, stamp, target) {
  if (!/^\d{10}$/.test(stamp)) throw new Error(`Bad beta stamp: ${stamp}`);
  let base = target;
  if (!base) {
    const m = /^(\d+)\.(\d+)\.(\d+)(-beta\.\d{10})?$/.exec(current);
    if (!m) throw new Error(`Cannot read the current version: ${current}`);
    if (Number(m[1]) >= 5) base = '1.0.0';
    else if (m[4]) base = `${m[1]}.${m[2]}.${m[3]}`;
    else base = `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
  }
  if (!RELEASE_VERSION.test(base)) throw new Error(`Release version must be major.minor.patch: ${base}`);
  return `${base}-beta.${stamp}`;
}

/** Semver order, with the old 5.x test numbering sorted below every new-scheme version. Negative: a before b. */
export function compareVersions(a, b) {
  const parse = v => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(v);
    if (!m) throw new Error(`Not a version: ${v}`);
    return { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [], legacy: Number(m[1]) >= 5 };
  };
  const x = parse(a), y = parse(b);
  if (x.legacy !== y.legacy) return x.legacy ? -1 : 1;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] - y.n[i];
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/** "Release 1.0 - Dahlia" / "Beta 1.0.0 (2026-12-03 15:30) - Dahlia" (same wording the app shows). */
export function displayVersion(version, name = '') {
  const tail = name ? ` - ${name}` : '';
  const m = /^(\d+\.\d+\.\d+)-beta\.(\d{10})$/.exec(version);
  if (m) return `Beta ${m[1]} (${stampText(m[2])})${tail}`;
  return `Release ${version.replace(/\.0$/, '')}${tail}`;
}

/** Writes `version` (and optionally the release name) into the five files that carry it. Everything is checked before any write. */
export function setVersionEverywhere(root, version, releaseName) {
  if (!BUILD_VERSION.test(version)) throw new Error(`Not a build version: ${version}`);
  const updates = [];
  const edit = (rel, fn) => {
    const p = path.join(root, rel);
    const before = fs.readFileSync(p, 'utf8');
    const after = fn(before);
    if (after === before) throw new Error(`${rel}: nothing changed`);
    updates.push({ path: p, after });
  };
  edit('package.json', s => {
    const pkg = JSON.parse(s);
    const out = {};
    for (const [key, value] of Object.entries(pkg)) {
      if (key === 'releaseName') continue;
      out[key] = key === 'version' ? version : value;
      if (key === 'version' && (releaseName || pkg.releaseName)) out.releaseName = releaseName || pkg.releaseName;
    }
    return JSON.stringify(out, null, 2) + '\n';
  });
  edit('src-tauri/tauri.conf.json', s => s.replace(/"version": "[^"]+"/, `"version": "${version}"`));
  edit('src-tauri/Cargo.toml', s => s.replace(/^version = "[^"]+"/m, `version = "${version}"`));
  edit('package-lock.json', s => {
    const lock = JSON.parse(s);
    if (!lock.packages?.['']) throw new Error('package-lock.json: root package is missing');
    lock.version = version;
    lock.packages[''].version = version;
    return JSON.stringify(lock, null, 2) + '\n';
  });
  edit('src-tauri/Cargo.lock', s => s.replace(/(name = "ghostly-czn-optimizer"\r?\nversion = ")[^"]+("\r?\n)/, `$1${version}$2`));
  for (const update of updates) fs.writeFileSync(update.path, update.after);
}
