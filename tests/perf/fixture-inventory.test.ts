import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { buildExport } from '@/domain/io/exportFormat';
import { emptyAccount } from '@/persistence/schema';

// Helper for end-to-end performance runs (scripts/screenshots.mjs): writes a large generated
// inventory as an app export file. Runs only with CZNO_MAKE_INVENTORY=<output path>.
const out = process.env.CZNO_MAKE_INVENTORY;

describe.runIf(!!out)('end-to-end fixture', () => {
  it('writes a 2000-fragment inventory export', () => {
    const gd = bundledGameData();
    const inventory = generateFragments(gd, { count: 2000, seed: 2006, idPrefix: 'e2e', levels: 'max' });
    const text = JSON.stringify(buildExport('inventory', { ...emptyAccount(), inventory }, gd));
    writeFileSync(out!, text, 'utf8');
    expect(inventory).toHaveLength(2000);
  });
});
