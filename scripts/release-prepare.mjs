// Sets the release version and name everywhere in one step (the owner, 2026-10-23: releases are named after the
// banner character, e.g. "Version 1.0 - Rossweisse"; sub-versions for bug fixes and features).
// Usage: npm run release:prepare -- 1.0.0 Rossweisse      (then npm run build:release)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASE_VERSION, displayVersion, setVersionEverywhere } from './version-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [version, ...nameParts] = process.argv.slice(2);
const name = nameParts.join(' ').trim();
if (!RELEASE_VERSION.test(version ?? '') || !name) {
  console.error('Usage: npm run release:prepare -- <major.minor.patch> <Release name>   e.g. 1.0.0 Rossweisse');
  process.exit(1);
}
setVersionEverywhere(root, version, name);
console.log(`${displayVersion(version, name)}. Now run: npm run build:release (developer helpers off)`);
