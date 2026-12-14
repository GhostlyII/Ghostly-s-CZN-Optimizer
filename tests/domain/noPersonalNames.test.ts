import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 5.0.118: the app never names the person who tested it. Information that came from the game is worded as "seen in the game" or "a suggestion".
 * Comments in the source may keep names; strings, JSX text, the changelog, the shown docs and the shipped game data may not.
 */
const root = resolve(__dirname, '..', '..');
const NAME = /\bRon(?:'s|’s)?\b/;

function walk(dir: string, exts: string[], out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((x) => p.endsWith(x))) out.push(p);
  }
  return out;
}

/** Source without block comments and line comments (a `//` inside a string such as a URL is kept: it must follow whitespace or start a line). */
function withoutComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
}

describe('no personal names in what the app shows', () => {
  it('source strings and JSX text (comments excluded) do not name the owner', () => {
    const hits: string[] = [];
    for (const f of walk(join(root, 'src'), ['.ts', '.tsx'])) {
      withoutComments(readFileSync(f, 'utf8')).split('\n').forEach((line, i) => {
        if (NAME.test(line)) hits.push(`${f.slice(root.length + 1)}:${i + 1}: ${line.trim().slice(0, 100)}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('the changelog and the docs the app shows do not name the owner', () => {
    for (const f of ['CHANGELOG.md', 'LIMITATIONS.md', 'DATA_MAINTENANCE.md', 'OPTIMIZATION.md']) {
      expect(NAME.test(readFileSync(join(root, 'docs', f), 'utf8')), f).toBe(false);
    }
  });

  it('the shipped game data (data/game) does not name the owner', () => {
    for (const f of walk(join(root, 'data', 'game'), ['.json'])) {
      expect(NAME.test(readFileSync(f, 'utf8')), f.slice(root.length + 1)).toBe(false);
    }
  });
});
