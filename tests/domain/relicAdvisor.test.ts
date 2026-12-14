import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, judgeRelic, relicPicksByPiece, relicPool, seasonPool, type AdvisorCharacter } from '@/domain/relics/advisor';
import { bundledGameData } from '@/domain/gameData';
import { relicData } from '@/domain/relics/relics';
import gameTables from '@data/game/game-tables.json';

const recs = (gameTables as unknown as { recommendations: Record<string, { substats: string[] }> }).recommendations;
const gd = bundledGameData();
// The role comes from the character's build recommendation (first recommended build, as in the app without a chosen build).
const who = (id: string): AdvisorCharacter => advisorCharacter(id, recs[id]?.substats ?? null, buildRoleOf(gd, null, id))!;
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
// 5.0.136: the default pool is now the newest world + General; these ranking tests keep checking the live season's 16 pieces on their own.
const slotOf = (id: string, slot: 'weapon' | 'armor' | 'accessory', opts = {}) => adviseRelics(who(id), { pool: seasonPool(), ...opts }).find((s) => s.slot === slot)!;

describe('relic advisor pool', () => {
  it('uses only the live season pieces and never a Sortie piece', () => {
    const pool = seasonPool();
    expect(pool).toHaveLength(16);
    expect(pool.every((i) => !i.sortieOnly && i.newInSeason === 'disaster_s05')).toBe(true);
  });
});

