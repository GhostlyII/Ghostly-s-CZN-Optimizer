import { beforeEach, describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, attackPlayExamples, canBeRegularPick, utilityWhat, whenPhrase, buildRoleOf, clearRelicAdvisorCache, judgeRelic, relicPool, type AdvisorCharacter, type RelicVerdict } from '@/domain/relics/advisor';
import { allCharacterPlay } from '@/domain/relics/characterPlay';
import { relicData, isGeneralRelic, CHAOS_WORLDS } from '@/domain/relics/relics';
import { bundledGameData } from '@/domain/gameData';
import { keywordParts } from '@/domain/relics/relicKeywords';
import { estimateColumn } from '@/domain/relics/damageEstimate';
import { REFERENCE_INPUT, GENERIC_DAMAGE_CRIT, GENERIC_DMG_POOL } from '@/domain/relics/kitGain';
import { kitAbilities, kitOf } from '@/domain/relics/kit';

// 5.0.139 Phase 1: relic fit by kit and play style ("Fits if met", "Utility"), the compare with the pick, wording fixes.
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const OBSIDIAN = 'eq_pub_006';
const RAGE = 'eq_arena_009';
const NEEDLE = 'eq_g05_003';
const SECOND_METHOD = 'eq_pub_001';
const GASTRONOMICON = 'eq_pub_002';
const GAS_MASK = 'eq_pub_017';
const DICE = 'eq_pub_043';
const ANNOUNCEMENT = 'eq_pub_041';

// Anika's default play style is a support one (GB-C11); these checks judge her as the damage dealer she is on her Damage style.
const ANIKA_DAMAGE = { characters: { anika: { playStyle: 'damage' } }, customProfiles: [] };
const who = (id: string, weakness = false): AdvisorCharacter => advisorCharacter(id, gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, buildRoleOf(gd, ANIKA_DAMAGE, id), null, weakness)!;
const ids = Object.keys(allCharacterPlay()).sort();
const dpsIds = ids.filter((id) => who(id).role === 'dps');
// The support-by-default characters of the older rounds; Owen and Veronica join them by their Support play style (GB-C11) and are checked in gbC11.test.ts.
const supportIds = ids.filter((id) => who(id).role === 'support' && id !== 'owen' && id !== 'veronica');

beforeEach(() => clearRelicAdvisorCache());

/**
 * Pieces a damage dealer's default pool may still leave "Unknown fit" (relic id -> reason, and for how many damage dealers). Empty since the
 * follow-up: damage of its own with no number (Fixed Damage, Counterattack, Mark, Vulnerable) is "fits" or "Fits if met" by the effect data.
 * A new unknown piece fails the test.
 */
const EXPECTED_UNKNOWN: Record<string, { reason: string; count: number }> = {};

