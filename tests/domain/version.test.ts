import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Until 5.0.x the version followed the game patch (<season>.<chapter>.<release>). From the public release
// on (the owner, 2026-10-23) versions are the app's own ("Version 1.0 - Rossweisse", named after the banner
// character; npm run release:prepare), so only the format and the dated game note are checked.
describe('app version', () => {
  it('is major.minor.patch (or a -beta.YYMMDDHHMM prerelease), and the game data says which game version it is for', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    const meta = JSON.parse(readFileSync('data/game/meta.json', 'utf8')) as { gameState: string; dataVersion: string };
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+(-beta\.\d{10})?$/);
    expect(meta.gameState).toMatch(/game patch of \d{4}-\d{2}-\d{2} \(official patch notes date\)/);
    expect(meta.dataVersion).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
  });
});