describe('R1 attribute and R2 talent / card type (the game card filters)', () => {
  it('R1: the Crown reaches Justice Attack cards: fits Rossweisse, no for a Void combatant; the max HP cost is shown, not ranked', () => {
    const crown = relic('eq_ds05_005');
    const ross = judgeRelic(crown, who('rossweisse'));
    expect(ross.fit).toBe('fits');
    expect(ross.lines.find((l) => l.rule === 'R1')?.reason).toMatch(/Justice/);
    expect(ross.costs).toEqual(['Decrease max HP by 10%']);
    const rin = judgeRelic(crown, who('rin'));
    expect(rin.fit).toBe('no');
    expect(rin.lines.find((l) => l.rule === 'R1')?.reason).toMatch(/Justice cards; Rin is Void/);
  });

  it('R2: "for each Bind card stacked" fits Rossweisse because Sword Tassel is a Bind card (any card type)', () => {
    const v = judgeRelic(relic('eq_ds05_007'), who('rossweisse'));
    expect(v.fit).toBe('fits');
    expect(v.reasons[0]).toMatch(/Sword Tassel/);
    expect(judgeRelic(relic('eq_ds05_007'), who('rin')).fit).toBe('no');
  });

  it('R2: "Bind Attack Cards": fits Chizuru (Bind Attack card); no for Rossweisse and Blazebell, whose Bind cards are Skills (the owner, 2026-11-22: Equilux is not a Bind card); no for Rin', () => {
    const fragment = relic('eq_g05_002');
    expect(judgeRelic(fragment, who('chizuru')).fit).toBe('fits');
    const ross = judgeRelic(fragment, who('rossweisse'));
    expect(ross.fit).toBe('no');
    expect(ross.reasons[0]).toMatch(/Skill cards; the piece needs Bind Attack cards/);
    expect(ross.reasons.join(' ')).not.toMatch(/Confirmed in the game/);
    const bela = judgeRelic(fragment, who('blazebell'));
    expect(bela.fit).toBe('no');
    expect(bela.reasons).toEqual([]); // the only reason would restate the support role, so Why leaves it out
    expect(bela.lines.some((l) => /that is not this build's job/.test(l.reason))).toBe(true);
    // Even as a DPS build her Bind Skills do not count for it.
    const belaDps = judgeRelic(fragment, advisorCharacter('blazebell', recs.blazebell?.substats ?? null, 'dps-atk')!);
    expect(belaDps.fit).toBe('no');
    expect(judgeRelic(fragment, who('rin')).fit).toBe('no');
  });
});

describe('R3-R6 stat, keyword, enemy and team lines', () => {
  // 5.0.139 (changed pin): a kit without Fixed Damage cards no longer stays "unknown": Phantom Dagger's own damage fits it too, by the effect data
  // (basis 1, no keyword match), so the reason differs from Rossweisse's keyword reason.
  it('R4: Phantom Dagger (Fixed Damage) fits Rossweisse because her cards use Fixed Damage; a kit without it fits by its own damage', () => {
    const dagger = judgeRelic(relic('eq_ds05_003'), who('rossweisse'));
    expect(dagger.fit).toBe('fits');
    expect(dagger.basis).toBe(1);
    expect(dagger.reasons[0]).toMatch(/Fixed Damage/);
    const rin = judgeRelic(relic('eq_ds05_003'), who('rin'));
    expect(rin.fit).toBe('fits');
    expect(rin.reasons[0]).not.toBe(dagger.reasons[0]);
    expect(rin.reasons[0]).toMatch(/^Deals separate damage; the hit estimate does not count it, so it ranks after pieces that add to every hit\.$/);
  });

  // 5.0.139 (changed pin): an enemy-dependent line is "Fits if met" with its condition (was "unknown"); the note about the enemy stays.
  it('R5: enemy-dependent lines (Weakness Attack, an enemy with Shield) are "Fits if met", with a note', () => {
    for (const id of ['eq_g05_003', 'eq_ds05_002', 'eq_ds05_004']) {
      const v = judgeRelic(relic(id), who('rossweisse'));
      expect(v.fit, id).toBe('if');
      expect(v.reasons[0], id).toMatch(/^(Only works |Deals separate damage |[A-Z].* deal about \d+(\.\d)?% more damage)/);
      expect(v.unconfirmed.join(' ')).toMatch(/enemy/);
    }
  });

  it('R6: team lines never count for the wearer', () => {
    // 2026-12-12: eq_g05_006 (Pendant of Balance) left the list: the game's current wording has no ally in it ("When an Attack Card is used, 20% Fixed Shield"),
    // so it is the wearer's own Shield line, not a team line (item 7).
    for (const id of ['eq_ds05_001', 'eq_ds05_006', 'eq_g05_007', 'eq_g05_008']) expect(judgeRelic(relic(id), who('rossweisse')).fit, id).toBe('team');
    expect(judgeRelic(relic('eq_g05_006'), who('rossweisse')).fit).not.toBe('team');
  });

  it('R3: a stat line fits when the stat is in the game list or the Crit tag applies, and is unknown otherwise (synthetic piece)', () => {
    const synthetic = { ...relic('eq_ds05_005'), id: 'x', cardFilters: [], stackTalents: [], lines: [{ text: '+10% Critical Damage', scope: 'self', kinds: ['crit'], keywords: [], structuredTargets: [], stats: [{ stat: 'critDmg', value: 10 }] }] } as unknown as ReturnType<typeof relic>;
    expect(judgeRelic(synthetic, who('rossweisse')).lines[0]).toMatchObject({ fit: 'fits', rule: 'R3' });
    // 5.0.138: for a damage dealer with a kit the estimate decides (Crit DMG raises the average hit), so the game's list no longer matters.
    expect(judgeRelic(synthetic, { ...who('rossweisse'), relicTags: [], validStats: ['atkPct'] }).lines[0]).toMatchObject({ fit: 'fits', rule: 'R3' });
    // Without a kit to measure on (an id the card data does not know) the old rule stays: the game's recommended list or the Crit tag.
    const noKit = { ...who('rossweisse'), id: 'no-kit', relicTags: [] as string[] };
    expect(judgeRelic(synthetic, { ...noKit, validStats: ['atkPct'] }).lines[0]).toMatchObject({ fit: 'unknown', rule: 'R3' });
    expect(judgeRelic(synthetic, { ...noKit, validStats: ['critDmg'] }).lines[0]).toMatchObject({ fit: 'fits', rule: 'R3' });
  });
});

describe('R7 ranking, R8 alternatives, R9 pieces that do not stack', () => {
  it("Rossweisse: Crown, Phantom Dagger and Overloaded Power Engine (the Fragment is not hers: Equilux is not a Bind card, the owner 2026-11-22)", () => {
    const weapon = slotOf('rossweisse', 'weapon');
    const armor = slotOf('rossweisse', 'armor');
    const acc = slotOf('rossweisse', 'accessory');
    expect(armor.pick?.item.name).toBe('Crown of Corruption');
    expect(acc.pick?.item.name).toBe('Overloaded Power Engine');
    // 5.0.138: a damage dealer's pieces are ranked by the effect gain only. No season weapon has an effect that adds to her damage, so the fit decides (Phantom Dagger, "fits");
    // Needle (a Weakness Attack effect, not ranked with the switch off) has no usable effect and is not the pick.
    expect(weapon.pick?.item.name).toBe('Phantom Dagger');
    expect(weapon.pick?.fit).toBe('fits');
    // 1.7: the alternatives are only pieces that would be accepted as a pick (at most 5); Needle (unknown) and a piece that does not fit are not listed,
    // but their verdicts still say what they are.
    // (5.0.139: Needle is "Fits if met" now, still never a regular pick or an alternative.)
    expect(judgeRelic(relic('eq_g05_003'), who('rossweisse')).fit).toBe('if');
    expect(judgeRelic(relic('eq_g05_002'), who('rossweisse')).fit).toBe('no');
    expect(weapon.alternatives.find((a) => a.item.name === 'Needle of the Severed Overseer')).toBeUndefined();
    expect(weapon.alternatives.find((a) => a.item.id === 'eq_g05_002')).toBeUndefined();
    expect(weapon.alternatives.length).toBeLessThanOrEqual(5);
    for (const a of weapon.alternatives) {
      expect(['fits', 'partial']).toContain(a.fit);
      expect(a.reasons.length + a.unconfirmed.length).toBeGreaterThan(0);
    }
  });

  it('a Bind-Attack combatant (Chizuru) gets the Fragment as the weapon', () => {
    // 5.0.138: the season pool has no always-on weapon effect, so the gains tie at 0 and the fit decides.
    const weapon = slotOf('chizuru', 'weapon');
    expect(weapon.pick?.item.name).toBe('Fragment of Condensed Radiance');
    expect(weapon.pick?.fit).toBe('fits');
    // 1.7: a "Fits if met" piece is not an acceptable alternative, so it is not listed (5.0.139: its verdict is 'if', was 'unknown').
    expect(judgeRelic(relic('eq_g05_003'), who('chizuru')).fit).toBe('if');
    expect(weapon.alternatives.find((a) => a.item.id === 'eq_g05_003')).toBeUndefined();
  });

  it('says "no good fit" instead of inventing one when no piece of the slot fits or helps in any tier', () => {
    // 1.7: a slot with a fallback (Rin's armor) is no longer empty; "no good fit" is only for a slot where even the fallback tiers find nothing.
    const rinArmor = slotOf('rin', 'armor');
    expect(rinArmor.pick?.fallback).toBeTruthy();
    expect(rinArmor.noGoodFit).toBe(false);
    // RFS-17 for a kit without 0-cost Attack cards cannot trigger: no regular pick, no fallback, nothing listed.
    const weapon = adviseRelics(who('renoa'), { pool: [relic('eq_pub_003')] }).find((s) => s.slot === 'weapon')!;
    expect(weapon.pick).toBeNull();
    expect(weapon.noGoodFit).toBe(true);
    expect(weapon.alternatives).toEqual([]);
  });

  it('a piece that does not stack (Runic Hammer) is flagged; when another combatant has it, a support still gets alternatives', () => {
    expect(judgeRelic(relic('eq_ds05_001'), who('rossweisse')).noStack).toBe(true);
    const support = who('adelheid');
    expect(support.isSupport).toBe(true);
    const free = slotOf('adelheid', 'weapon');
    if (free.pick?.item.id === 'eq_ds05_001') {
      const taken = slotOf('adelheid', 'weapon', { taken: new Set(['eq_ds05_001']) });
      expect(taken.pick?.item.id).not.toBe('eq_ds05_001');
      // 1.7: the taken piece stays listed in `held` (the "already has" box); it is not an alternative (alternatives come from the usable pieces).
      // In this season-only pool a support may have no other piece, so the slot can be empty (the pool-wide pick is tested in fallback138).
      expect(taken.held.some((a) => a.item.id === 'eq_ds05_001')).toBe(true);
      expect(taken.alternatives.some((a) => a.item.id === 'eq_ds05_001')).toBe(false);
    }
    // a piece that stacks stays available even when another combatant has it
    const crown = slotOf('rossweisse', 'armor', { taken: new Set(['eq_ds05_005']) });
    expect(crown.pick?.item.name).toBe('Crown of Corruption');
  });

  it('the role follows the build: team lines are picks only for a support build, and the chosen build decides (the owner, 2026-11-22)', () => {
    expect(who('rossweisse').role).toBe('dps');
    expect(slotOf('rossweisse', 'weapon').pick?.lines.some((l) => l.rule === 'R6')).toBe(false);
    // Owen's recommended build (the game's) is a Support build; with a damage build of his own chosen he is judged as a DPS.
    expect(who('mika').role).toBe('support');
    expect(who('owen').role).toBe('support'); // the game calls Owen offense-focused (C9) but his default play style is a Support one (C11)
    const dpsLite = { id: 'custom-mika-dps', characterId: 'mika', role: 'dps-atk' };
    const account = { characters: { mika: { activeProfileId: dpsLite.id } }, customProfiles: [dpsLite] };
    expect(advisorCharacter('mika', recs.mika?.substats ?? null, buildRoleOf(gd, account, 'mika'))!.role).toBe('dps');
    const slots = adviseRelics(who('adelheid'));
    expect(slots.some((s) => s.pick?.lines.some((l) => l.rule === 'R6' && l.fit === 'fits'))).toBe(true);
    expect(slots.every((s) => !s.pick || !s.pick.reasons[0]?.startsWith('Support: '))).toBe(true);
  });

  it('support builds never get a personal-damage relic as a pick (Blazebell has Bind cards but is a support)', () => {
    const damageOnly = (v: { lines: { rule: string; fit: string }[] }) => v.lines.every((l) => l.rule === 'cost' || (l.rule === 'role' && l.fit === 'no'));
    for (const id of Object.keys(recs)) {
      const c = who(id);
      if (c.role !== 'support') continue;
      for (const s of adviseRelics(c)) {
        if (!s.pick) continue;
        expect(damageOnly(s.pick)).toBe(false);
        expect(s.pick.lines.some((l) => l.fit === 'fits' && (l.rule === 'R6' || l.rule === 'role'))).toBe(true);
      }
    }
    const bela = adviseRelics(who('blazebell'));
    expect(bela.map((s) => s.pick?.item.id)).not.toContain('eq_g05_002');
    expect(bela.map((s) => s.pick?.item.id)).not.toContain('eq_ds05_007');
  });

  it('Rossweisse is not suggested the Fragment (the owner, 2026-11-22); her DPS picks say "DPS:"', () => {
    const weapon = slotOf('rossweisse', 'weapon');
    expect(weapon.pick?.item.id).not.toBe('eq_g05_002');
    if (weapon.pick) expect(weapon.pick.reasons[0]).not.toMatch(/^DPS: /);
  });

  it('judges every one of the 40 combatants against every season piece without error', () => {
    for (const id of Object.keys(recs)) for (const s of adviseRelics(who(id))) expect(s.pick === null || s.pick.item.slot === s.slot).toBe(true);
  });
});

describe('which combatants a piece is suggested for (Relics page)', () => {
  it('lists the combatants whose pick the piece is, from the same advice the character page shows', () => {
    const by = relicPicksByPiece((id) => recs[id]?.substats ?? null, { pool: seasonPool() });
    expect(by.get('eq_ds05_005')).toContain('Rossweisse'); // Crown of Corruption
    expect(by.get('eq_g05_002')).toContain('Chizuru'); // Fragment of Condensed Radiance: Chizuru has a Bind Attack card
    expect(by.get('eq_g05_002')).not.toContain('Rossweisse');
    // 5.0.138: Rossweisse's weapon here is Phantom Dagger (a fit; no season weapon has an effect gain), not Needle (its Weakness effect is not ranked).
    expect(by.get('eq_ds05_003')).toContain('Rossweisse');
    expect(by.get('eq_g05_003') ?? []).not.toContain('Rossweisse');
    expect(by.get('eq_ds05_007')).toEqual(expect.arrayContaining(['Rossweisse', 'Chizuru'])); // Overloaded Power Engine
    // every name returned is a combatant that really has the piece as a pick
    for (const [id, names] of by) for (const n of names) expect(seasonPool().some((i) => i.id === id), n).toBe(true);
    // the default pool is the newest Chaos world + General: every pick is in it
    const wide = new Set(relicPool('newest').map((i) => i.id));
    for (const id of relicPicksByPiece((cid) => recs[cid]?.substats ?? null).keys()) expect(wide.has(id), id).toBe(true);
  });
});
