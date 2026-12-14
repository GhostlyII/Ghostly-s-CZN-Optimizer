import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { applyImport, planImport } from '@/domain/io/importer';
import { emptyAccount, parseAccount } from '@/persistence/schema';

/**
 * Checks a real hub-czn export end to end. Opt-in, because the file is personal data and is not
 * part of the project: set CZNO_HUBCZN_FILE to the export's path, e.g.
 *   $env:CZNO_HUBCZN_FILE = 'C:\path\memory_fragments_20261012_174646.json'; npx vitest run hubczn-real
 */
const file = process.env.CZNO_HUBCZN_FILE;

describe.skipIf(!file)('real hub-czn export', () => {
  it('imports pieces, characters and partners without corrupting the account', () => {
    const gd = bundledGameData();
    const text = readFileSync(file!, 'utf8');
    const raw = JSON.parse(text);
    const res = planImport(gd, emptyAccount(), text, file!.split(/[\\/]/).pop()!);
    if (!res.ok) throw new Error(res.error);
    const plan = res.plan;
    expect(plan.format).toBe('hub-czn');

    const invalid = plan.items.filter((i) => i.status === 'invalid');
    const reasons = new Map<string, number>();
    for (const i of invalid) for (const e of i.errors ?? []) reasons.set(e, (reasons.get(e) ?? 0) + 1);
    const equipped = plan.items.filter((i) => i.incoming?.equippedBy).length;
    console.log(
      JSON.stringify(
        {
          piecesInFile: raw.inventory.piece_items.length,
          counts: plan.counts,
          equippedPieces: equipped,
          invalidReasons: Object.fromEntries(reasons),
          ownedCharacters: plan.ownedCharacters?.length,
          partnerCards: plan.partners?.length,
          partnerAssignments: Object.keys(plan.partnerAssignments ?? {}).length,
          messages: plan.messages,
        },
        null,
        2,
      ),
    );

    const { account: after, summary } = applyImport(emptyAccount(), plan, { mode: 'merge', identical: 'add', importEquipment: true });
    console.log(JSON.stringify({ summary, partnersStored: after.partners.length, charactersWithPartner: Object.values(after.characters).filter((c) => c.partnerInstanceId).length }, null, 2));
    // The result must be a document that loads again.
    expect(() => parseAccount(JSON.parse(JSON.stringify(after)))).not.toThrow();
    // A second import of the same file changes nothing and duplicates nothing.
    const again = planImport(gd, after, text, 'again.json');
    if (!again.ok) throw new Error(again.error);
    expect(again.plan.counts.new).toBe(0);
    // Personal fields from the file are not stored.
    const saved = JSON.stringify(after);
    expect(saved).not.toContain(String(raw.characters.user.auth_id));
    expect(saved).not.toContain(String(raw.characters.user.nickname));
  });
});
