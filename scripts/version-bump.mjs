// Sets the version for the next internal test build: a beta of the next release, stamped with the Hawaii time,
// e.g. 1.0.0-beta.2612031530 (the owner, 2026-12-03). Public releases use release:prepare with a name.
// Usage: npm run version:bump                          (beta of the next release, stamp = now in Hawaii)
//        npm run version:bump -- --for 1.1.0           (beta of a feature release)
//        npm run version:bump -- 1.0.0-beta.2612031530 (explicit beta; a plain x.y.z is a release: use release:prepare)
//        add --stamp YYMMDDHHMM to fix the stamp
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BETA_VERSION, RELEASE_VERSION, displayVersion, hstStamp, nextBetaVersion, setVersionEverywhere } from './version-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function bump(appRoot, argv, now = new Date()) {
  const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
  const opt = name => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
  const explicit = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
  if (explicit && RELEASE_VERSION.test(explicit)) throw new Error(`${explicit} is a release version. Use: npm run release:prepare -- ${explicit} <Release name>`);
  const version = explicit ?? nextBetaVersion(pkg.version, opt('stamp') ?? hstStamp(now), opt('for'));
  if (!BETA_VERSION.test(version)) throw new Error('Usage: npm run version:bump [-- --for <x.y.z>] [-- --stamp YYMMDDHHMM]');
  setVersionEverywhere(appRoot, version);
  return { from: pkg.version, version, display: displayVersion(version, pkg.releaseName) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const r = bump(root, process.argv.slice(2));
    console.log(`${r.from} -> ${r.version}  (${r.display}). Now: npm test, commit, npm run build.`);
  } catch (error) { console.error(error.message); process.exit(1); }
}