describe('sweep: 41 characters x the default pool', () => {
  const pool = relicPool(null);

  it('no damage dealer has an "Unknown fit" piece except the explicit EXPECTED_UNKNOWN ones', () => {
    const seen: Record<string, string[]> = {};
    for (const id of dpsIds) {
      for (const item of pool) {
        const v = judgeRelic(item, who(id));
        if (v.fit === 'unknown') (seen[item.id] ??= []).push(id);
      }
    }
    expect(Object.keys(seen).sort()).toEqual(Object.keys(EXPECTED_UNKNOWN).sort());
    for (const [rid, chars] of Object.entries(seen)) expect(chars, `${rid}: ${EXPECTED_UNKNOWN[rid].reason}`).toHaveLength(EXPECTED_UNKNOWN[rid].count);
    // 30 + Dahlia (2026-12-01); game round (C9): the game's own focus wording decides, so Owen (offense-focused) is a damage dealer and Maribell is a damage dealer on her default play style (Shelter Strike)
    expect(dpsIds.length).toBe(30); // C11: Owen and Veronica default to a Support play style (Anika is judged on her Damage style here)
  });

  it('no reason or note says "combatant" (default and all pools, every character)', () => {
    for (const choice of [null, 'all'] as const) {
      for (const id of ids) {
        const c = who(id);
        for (const item of relicPool(choice)) {
          const v = judgeRelic(item, c);
          const texts = [...v.reasons, ...v.unconfirmed, ...v.lines.map((l) => l.reason), ...(v.gain?.notes ?? []), v.estimate ?? ''];
          for (const t of texts) expect(t, `${id} ${item.id}`).not.toMatch(/combatant/i);
        }
        for (const s of adviseRelics(c, { chaos: choice })) {
          for (const v of [s.pick, ...s.alternatives, ...s.situational]) if (v) expect(v.fallbackNote ?? '', `${id} ${s.slot}`).not.toMatch(/combatant/i);
        }
      }
    }
  });

  it('alternatives are acceptable picks only; the situational list holds at most 3 "Fits if met" pieces (F3: all of them when the pick has no estimate)', () => {
    for (const choice of [null, 'all'] as const) {
      for (const id of ids) {
        for (const s of adviseRelics(who(id), { chaos: choice })) {
          const dps = who(id).role === 'dps';
          for (const a of s.alternatives) {
            if (dps) expect(['if', 'utility', 'no'], `${id} ${s.slot} ${a.item.id}`).not.toContain(a.fit);
            else expect(a.fit).not.toBe('if');
          }
          expect(s.alternatives.length).toBeLessThanOrEqual(5);
          expect(s.situational.length).toBeLessThanOrEqual(3);
          const regular = s.pick && !s.pick.fallback ? s.pick : null;
          // only a damage dealer lists "Fits if met" pieces (F3)
          if (!dps) expect(s.situational, `${id} ${s.slot}`).toEqual([]);
          const estimated = !!regular && (regular.gain?.gain ?? 0) >= 0.05;
          if (dps && !estimated) {
            // F3: no pick, a fallback, or a pick with no estimate: the slot's "Fits if met" pieces with a rounded if-met gain above 0, best first, at most 3, whatever the pick adds.
            const c = who(id);
            // 5.0.140: 'all' advises in the one best world per character (s.world), so the slot's pieces come from that world's pool, not from every world
            const pieces = relicPool(choice === 'all' ? s.world : choice).filter((i) => i.slot === s.slot && i.id !== s.pick?.item.id).map((i) => judgeRelic(i, c)).filter((v) => v.fit === 'if' && Number((v.gain?.ifMet?.gain ?? 0).toFixed(1)) > 0);
            expect(s.situational.length, `${id} ${s.slot}`).toBe(Math.min(3, pieces.length));
            const listed = new Set(s.situational.map((v) => v.item.id));
            expect([...listed].every((x) => pieces.some((p) => p.item.id === x))).toBe(true);
            const unlisted = pieces.filter((p) => !listed.has(p.item.id)).map((p) => p.gain!.ifMet!.gain);
            if (unlisted.length) expect(Math.min(...s.situational.map((v) => v.gain!.ifMet!.gain))).toBeGreaterThanOrEqual(Math.max(...unlisted));
            for (const v of s.situational) {
              const ifPick = s.pick?.fallback && s.pick.fit === 'if' && Number((s.pick.gain?.ifMet?.gain ?? 0).toFixed(1)) > 0 ? s.pick.gain!.ifMet!.gain : null;
              expect(v.ifCompare!.pickGain, `${id} ${s.slot} ${v.item.id}`).toBe(ifPick);
              expect(v.ifCompare!.better).toBe(ifPick === null ? true : Number(v.gain!.ifMet!.gain.toFixed(1)) > Number(ifPick.toFixed(1)));
            }
          }
          // a regular pick is never a piece the estimate has no number for
          // the one rule for a damage dealer's regular pick: a ranked gain of 0.05, a Save Data theme match, or an existing text rule (basis above 0)
          if (regular && dps) {
            expect(canBeRegularPick(regular), `${id} ${s.slot}`).toBe(true);
            expect((regular.gain?.gain ?? 0) >= 0.05 || !!regular.themed || regular.basis > 0, `${id} ${s.slot} ${regular.item.id}`).toBe(true);
            if (regular.noEstimate) expect(regular.themed, `${id} ${s.slot}`).toBe(true);
          }
          for (const v of s.situational) expect(Number(v.gain!.ifMet!.gain.toFixed(1))).toBeGreaterThan(0);
          for (const v of s.situational) {
            expect(v.fit).toBe('if');
            if (estimated) {
              expect(v.ifCompare?.better).toBe(true);
              expect(v.gain!.ifMet!.gain, `${id} ${s.slot} ${v.item.id}`).toBeGreaterThan(regular!.gain?.gain ?? 0);
            }
            expect(s.alternatives.some((a) => a.item.id === v.item.id)).toBe(false);
            expect(v.item.id).not.toBe(s.pick?.item.id);
          }
          // best if-met gain first
          const gains = s.situational.map((v) => v.ifCompare!.ifGain);
          expect(gains).toEqual([...gains].sort((a, b) => b - a));
        }
      }
    }
  });

  it('supports: the picks of all nine support characters (Owen left and Maribell is a damage dealer on her default style, game round) are ordered by team damage on the usual partners, then AP / draw, team survival and the wearer own Shield / Heal (the owner, 2026-12-10)', () => {
    const expected: Record<string, string> = {
      adelheid: 'eq_pub_039 eq_ds05_006 eq_g05_007', // 2026-12-11: the top-player relic usage (tie-break) now prefers Tentacles of a Ruined Age over Harp of Conflict
      blazebell: 'eq_arena_007 eq_ds05_006 eq_g05_008', // 2026-12-12: one Unique per character, so Tentacles + The Final Command is no longer legal
      cassius: 'eq_pub_039 eq_ds05_006 eq_g05_007',
      mika: 'eq_pub_039 eq_ds05_006 eq_g05_007',
      narja: 'eq_arena_007 eq_p_var_006 eq_g05_007',
      nia: 'eq_pub_039 eq_ds05_006 eq_g05_007',
      orlea: 'eq_arena_007 eq_p_var_006 eq_g05_007',
      rei: 'eq_pub_039 eq_ds05_006 eq_g05_007',
      tiphera: 'eq_pub_039 eq_ds05_006 eq_g05_007', // 2026-12-12 (PEAK_AP = 9): the partners' X-cost cards are valued at 9 AP, which moved Tiphera's weapon from Harp of Conflict (eq_arena_007) to Tentacles of a Ruined Age
    };
    expect(supportIds.sort()).toEqual(Object.keys(expected).sort());
    // 5.0.140: the Arena pieces are no longer General (they belong to chaos_07), so they left the default pool. This test pins the 5.0.139 support ORDER logic,
    // so it runs on the old pool (default pool + the Arena pieces). The new filing is tested in chaosFiling140.test.ts.
    // 2026-12-10 (changed pin): the picks follow the team-damage order (supportValue.ts); the old pins were the 5.0.139 order with a fixed-weight tie-break.
    // 2026-12-10 (second round): Blazebell's pin moved with the lowest / expected / highest sizes (The Final Command = 18% expected; Harp of Conflict is counted at the midpoint of its range).
    // 2026-12-10 (third round): Split Design Core's start-of-the-turn condition is timing only (always on), so Mika and Rei now pick it (eq_g05_007) over eq_g05_008.
    // Round 5: with Tentacles selected, the best compatible armor replaces the Kentris drop.
    const oldPool = [...relicPool(null), ...relicData.items.filter((i) => /^eq_arena_\d{3}$/.test(i.id))];
    for (const id of supportIds) expect(adviseRelics(who(id), { pool: oldPool }).map((s) => s.pick?.item.id).join(' '), id).toBe(expected[id]);
  });
});

