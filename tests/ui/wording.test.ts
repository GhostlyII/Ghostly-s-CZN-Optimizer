import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

// Partner promotion is "Promotion" / "P5" in the game; the app used to show "A5" (ascension).
it('UI shows partner promotion as P, never A', () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) {
        fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
          if (/\bA\$?\{[^}]*\.ascend\}/.test(line)) offenders.push(`${path.relative('.', p)}:${i + 1}`);
        });
      }
    }
  };
  walk(path.resolve('src/ui'));
  expect(offenders).toEqual([]);
});