describe('1.2 damage dealers: the math decides the fit', () => {
  it('Obsidian Sword (plain +12% Damage Amount) fits an Attack scaler with its estimate in the reason', () => {
    const v = judgeRelic(relic(OBSIDIAN), who('anika'));
    expect(v.fit).toBe('fits');
    expect(v.basis).toBe(1);
    // 5.0.141 (changed pin): a Damage Amount piece reads "raises all of {name}'s damage"; the number is still the estimate's.
    expect(v.reasons[0]).toMatch(/^Damage Amount adds about \+\d+\.\d% damage per .+ hit/);
    // the same number the estimate line shows (rule 5)
    expect(v.reasons[0]).toContain(`+${v.gain!.gain.toFixed(1)}%`);
    expect(v.estimate).toContain(`+${v.gain!.gain.toFixed(1)}%`);
  });

  it('a piece the kit can never trigger is "no" with the never-triggers reason, whatever the text said (Second Method without Extra Attacks)', () => {
    const v = judgeRelic(relic(SECOND_METHOD), who('anika'));
    expect(v.fit).toBe('no');
    expect(v.reasons[0]).toBe(v.gain!.neverTriggers);
    expect(v.reasons[0]).toMatch(/has no Extra Attack cards/);
  });

  it('Gastronomicon: "no" for a kit without a 2-Cost Attack Card; with one it is "Fits if met" or fits and names the card that reaches it', () => {
    const none = judgeRelic(relic(GASTRONOMICON), who('fei'));
    expect(none.fit).toBe('no');
    expect(none.reasons[0]).toBe(none.gain!.neverTriggers);
    const v = judgeRelic(relic(GASTRONOMICON), who('anika'));
    expect(['if', 'fits']).toContain(v.fit);
    expect(v.reasons[0]).toMatch(/Reached by .+\./);
    expect(v.reasons[0]).toContain(v.gain!.reachedBy!);
  });

  it('Standard Gas Mask is Utility and names Immunity', () => {
    const v = judgeRelic(relic(GAS_MASK), who('anika'));
    expect(v.fit).toBe('utility');
    expect(v.reasons[0]).toBe("Utility: Immunity; this relic does not add to Anika's damage.");
    expect(v.basis).toBe(0);
  });

  it('Utility names what the piece gives: an Epiphany, a created card, Tenacity Damage (Break)', () => {
    const c = who('anika');
    expect(judgeRelic(relic('eq_pub_035'), c).reasons[0]).toMatch(/^Utility: an Epiphany;/);
    expect(judgeRelic(relic('eq_arena_001'), c).reasons[0]).toMatch(/^Utility: creates Rocket Punch;/);
    expect(judgeRelic(relic('eq_pub_009'), c).reasons[0]).toMatch(/^Utility: Tenacity Damage \(Break\);/);
  });

  it('a created card is named from the line\'s createdCards; a create line without them says "a special card" (13)', () => {
    const real = relic('eq_arena_001');
    expect(real.lines.find((l) => l.kinds.includes('card'))!.createdCards).toEqual(['Rocket Punch']);
    expect(utilityWhat(real)).toContain('creates Rocket Punch');
    const bare = { ...real, lines: real.lines.map((l) => ({ ...l, createdCards: undefined })) };
    expect(utilityWhat(bare)).toContain('creates a special card');
    expect(utilityWhat(bare).join(' ')).not.toMatch(/Rocket Punch/);
  });

  it('Dice of Derangement (+8% Max HP) is "no": the damage does not use Health', () => {
    const v = judgeRelic(relic(DICE), who('anika'));
    expect(v.fit).toBe('no');
    // 5.0.141 (changed pin, same verdict): the no-fit reason names the scaling type and the piece's own number.
    expect(v.reasons[0]).toBe("Anika's damage scales with Attack. This relic's Max HP adds no damage.");
  });

  it('a Defense scaler keeps a +Defense piece as a fit', () => {
    const v = judgeRelic(relic('eq_pub_040'), who('amir'));
    expect(['fits', 'partial']).toContain(v.fit);
  });

  it('Core Disassembler (Tenacity Damage, no number) is "Fits if met" with the condition and the named effect, no gain', () => {
    const v = judgeRelic(relic('eq_ds05_002'), who('anika'));
    expect(v.fit).toBe('if');
    // the line's own frequency stays in the condition
    expect(v.reasons[0]).toBe('Only works when an enemy with Shield is Hit by this unit, once per turn (Tenacity Damage (Break)).');
    expect(v.gain!.ifMet).toBeUndefined();
    expect(v.conditions).toEqual(['when an enemy with Shield is Hit by this unit, once per turn']);
  });

  it('an enemy-state condition keeps its words and its frequency (Shield of Repentance, Eternal Wedge)', () => {
    const rep = judgeRelic(relic('eq_ds05_004'), who('anika'));
    expect(rep.fit).toBe('if');
    expect(rep.conditions).toEqual(['at the end of the turn, all enemies that have Shield, once per battle']);
    // Eternal Wedge: Fixed Damage to "a random enemy possessing DoT effects" is not unconditional, whatever the timing says
    const wedge = judgeRelic(relic('eq_g04_004'), who('anika'));
    expect(wedge.fit).toBe('if');
    expect(wedge.reasons[0]).toMatch(/^Deals separate damage .*a random enemy possessing DoT effects/);
    expect(wedge.reasons[0]).not.toMatch(/^Only works/);
  });
});

describe('damage of its own with no number in the hit estimate', () => {
  const anika = () => who('anika');
  // The Fixed Damage amount from the estimate itself (damageEstimate's procs, one formula): the Hit column of the named card for Anika's build.
  const estimated = (relicId: string, cardName: string) => {
    const c = anika();
    const kit = kitOf(c.id);
    const card = kit.find((k) => k.name === cardName)!;
    const col = estimateColumn(relic(relicId), { ...REFERENCE_INPUT, ...GENERIC_DAMAGE_CRIT, pool: GENERIC_DMG_POOL, egoType: 'RED' }, { name: c.name, kit, card, abilities: kitAbilities(kit, [card, ...kit.filter((k) => k.role === 'epiphany')]), ap: 3, enemies: 1 });
    return { proc: col.procs.find((p) => p.label === 'Fixed Damage')!, hit: col.rows.normal! };
  };

  it('Fixed Damage with a plain number says the amount from the estimate (F4: Moonlight 200%)', () => {
    const moon = judgeRelic(relic('eq_pub_034'), anika());
    expect(moon).toMatchObject({ fit: 'fits', basis: 1, noEstimate: 'own' });
    const { proc, hit } = estimated('eq_pub_034', 'Ignition Slash');
    expect(proc.value).toBe(648); // 200% x the game's damage scale 0.36 x 900 Attack, no Damage Amount / element / crit
    const amount = Math.round(proc.value!);
    const pct = Math.round((proc.value! / hit) * 100);
    expect(moon.ownFixed).toEqual({ amount, percent: pct, card: 'Ignition Slash' });
    expect(moon.reasons[0]).toBe(`Deals separate Fixed Damage: about ${amount} (${pct}% of one Ignition Slash hit). Buffs, debuffs and critical hits do not change it. It triggers on a separate schedule, so it ranks after pieces that add to every hit.`);
    expect(moon.gain!.gain).toBe(0);
  });

  it('a trigger the kit reaches with no outside condition fits (gain 0, basis 1); a Fixed Damage that varies has no number and says so (F4)', () => {
    const tail = 'the hit estimate does not count it, so it ranks after pieces that add to every hit.';
    // Phantom Dagger: 60% for each Cost of the card used, so the estimate has no flat number (value null) and the wording stays the general one.
    const dagger = judgeRelic(relic('eq_ds05_003'), anika());
    expect(estimated('eq_ds05_003', 'Ignition Slash').proc.value).toBeNull();
    expect(dagger.ownFixed).toBeUndefined();
    expect(dagger.reasons[0]).toBe(`Deals separate damage; ${tail}`);
    expect(judgeRelic(relic('eq_pub_005'), anika()).fit).toBe('fits'); // Upgrade Card use
    expect(judgeRelic(relic('eq_pub_012'), anika()).fit).toBe('fits'); // Mark
  });

  it('a trigger that needs the fight or the enemy is "Fits if met" with the condition and the effect named', () => {
    const wild = judgeRelic(relic('eq_p_var_005'), anika());
    expect(wild.fit).toBe('if');
    expect(wild.reasons[0]).toBe('Deals separate damage when taking damage; the hit estimate does not count it.');
    expect(judgeRelic(relic('eq_pub_007'), anika()).reasons[0]).toBe('Deals separate damage when an enemy is defeated; the hit estimate does not count it.');
    expect(judgeRelic(relic('eq_arena_008'), anika()).fit).toBe('if'); // N Shield gains
    expect(judgeRelic(relic('eq_pub_007'), anika()).gain!.ifMet).toBeUndefined(); // no number
  });

  it('a kit that can never reach the trigger is "no" with the never-triggers reason', () => {
    const v = judgeRelic(relic('eq_arena_010'), who('anika')); // Victor's Laurel: Counterattack
    expect(v.fit).toBe('no');
    expect(v.reasons[0]).toBe(v.gain!.neverTriggers);
  });

  it("such a piece is never a regular pick (the owner's rule): an alternative after an estimated pick, else a marked fallback", () => {
    const moon = relic('eq_pub_034'); // accessory
    const withEstimate = relic('eq_pub_031'); // Amorphous Cube
    const both = adviseRelics(anika(), { pool: [moon, withEstimate] }).find((s) => s.slot === 'accessory')!;
    expect(both.pick!.item.id).toBe(withEstimate.id);
    expect(both.pick!.fallback).toBeUndefined();
    expect(both.alternatives.map((a) => a.item.id)).toEqual([moon.id]);
    expect(both.alternatives[0].vsPick).toBeUndefined();
    const alone = adviseRelics(anika(), { pool: [moon] }).find((s) => s.slot === 'accessory')!;
    expect(alone.pick!.item.id).toBe(moon.id);
    expect(alone.pick!.fallback).toBe('indirect');
    const fx = alone.pick!.ownFixed!;
    expect(alone.pick!.fallbackChip).toBe('Fixed Damage');
    expect(alone.pick!.fallbackNote).toBe(`Nothing in this pool adds to every one of Anika's hits; this relic deals separate damage (about ${fx.amount}, ${fx.percent}% of one Ignition Slash hit).`);
    expect(fx.amount).toBe(Math.round(estimated('eq_pub_034', 'Ignition Slash').proc.value!));
    expect(alone.situational).toEqual([]);
    // own damage without a number: the chip is "Own damage" and the note names the effect only
    const dagger = adviseRelics(anika(), { pool: [relic('eq_ds05_003')] }).find((s) => s.slot === 'weapon')!;
    expect(dagger.pick!.fallbackChip).toBe('Own damage');
    expect(dagger.pick!.fallbackNote).toBe("Nothing in this pool adds to every one of Anika's hits; this relic deals separate damage that the hit estimate does not count.");
  });

  it('own damage comes before "Fits if met" before debuff appliers in the fallback; a pick with no number has no comparison on its own row', () => {
    const order = adviseRelics(who('anika'), { pool: [relic('eq_p_sec_007'), relic('eq_pub_034'), relic('eq_p_var_001')] });
    const weaponLike = order.find((s) => s.slot === 'armor')!; // Dark Grip's Claws is a weapon; Mask of Flames armor
    expect(weaponLike.pick!.item.id).toBe('eq_p_sec_007');
    expect(weaponLike.pick!.ifCompare).toBeUndefined();
    expect(weaponLike.situational).toEqual([]);
    // the pick and the alternatives never carry a comparison (F3: only the "In some fights" copies do, and this pool has none)
    for (const s of order) for (const v of [s.pick, ...s.alternatives, ...s.situational]) expect(v?.ifCompare).toBeUndefined();
  });

  it('F3: a slot whose only acceptable pieces are "Fits if met" lists the others under situational with their if-met gain, no estimate compared', () => {
    const slotOf = (pool: string[], slot: string) => adviseRelics(who('anika'), { pool: pool.map(relic) }).find((s) => s.slot === slot)!;
    // Moonlight (Fixed Damage, no estimate) is the marked fallback; the two "Fits if met" pieces are listed with no number to compare against.
    const own = slotOf(['eq_pub_034', 'eq_p_inv_009', 'eq_chr_002'], 'accessory');
    expect(own.pick!.item.id).toBe('eq_pub_034');
    expect(own.pick!.fallback).toBe('indirect');
    expect(own.alternatives).toEqual([]);
    expect(own.situational.map((v) => v.item.id)).toEqual(['eq_p_inv_009', 'eq_chr_002']);
    for (const v of own.situational) {
      expect(v.fit).toBe('if');
      expect(v.ifCompare).toEqual({ pickName: relic('eq_pub_034').name, pickGain: null, ifGain: v.gain!.ifMet!.gain, better: true });
    }
    expect(own.situational[0].gain!.ifMet!.gain).toBeGreaterThanOrEqual(own.situational[1].gain!.ifMet!.gain);
    expect(own.pick!.ifCompare).toBeUndefined();
    // Only "Fits if met" pieces: the best one is the fallback pick and is compared on its own scale (its if-met gain); it is never listed twice.
    const only = slotOf(['eq_g05_003', 'eq_pub_011', 'eq_pub_010'], 'weapon');
    const pickIf = only.pick!.gain!.ifMet!.gain;
    expect(only.pick!.fallback).toBe('indirect');
    expect(only.alternatives).toEqual([]);
    expect(only.situational.map((v) => v.item.id)).not.toContain(only.pick!.item.id);
    expect(only.situational.length).toBe(2);
    for (const v of only.situational) {
      expect(v.ifCompare!.pickGain).toBe(pickIf);
      expect(v.ifCompare!.better).toBe(Number(v.gain!.ifMet!.gain.toFixed(1)) > Number(pickIf.toFixed(1)));
    }
  });

  it('a gain-0 partial from the card-reach check is never a regular pick either', () => {
    const claws = judgeRelic(relic('eq_p_var_001'), who('anika'));
    expect(claws.fit).toBe('partial');
    expect(claws.noEstimate).toBe('reach');
    const slot = adviseRelics(who('anika'), { pool: [relic('eq_p_var_001')] }).find((s) => s.slot === 'weapon')!;
    expect(slot.pick === null || slot.pick.fallback !== undefined).toBe(true);
  });

  it('supports: unknown pieces become "no" (own damage, never triggers) or Utility; only Defense stat lines stay unknown', () => {
    const left = new Set<string>();
    for (const id of supportIds) {
      for (const item of relicPool(null)) {
        const v = judgeRelic(item, who(id));
        if (v.fit === 'unknown') left.add(`${id}|${item.id}`);
      }
    }
    // Two supports instead of three: Owen (offense-focused, game round C9) is a damage dealer now.
    // 5.0.144 data: the default pool (Chaos 10 + General) gained pieces the rip's stage / shop settings put in Chaos 10: Singing Sword (eq_dll_010, now Chaos 4/5/8/10),
    // Verdant Day and its two siblings (eq_sec_011-013, now Chaos 4/7/10) and Regenerative Ribcage (eq_p_nih_004, now in every world = General). Their lines stay unknown for supports.
    expect([...left].map((k) => k.split('|')[1]).sort()).toEqual([
      'eq_pub_040', 'eq_pub_040', 'eq_pub_041', 'eq_pub_041', // 2026-12-12 relic world rules: Singing Sword, Verdant Day + siblings and Regenerative Ribcage left the default pool
    ]);
    const nia = who('nia');
    expect(judgeRelic(relic('eq_pub_012'), nia)).toMatchObject({ fit: 'no' });
    expect(judgeRelic(relic('eq_pub_012'), nia).reasons[0]).toBe("Applies 2 Mark to a random enemy at the start of battle; that is not this build's job."); // 2026-12-12: the reason names what the line does (item 8)
    expect(judgeRelic(relic(GAS_MASK), nia).reasons[0]).toBe("Utility: Immunity; this relic does not add to Nia's Shield or Heal.");
    expect(judgeRelic(relic(GAS_MASK), nia).fit).toBe('utility');
  });
});

describe('pass 2: themes, partial reach, adds-nothing wording', () => {
  it("a Save Data theme match stays a regular pick without an estimate (Sereniel's armor is Shield of Repentance)", () => {
    // 5.0.144 data: Fairy King's Crown (eq_p_sec_006) now drops in every world (General), so it is the better armor in the default pool. The Save Data theme rule is kept
    // on a pool without it: the pieces new in the live season (Shield of Repentance among them).
    expect(adviseRelics(who('sereniel'), { chaos: null }).find((s) => s.slot === 'armor')!.pick!.item.id).toBe('eq_p_sec_006');
    const armor = adviseRelics(who('sereniel'), { pool: relicData.items.filter((i) => i.newInSeason === 'disaster_s05') }).find((s) => s.slot === 'armor')!;
    expect(armor.pick!.item.id).toBe('eq_ds05_004');
    expect(armor.pick!.fallback).toBeUndefined();
    expect(armor.pick!.themed).toBe(true);
    expect(armor.pick!.gain!.gain).toBeLessThan(0.05);
    expect(canBeRegularPick(armor.pick!)).toBe(true);
    // the same piece for a kit without that theme is "Fits if met", not a regular pick
    expect(judgeRelic(relic('eq_ds05_004'), who('anika')).fit).toBe('if');
    expect(canBeRegularPick({ noEstimate: 'own' } as never)).toBe(false);
  });

  it('a text fit turned partial by the card checks with no estimate is marked "reach" (never a regular dps pick) unless a theme matched', () => {
    let reach = 0;
    for (const id of dpsIds) {
      for (const item of relicPool('all')) {
        const v = judgeRelic(item, who(id));
        if (v.fit === 'partial' && (v.gain?.gain ?? 0) < 0.05 && !v.themed) { reach++; expect(v.noEstimate, `${id} ${item.id}`).toBe('reach'); }
      }
    }
    expect(reach).toBeGreaterThan(0);
  });

  it('a crit effect that adds 0 on a capped build says so, never "damage of its own"', () => {
    const base = relic('eq_pub_006');
    const piece = {
      ...base,
      id: 'x-crit-capped',
      cardFilters: [],
      lines: [{ text: 'When attacked, +10% Critical Chance', scope: 'self', kinds: ['crit'], keywords: [], structuredTargets: [] }],
      effects: [{ kind: 'critRate', eff: 'critRate', value: 10, valueType: 'VALUE_COMMON', attrs: [], condition: null, target: 'TARGET_UNIT_OWNER' }],
    } as unknown as typeof base;
    const capped = who('anika');
    capped.build = { weapon: { atk: 900, def: 600, baseDef: 450, critRate: 100, critDmg: 150, elemental: 0, extraDmg: 0, dotDmg: 0 } };
    const v = judgeRelic(piece, capped);
    expect(v.fit).toBe('no');
    expect(v.reasons[0]).toBe("Crit Chance is at the cap on this build, so it adds nothing to Anika's damage.");
    expect(v.reasons[0]).not.toMatch(/damage of its own/);
    // an Attack scaler's damage effect that reaches nothing says "adds nothing", also not "of its own"
    const noGain = { ...piece, id: 'x-dmg-zero', effects: [{ kind: 'damageAmount', eff: 'damageAmount', value: 10, valueType: 'VALUE_COMMON', attrs: [], condition: 'cd_0000_unknown_never_met', target: 'TARGET_UNIT_OWNER', cards: { types: [], talents: [], egoTypes: [], rarity: [], extraOnly: true } }] } as unknown as typeof base;
    expect(judgeRelic(noGain, who('anika')).reasons[0]).not.toMatch(/damage of its own/);
  });

  it('an enemy-state-only condition reads naturally', () => {
    expect(whenPhrase(['enemies with Vulnerable'])).toBe('against enemies with Vulnerable');
    expect(whenPhrase(['a random enemy possessing DoT effects'])).toBe('against a random enemy possessing DoT effects');
    expect(whenPhrase(['attacked'])).toBe('when attacked');
    expect(whenPhrase(['you hit a weakness (Weakness Attack)', 'once per turn'])).toBe('when you hit a weakness (Weakness Attack) and once per turn');
  });

  it('a piece whose if-met gain rounds to 0.0 is not compared and has no number line', () => {
    for (const id of dpsIds) {
      for (const s of adviseRelics(who(id), { chaos: 'all' })) for (const v of s.situational) expect(Number(v.gain!.ifMet!.gain.toFixed(1))).toBeGreaterThan(0);
    }
  });
});

describe('1.3 count triggers fit a play style', () => {
  it('Rage Potion for Sereniel: fits, names her 0-cost / created Attack Cards and says she plays many', () => {
    const v = judgeRelic(relic(RAGE), who('sereniel'));
    expect(v.fit).toBe('fits');
    expect(v.reasons[0]).toMatch(/Homing Laser/);
    expect(v.reasons[0]).toMatch(/plays many Attack Cards/);
    expect(v.reasons[0]).toMatch(/Sereniel plays many Attack Cards \(Homing Laser costs 0, .+\), so this relic triggers often\./);
    // at most three examples, counted in the reason text itself (the examples are separated by ", " inside the brackets)
    const listed = /plays many Attack Cards \((.+)\), so this relic triggers often/.exec(v.reasons[0])![1];
    expect(listed.split(', ').length).toBeLessThanOrEqual(3);
    expect(listed.split(', ').length).toBeGreaterThanOrEqual(2);
    expect(listed.split(', ')[0]).toBe('Homing Laser costs 0');
    // Sereniel has more than three such cards, so the cut is real
    expect(attackPlayExamples('sereniel').length).toBeGreaterThan(3);
    // the estimate itself is the 1-in-5 share, not changed by the sentence
    expect(v.gain!.notes.join(' ')).toMatch(/one in every 5 Attack Card plays/);
  });

  it('a character without 0-cost or created Attack Cards gets no play-style sentence', () => {
    expect(attackPlayExamples('anika')).toEqual([]);
    const v = judgeRelic(relic(RAGE), who('anika'));
    expect(v.fit).toBe('fits');
    expect(v.reasons[0]).not.toMatch(/plays many/);
    expect(v.reasons[0]).toMatch(/^Anika's Attack Cards deal about \d+(\.\d)?% more damage/);
  });
});

describe('1.4 "Fits if met": the condition and the if-met gain', () => {
  it('Needle of the Severed Overseer: "Fits if met" with the switch off, fits with it on', () => {
    const off = judgeRelic(relic(NEEDLE), who('anika'));
    expect(off.fit).toBe('if');
    expect(off.conditions!.join(' ')).toMatch(/enemies weak to /i);
    expect(off.reasons[0]).toMatch(/^Against enemies weak to \w+, Anika's Attack Cards deal about \d+(\.\d)?% more damage\./);
    expect(off.gain!.ifMet!.gain).toBeGreaterThan(0);
    expect(off.gain!.gain).toBeLessThan(0.05);
    expect(off.basis).toBe(0);
    clearRelicAdvisorCache();
    const on = judgeRelic(relic(NEEDLE), who('anika', true));
    expect(on.fit).toBe('fits');
    expect(on.reasons[0]).toMatch(/^Against enemies weak to \w+, Anika's Attack Cards deal about \d+(\.\d)?% more damage\./);
  });

  it('the if-met number is the same function as the ranked one: with the switch on the ranked gain equals the if-met gain', () => {
    const off = judgeRelic(relic(NEEDLE), who('anika')).gain!;
    clearRelicAdvisorCache();
    const on = judgeRelic(relic(NEEDLE), who('anika', true)).gain!;
    expect(on.gain).toBeCloseTo(off.ifMet!.gain, 6);
    expect(on.ifMet).toBeUndefined();
  });

  it('a once-per-turn piece names the frequency, never a cut-off clause', () => {
    const v = judgeRelic(relic('eq_pub_004'), who('anika'));
    const mountain = relic('eq_pub_004');
    expect(mountain.name).toBe('Mountain of Corpses');
    expect(v.fit).toBe('if');
    expect(v.conditions).toEqual(['once per turn']);
    expect(v.reasons[0]).toMatch(/^Once per turn, Anika's Attack Cards deal about \d+(\.\d)?% more damage\./);
  });

  it('a support gets "Fits if met" for an enemy-dependent line, with the condition and no damage number', () => {
    const v = judgeRelic(relic(NEEDLE), who('nia'));
    expect(v.fit).toBe('if');
    expect(v.conditions!.length).toBeGreaterThan(0);
    expect(v.reasons[0]).toMatch(/^Only works against enemies weak to /);
  });
});

describe('1.5 compare with the pick', () => {
  const findSituational = () => {
    for (const id of dpsIds) {
      for (const s of adviseRelics(who(id), { chaos: 'all' })) if (s.pick && !s.pick.fallback && s.situational.length) return { id, s };
    }
    throw new Error('no slot with a "Better in some fights" piece');
  };

  it('a slot whose pick gains less than an "if" piece lists it in situational with ifCompare.better, rounded as shown', () => {
    const { id, s } = findSituational();
    const v = s.situational[0];
    const pickGain = s.pick!.gain!.gain;
    expect(v.ifCompare).toMatchObject({ pickName: s.pick!.item.name, better: true });
    expect(v.ifCompare!.pickGain).toBe(pickGain);
    expect(v.ifCompare!.ifGain).toBe(v.gain!.ifMet!.gain);
    // compared as shown: the one-decimal numbers the panel prints
    expect(Number(v.ifCompare!.ifGain.toFixed(1))).toBeGreaterThan(Number(pickGain.toFixed(1)));
    expect(pickGain).toBeGreaterThanOrEqual(0.05);
    expect(s.alternatives.some((a) => a.item.id === v.item.id), id).toBe(false);
  });

  it('the cached verdict is never changed: the copy carries ifCompare, judgeRelic does not', () => {
    const { id, s } = findSituational();
    const copy = s.situational[0];
    const cached = judgeRelic(copy.item, who(id));
    expect(cached.ifCompare).toBeUndefined();
    expect(cached).not.toBe(copy);
    expect(cached.fit).toBe('if');
    // an alternative that adds less than the pick is a copy too
    for (const a of s.alternatives) if (a.vsPick) expect(judgeRelic(a.item, who(id)).vsPick).toBeUndefined();
  });

  it('an alternative that adds less than the pick says so (the pick adds more, rounded as shown)', () => {
    let found = 0;
    for (const id of dpsIds) {
      for (const s of adviseRelics(who(id), { chaos: 'all' })) {
        for (const a of s.alternatives) {
          if (!a.vsPick) continue;
          found++;
          expect(a.vsPick.pickName).toBe(s.pick!.item.name);
          expect(Number(a.vsPick.pickGain.toFixed(1))).toBeGreaterThan(Number(a.vsPick.gain.toFixed(1)));
        }
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('with no regular pick, a fallback "if" piece with a number leads and the note names the condition', () => {
    // Mask of Flames alone in the armor pool: no regular pick, so the fallback is this "Fits if met" piece with its number.
    const armor = adviseRelics(who('anika'), { pool: [relic('eq_p_sec_007')] }).find((s) => s.slot === 'armor')!;
    expect(armor.pick?.fallback).toBe('indirect');
    expect(armor.pick?.fit).toBe('if');
    expect(armor.pick?.fallbackNote).toBe(`Nothing in this pool adds to Anika's damage in every fight; this relic adds about ${+armor.pick!.gain!.ifMet!.gain.toFixed(1)}% more damage against targets in a Vulnerable state.`);
    expect(armor.alternatives).toEqual([]);
  });
});

describe('1.7 wording fixes', () => {
  it('Announcement of Catastrophe: no cost, the Break Recovery line is a team line', () => {
    const v = judgeRelic(relic(ANNOUNCEMENT), who('anika'));
    expect(v.costs).toEqual([]);
    const line = v.lines.find((l) => /Break Recovery/.test(l.text))!;
    expect(line.fit).toBe('team');
    expect(line.reason).toBe('Helps the team: fewer Break Recovery cards needed.');
    // for a support too
    const s = judgeRelic(relic(ANNOUNCEMENT), who('nia'));
    expect(s.costs).toEqual([]);
    expect(s.lines.find((l) => /Break Recovery/.test(l.text))!.fit).toBe('team');
  });

  it('a drawback that lowers the wearer (Crown of Corruption: max HP) is still a cost; "Decrease Damage Taken" and "Decrease Cost of Monster Cards" are not', () => {
    expect(judgeRelic(relic('eq_ds05_005'), who('anika')).costs).toEqual(['Decrease max HP by 10%']);
    expect(judgeRelic(relic('eq_p_sec_005'), who('anika')).costs).toEqual([]);
    expect(judgeRelic(relic('eq_p_nih_ca_004'), who('anika')).costs).toEqual([]);
  });

  it('the plain R4 and R3 reasons use the character\'s name', () => {
    const r4 = judgeRelic(relic('eq_pub_035'), who('anika')).lines[0].reason;
    expect(r4).toBe("Nothing in Anika's cards or the game's Save Data themes points to this effect.");
    const piece = { ...relic('eq_pub_040'), id: 'x-r3', effects: [], lines: [{ text: '+9% critRate', scope: 'self', kinds: ['stat'], keywords: [], structuredTargets: [], condition: 'when x', stats: [{ stat: 'defPct', value: 9 }] }] } as unknown as typeof relicData.items[number];
    const r3 = judgeRelic(piece, { ...who('anika'), validStats: [], relicTags: [] }).lines[0].reason;
    expect(r3).toBe("Not in the game's recommended stats for Anika.");
  });

  it('created card names never drive the fit: Shield of Ashen Sacrifice (create 1 Shield Blast) is judged as with "a special card", for every character', () => {
    const real = relic('eq_arena_003');
    expect(real.lines[0].createdCards).toEqual(['Shield Blast']);
    expect(real.lines[0].text).toMatch(/create 1 Shield Blast$/);
    const old = { ...real, id: 'x-old-text', lines: real.lines.map((l) => ({ ...l, text: l.text.replace('Shield Blast', 'a special card'), createdCards: undefined })) };
    for (const id of ids) {
      const a = judgeRelic(real, who(id));
      const b = judgeRelic(old, who(id));
      // (the utility reason names the card as written, so the reasons are compared by their fit and line verdicts)
      expect({ fit: a.fit, basis: a.basis, lines: a.lines.map((l) => [l.fit, l.rule, l.reason]) }, id).toEqual({ fit: b.fit, basis: b.basis, lines: b.lines.map((l) => [l.fit, l.rule, l.reason]) });
    }
    // and not a survival "Fits" for a support
    for (const id of supportIds) expect(['fits', 'partial'], id).not.toContain(judgeRelic(real, who(id)).fit);
    // the shown verdict still points at the real piece with the real text
    expect(judgeRelic(real, who('nia')).item).toBe(real);
  });

  it('the keyword tips skip created card names ("Shield" inside "Shield Blast" is not underlined)', () => {
    // the same text with the name skipped has no keyword hit inside it; without skip (old behaviour) "Shield" would match
    expect(keywordParts('create 1 Shield Blast', ['shield']).some((p) => p.info)).toBe(true);
    expect(keywordParts('create 1 Shield Blast', ['shield'], ['Shield Blast']).some((p) => p.info)).toBe(false);
    // a real "Shield" earlier in the line still gets its tip, and only that one (the line has a keyword, so this can fail)
    const text = 'When Shield is gained, create 1 Shield Blast';
    const parts = keywordParts(text, ['shield'], ['Shield Blast']);
    expect(parts.filter((p) => p.info).map((p) => p.text)).toEqual(['Shield']);
    expect(parts[0]).toMatchObject({ text: 'When ' });
    expect(parts.slice(1).map((p) => p.text).join('')).toBe(text.slice(5));
    expect(parts.findIndex((p) => p.info)).toBe(1);
    // and the real piece: the line carries its created name, which the Relics page passes on as `skip`
    expect(relic('eq_arena_003').lines[0].createdCards).toEqual(['Shield Blast']);
  });

  it('story pieces (eq_story_) are never in a suggestion pool; the Relics data still lists them', () => {
    const story = relic('eq_story_05_01');
    expect(story.name).toBe('Core of Chimework');
    expect(isGeneralRelic(story)).toBe(false);
    for (const choice of [null, 'all', ...CHAOS_WORLDS]) expect(relicPool(choice).some((i) => i.id.startsWith('eq_story_')), String(choice)).toBe(false);
  });
});

describe('fit counts: every damage dealer judges every piece', () => {
  it('each verdict has a fit, a reason and no reuse of a changed cached object', () => {
    const c = who('sereniel');
    const verdicts: RelicVerdict[] = relicPool('all').map((i) => judgeRelic(i, c));
    expect(verdicts.every((v) => ['fits', 'partial', 'if', 'unknown', 'utility', 'no', 'team'].includes(v.fit))).toBe(true);
    expect(verdicts.filter((v) => v.fit === 'if').every((v) => (v.conditions ?? []).length > 0 || v.gain?.ifMet)).toBe(true);
    expect(verdicts.filter((v) => v.fit === 'utility').every((v) => /^Utility: /.test(v.reasons[0]))).toBe(true);
    expect(verdicts.filter((v) => v.fit !== 'team' && v.reasons.length === 0)).toEqual([]);
  });
});
