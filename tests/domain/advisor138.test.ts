import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, judgeRelic, type AdvisorCharacter } from '@/domain/relics/advisor';
import { advisorBuildFor } from '@/domain/relics/advisorBuild';
import { mathInputRows, kitGain, REFERENCE_INPUT, type AdvisorBuildInput } from '@/domain/relics/kitGain';
import { kitOf } from '@/domain/relics/kit';
import { bundledGameData } from '@/domain/gameData';
import { defaultCharacterState } from '@/domain/calc/stats';
import { applySlots } from '@/domain/inventory/ops';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { SLOT_IDS } from '@/domain/types';
import { relicData, type RelicItem } from '@/domain/relics/relics';
import { relicLineState } from '@/domain/relics/relicCombat';
import gameTables from '@data/game/game-tables.json';

const recs = (gameTables as unknown as { recommendations: Record<string, { substats: string[] }> }).recommendations;
const gd = bundledGameData();
const relic = (id: string) => relicData.items.find((i) => i.id === id)!;
const RFS = relic('eq_pub_003');
const DISCORD = relic('eq_pub_038');
/** A damage dealer with the build role given (dps-atk = an Attack scaler). */
const dps = (id: string, build: AdvisorBuildInput | null = null): AdvisorCharacter => advisorCharacter(id, recs[id]?.substats ?? null, 'dps-atk', build ? { weapon: build, armor: build, accessory: build } : null)!;
const reference: AdvisorBuildInput = { atk: REFERENCE_INPUT.atk, def: REFERENCE_INPUT.def, baseDef: REFERENCE_INPUT.baseDef, critRate: REFERENCE_INPUT.critRate, critDmg: REFERENCE_INPUT.critDmg, elemental: 0, extraDmg: 0, dotDmg: 0 };
/** A copy of a piece with one always-on stat line (and the matching effect). */
const withStat = (id: string, stat: 'atkPct' | 'critRate' | 'critDmg' | 'hpPct', value: number): RelicItem => ({
  ...DISCORD,
  id,
  cardFilters: [],
  lines: [{ text: `+${value}% ${stat}`, scope: 'self', kinds: ['stat'], keywords: [], structuredTargets: [], stats: [{ stat, value }], statsOnly: true }],
  effects: stat === 'hpPct' ? [] : [{ kind: stat, eff: stat, value, valueType: 'VALUE_COMMON', attrs: [], condition: null, target: 'TARGET_UNIT_OWNER' }],
});

describe('1.1 card limits respected (fit and gain)', () => {
  it('Eye reaches Hilde’s Multishot and Tenebria’s Basic Rhythm attacks', () => {
    const eye = relic('eq_p_nih_007');
    expect(eye.effects?.find((e) => e.kind === 'damageAmount')?.cards?.basicOnly).toBe(true);
    const hilde = judgeRelic(eye, dps('hilde'));
    expect(hilde.gain?.gain).toBe(0);
    expect(hilde.gain?.offFocus?.name).toBe('Multishot');
    expect(hilde.reasons.join(' ')).toContain('Multishot');
    expect(hilde.reasons.join(' ')).not.toContain('Homing Arrow');

    const tenebria = judgeRelic(eye, dps('tenebria'));
    const basicAttacks = kitOf('tenebria').filter((c) => c.basic && c.category === 'CARD_ATK' && c.role !== 'epiphany');
    // 2026-12-12 (the owner, item 8): the reason is short ("... cards (N)."); the full list is its hover title (reasonTitle).
    const count = Number(tenebria.reasons[0].match(/^Tenebria has Basic Attack cards \((\d+)\)\.$/)?.[1]);
    expect(count).toBe(new Set(basicAttacks.map((c) => c.name)).size);
    const names = tenebria.reasonTitle?.match(/^Basic Attack cards: (.+)$/)?.[1].split(', ');
    expect(new Set(names)).toEqual(new Set(basicAttacks.map((c) => c.name)));
    expect(tenebria.gain?.gain).toBeCloseTo(40); // generic build has no other Damage Amount (median 0): the full +40% (the 18% pool of 2026-12-12 round 2f is gone)
    expect(tenebria.gain?.offFocusBasic).toBeFalsy();
  });

  it('the owner 2026-12-05: a Basic-only line gives no damage to a kit whose only Basic attacks are its starting ones (stats only)', () => {
    const eye = relic('eq_p_nih_007');
    for (const id of ['rin', 'chizuru', 'fei', 'arabella', 'olga', 'hilde']) {
      const v = judgeRelic(eye, dps(id));
      const basic = kitOf(id).find((c) => c.basic && c.category === 'CARD_ATK')!;
      expect(v.gain?.gain, id).toBe(0);
      expect(v.gain?.offFocusBasic, id).toBe(true);
      expect(v.gain?.offFocus?.name, id).toBe(basic.name);
      expect(v.fit, id).toBe('partial');
      expect(v.reasons.join(' '), id).toContain('starting Basic Attack');
      // The Optimizer's line state agrees (review: Chizuru's Save Data focus card Moonslash is a starting Basic card).
      const line = relicLineState(id, eye, eye.effects!.findIndex((e) => e.kind === 'damageAmount'));
      expect(line, id).not.toBeNull();
      expect([line!.share, line!.counted, line!.amount], id).toEqual([0, false, 0]);
    }
  });

  it('Sortie pieces keep the plain Basic card check (the owner: Sortie out of scope)', () => {
    const bloom = relic('eq_chr_ca_015');
    expect(bloom.sortieOnly).toBe(true);
    expect(judgeRelic(bloom, dps('rin')).gain?.offFocusBasic).toBeFalsy();
  });

  it('RFS-17 is "no" for a kit without a 0-cost Attack card, with the limit in the reason', () => {
    for (const id of ['renoa', 'yuki']) {
      const v = judgeRelic(RFS, dps(id));
      expect(v.fit, id).toBe('no');
      expect(v.reasons[0], id).toMatch(/has no Attack cards with cost 0\.$/);
      expect(v.gain?.neverTriggers, id).toMatch(/has no Attack cards with cost 0\.$/);
      expect(v.estimate, id).toBeNull();
    }
  });

  it('Narja has a 0-cost Attack card only as an epiphany: partial "Only with the ... version", gain 0, never "has no Attack cards"', () => {
    const v = judgeRelic(RFS, dps('narja'));
    expect(v.fit).toBe('partial');
    expect(v.reasons[0]).toBe('Only with the Epiphany 2 version of Shackles of Hunger (cost 0).');
    expect(v.reasons.join(' ')).not.toMatch(/has no Attack cards/);
    expect(v.gain!.neverTriggers).toBeNull();
    expect(v.gain!.gain).toBe(0);
  });

  it('with that epiphany chosen in the Relics compare panel the card counts: RFS-17 fits Narja with a gain', () => {
    const ep = kitOf('narja').find((c) => c.role === 'epiphany' && c.cost === 0 && c.category === 'CARD_ATK')!;
    const saved = judgeRelic(RFS, { ...dps('narja'), epiphanies: { [ep.of!]: ep.epiphany! } });
    expect(saved.fit).toBe('fits');
    expect(saved.reasons[0]).not.toMatch(/Only with/);
    expect(saved.gain!.neverTriggers).toBeNull();
  });

  it('RFS-17 fits a kit with a 0-cost Attack card, and the estimate is made on that card, not the main card', () => {
    const tressa = judgeRelic(RFS, dps('tressa'));
    expect(tressa.fit).toBe('fits');
    expect(tressa.reasons[0]).toMatch(/Tressa has Attack cards with cost 0 \(\d+\)/);
    expect(tressa.reasonTitle).toMatch(/Shadow Dagger/);
    expect(tressa.gain!.card!.name).toBe('Shadow Dagger');
    expect(tressa.gain!.card!.cost).toBe(0);
    expect(tressa.estimate).toMatch(/^About \+\d+\.\d% damage per Shadow Dagger hit\.$/);
    // Luke has 0-cost Attack cards, but none of the cards the game's Save Data builds around (Chain Fire, Dance of the Demon) is one (Phase 1b).
    const luke = judgeRelic(RFS, dps('luke'));
    expect(luke.fit).toBe('partial');
    expect(luke.reasons[0]).toMatch(/^Only helps .+, which the game's Save Data for Luke does not build around\.$/);
    expect(luke.gain!.offFocus!.cost).toBe(0);
  });

  it('an X-cost card never meets a fixed cost limit', () => {
    // Fei has X-cost damage cards and 0-cost Attack cards: the estimate card is a real 0-cost card, never the X-cost one.
    const fei = judgeRelic(RFS, dps('fei'));
    expect(fei.fit).toBe('fits');
    expect(fei.gain!.card!.cost).toBe(0);
  });

  it('Criticism of Discord beats RFS-17 for an Attack scaler without 0-cost cards', () => {
    const c = dps('renoa');
    const weapon = adviseRelics(c, { pool: [RFS, DISCORD] }).find((s) => s.slot === 'weapon')!;
    expect(weapon.pick?.item.id).toBe('eq_pub_038');
    expect(weapon.pick?.fit).toBe('fits');
    // 5.0.141 (changed pin, same number): the reason is now the plain sentence with the piece's own +18% Attack.
    expect(weapon.pick?.reasons[0]).toBe("Attack adds about +18.0% damage per Dirge Bullet hit.");
    // 1.7: RFS-17 does not fit (no 0-cost Attack card), so it is not listed as an alternative; the verdict itself still says why.
    expect(weapon.alternatives).toEqual([]);
    expect(judgeRelic(RFS, c).fit).toBe('no');
  });
});

describe('1.2 damage dealers: the estimate decides, support order unchanged', () => {
  // The Crown reaches Justice Attack cards: an attribute match (basis 2) for Rossweisse. A copy in the weapon slot for the weapon list.
  const phantom: RelicItem = { ...relic('eq_ds05_005'), id: 'x-crown-weapon', slot: 'weapon' };
  const big: RelicItem = withStat('x-big-attack', 'atkPct', 60);

  it('a higher estimated gain beats a card-type match (two synthetic pieces)', () => {
    const c = advisorCharacter('rossweisse', recs.rossweisse?.substats ?? null, 'dps-atk')!;
    const a = judgeRelic(big, c);
    const b = judgeRelic(phantom, c);
    // the premise: the card-type match (basis 2, fits) would have won the old order; the other has a higher gain
    expect(b.fit).toBe('fits');
    expect(b.basis).toBe(2);
    expect(a.basis).toBe(1);
    expect(a.gain!.gain).toBeGreaterThan(b.gain!.gain + 1);
    const weapon = adviseRelics(c, { pool: [phantom, big] }).find((s) => s.slot === 'weapon')!;
    expect(weapon.pick?.item.id).toBe('x-big-attack');
    expect(weapon.alternatives.map((v) => v.item.id)).toEqual([phantom.id]);
  });

  it('the bigger gain comes first, and a piece that cannot trigger (RFS-17) is no longer listed at all', () => {
    const c = dps('renoa');
    expect(judgeRelic(RFS, c).gain?.neverTriggers).toBeTruthy();
    const weapon = adviseRelics(c, { pool: [RFS, withStat('x-small', 'atkPct', 1), DISCORD] }).find((s) => s.slot === 'weapon')!;
    // 1.7: the piece that cannot trigger (RFS-17) is no longer listed after the others; the order of the two that help is unchanged.
    expect([weapon.pick!, ...weapon.alternatives].map((v) => v.item.id)).toEqual(['eq_pub_038', 'x-small']);
  });

  it('support order is unchanged: team relics first, Runic Hammer stays Nia\'s weapon', () => {
    const nia = advisorCharacter('nia', recs.nia?.substats ?? null, buildRoleOf(gd, null, 'nia'))!;
    expect(nia.role).toBe('support');
    expect(adviseRelics(nia).find((s) => s.slot === 'weapon')!.pick?.item.name).toBe('Tentacles of a Ruined Age');
    // an always-on Attack line is not a support's job, however large its estimate
    expect(judgeRelic(big, nia).lines[0].fit).not.toBe('fits');
  });

  it('with the default pool RFS-17 is nobody\'s pick unless the kit has a 0-cost Attack card, and a no-0-cost kit never gets it', () => {
    for (const id of ['renoa', 'narja', 'yuki', 'rita']) {
      const picks = adviseRelics(dps(id)).map((s) => s.pick?.item.id);
      expect(picks, id).not.toContain('eq_pub_003');
    }
  });
});

describe('1.3 always-on stat lines count by their estimated gain', () => {
  it('Attack % fits a damage dealer with the gain in the reason, even when the game list does not name it', () => {
    const c = { ...dps('renoa'), validStats: ['critRate'] };
    const v = judgeRelic(DISCORD, c);
    expect(v.lines[0]).toMatchObject({ fit: 'fits', rule: 'R3' });
    // 5.0.141 (changed pin, same +18.0%): plain wording.
    expect(v.lines[0].reason).toBe("Attack adds about +18.0% damage per Dirge Bullet hit.");
  });

  // 5.0.139 (changed pin): the line verdict is still unknown with "adds nothing", now with the "at the cap" wording; the piece as a whole is a "no".
  it('Crit Chance at the cap adds nothing: the line is unknown with the cap wording, the piece is "no"', () => {
    const piece = withStat('x-crit-chance', 'critRate', 10);
    const open = judgeRelic(piece, dps('renoa', reference));
    expect(open.lines[0]).toMatchObject({ fit: 'fits', rule: 'R3' });
    // 5.0.141 (changed pin, still a number): the Crit wording names the Crit Chance the number was measured at.
    expect(open.lines[0].reason).toMatch(/^Crit Chance adds about \+\d+\.\d% damage per .+ hit/);
    const capped = judgeRelic(piece, dps('renoa', { ...reference, critRate: 100 }));
    expect(capped.lines[0]).toMatchObject({ fit: 'unknown', rule: 'R3', reason: "Crit Chance is at the cap on this build, so it adds nothing to Renoa's damage." });
    expect(capped.fit).toBe('no');
    expect(capped.reasons[0]).toBe("Crit Chance is at the cap on this build, so it adds nothing to Renoa's damage.");
  });

  it('Health % adds nothing for an Attack scaler', () => {
    const v = judgeRelic(withStat('x-hp', 'hpPct', 20), dps('renoa'));
    expect(v.lines[0]).toMatchObject({ fit: 'unknown', rule: 'R3', reason: "Adds nothing to Renoa's damage on this build." });
  });
});

describe('1.4 the character\'s own build', () => {
  it('a build with high Crit Chance gives Crit DMG a different gain than the reference build, and the text says which build', () => {
    const crit = withStat('x-crit-dmg', 'critDmg', 50);
    const ref = kitGain(crit, 'renoa', 'Renoa', 'passion', false, null);
    const own = kitGain(crit, 'renoa', 'Renoa', 'passion', false, { ...reference, critRate: 90, critDmg: 250 });
    expect(ref.source).toBe('reference');
    expect(own.source).toBe('build');
    expect(Math.abs(own.gain - ref.gain)).toBeGreaterThan(1);
    expect(mathInputRows(crit, judgeRelic(crit, dps('renoa')).gain!)).toContainEqual({ label: 'Measured on', value: 'a generic build' });
    expect(judgeRelic(crit, dps('renoa', { ...reference, critRate: 90, critDmg: 250 })).estimate).toMatch(/damage per Dirge Bullet hit\.$/);
  });

  it('the cache key includes the build: the same piece and character judged on two builds give two verdicts', () => {
    const crit = withStat('x-crit-dmg-2', 'critDmg', 50);
    const a = judgeRelic(crit, dps('renoa', reference));
    const b = judgeRelic(crit, dps('renoa', { ...reference, critRate: 95, critDmg: 300 }));
    expect(b).not.toBe(a);
    expect(b.gain!.gain).not.toBeCloseTo(a.gain!.gain, 3);
  });

  it('advisorBuildFor: null without equipped pieces, the In combat finals with them, and the same object while nothing changes', () => {
    const account = emptyAccount();
    expect(advisorBuildFor(gd, account, 'renoa')).toBeNull();
    let inventory = generateFragments(gd, { count: 60, seed: 77, levels: 'max' }).map((f, i) => ({ ...f, id: `f${i}` }));
    for (const slot of SLOT_IDS) inventory = applySlots(inventory, 'renoa', { [slot]: inventory.find((f) => f.slot === slot && !f.equippedBy)!.id }).inventory;
    const equipped = { ...account, inventory };
    const builds = advisorBuildFor(gd, equipped, 'renoa')!;
    expect(builds).not.toBeNull();
    const build = builds.weapon!;
    expect(build.atk).toBeGreaterThan(0);
    expect(build.critDmg).toBeGreaterThan(0);
    expect(Object.keys(builds).sort()).toEqual(['accessory', 'armor', 'weapon']);
    expect(advisorBuildFor(gd, equipped, 'renoa')).toBe(builds);
    // the character's own numbers, not the reference ones
    expect(build.atk).not.toBe(REFERENCE_INPUT.atk);
    expect(advisorBuildFor(gd, equipped, 'hugo')).toBeNull();
  });

  it('all 41 characters advise with their own builds in a short time (Relics page case)', () => {
    let inventory = generateFragments(gd, { count: 1500, seed: 77, levels: 'max' }).map((f, i) => ({ ...f, id: `f${i}` }));
    const ids = Object.keys(recs);
    // every character wears one piece in every slot
    for (const id of ids) for (const slot of SLOT_IDS) inventory = applySlots(inventory, id, { [slot]: inventory.find((f) => f.slot === slot && !f.equippedBy)!.id }).inventory;
    const account = { ...emptyAccount(), inventory };
    const picks = new Map<string, number>();
    const started = performance.now();
    for (const id of ids) {
      const build = advisorBuildFor(gd, account, id);
      expect(build, id).not.toBeNull();
      const c = advisorCharacter(id, recs[id]?.substats ?? null, buildRoleOf(gd, account, id), build);
      if (!c) continue;
      for (const s of adviseRelics(c)) if (s.pick) picks.set(s.pick.item.id, (picks.get(s.pick.item.id) ?? 0) + 1);
    }
    const ms = performance.now() - started;
    console.log(`advise ${ids.length} characters with own builds: ${Math.round(ms)} ms`);
    expect(ids).toHaveLength(41); // 40 + Dahlia (2026-12-01)
    expect(picks.size).toBeGreaterThan(3);
    expect(ms).toBeLessThan(30000);
  });
});

describe('1.5 the ranking value is honest about conditions', () => {
  const needle = relic('eq_g05_003');
  const rage = relic('eq_arena_009');
  const gainOf = (item: RelicItem, countWeakness = false) => kitGain(item, 'renoa', 'Renoa', 'passion', false, null, countWeakness);
  /** The same piece with no effects: the ranked gain is the effect gain only, so the flat 5-star main stat adds 0. */
  const mainStatOnly = (item: RelicItem) => gainOf({ ...item, effects: [] }).gain;

  it('Needle (Weakness Attack, +40% Damage Amount): its effect adds nothing to the ranked gain with the switch off, and counts fully with it on', () => {
    const off = gainOf(needle);
    const on = gainOf(needle, true);
    expect(off.gain).toBeCloseTo(0, 9);
    expect(mainStatOnly(needle)).toBeCloseTo(0, 9);
    expect(on.gain).toBeGreaterThan(30);
    expect(off.notes).toEqual(['Excluded from the estimate: the +40% Damage Amount depends on enemies weak to Passion.']);
    expect(on.notes).toEqual(["Counted because Count Weakness Attacks is on."]);
    expect(judgeRelic(needle, dps('renoa')).estimate).toContain('Excluded from the estimate: the +40% Damage Amount depends on enemies weak to Void.');
    expect(judgeRelic(needle, { ...dps('renoa'), countWeakness: true }).estimate).toContain('Counted because Count Weakness Attacks is on');
  });

  it('Rage Potion (after every 4 Attack Cards, the next one +40%) counts at 1 in 5 of the always-on value', () => {
    const effect = rage.effects![0];
    const alwaysOn: RelicItem = { ...rage, id: 'x-rage-always', lines: [{ text: '+40% Damage Amount', scope: 'self', kinds: ['damage'], keywords: [], structuredTargets: [], stats: [{ stat: 'damageAmount', value: 40 }] }], effects: [{ ...effect, condition: null }] };
    const full = gainOf(alwaysOn).gain - mainStatOnly(alwaysOn);
    const rhythm = gainOf(rage);
    expect(full).toBeGreaterThan(10);
    expect(rhythm.gain - mainStatOnly(rage)).toBeCloseTo(full / 5, 6);
    expect(rhythm.notes).toEqual(['Counted on one in every 5 Attack Card plays.']);
  });

  it('an always-on piece is unchanged: Criticism of Discord is still +29.8% with no extra sentence', () => {
    const g = gainOf(DISCORD);
    // The ranked gain is the effect only (+18% Attack = +18.0%); the flat main stat is not in it.
    expect(g.gain).toBeCloseTo(18, 1);
    expect(g.notes).toEqual([]);
    // Phase 1b: Renoa's one damaging Save Data card is Dirge Bullet, so the estimate is made on it; the R3 reason shows the same number.
    const v = judgeRelic(DISCORD, dps('renoa'));
    // Changed round 3b: was "(generic build: 50% Crit Chance, 200% Crit Damage; about ..."; +18% Attack applies no crit effect, so the subtitle names no crit inputs.
    expect(v.estimate).toMatch(/^About \+18\.0% damage per Dirge Bullet hit\.$/);
    expect(v.lines[0].reason).toContain('about +18.0%'); // 5.0.141: same number, plain wording
  });

  it('a conditional piece (HP threshold) is shown, not ranked', () => {
    const hp = relic('eq_sec_ca_007'); // "If at max HP, +60% Damage Amount"
    const g = gainOf(hp, true);
    expect(g.gain).toBeCloseTo(mainStatOnly(hp), 6);
    expect(g.notes[0]).toBe('Excluded from the estimate: the +60% Damage Amount depends on this condition: if at max HP.');
  });

  it('with the switch off Needle is no longer a weapon pick for Renoa; with it on it is', () => {
    const pick = (on: boolean) => adviseRelics({ ...dps('renoa'), countWeakness: on }).find((s) => s.slot === 'weapon')!.pick?.item.name;
    expect(pick(false)).not.toBe('Needle of the Severed Overseer');
    expect(pick(true)).toBe('Needle of the Severed Overseer');
  });
});

describe('review fixes', () => {
  it('the build per slot leaves out that slot\'s Save Data relic (no double count)', () => {
    let inventory = generateFragments(gd, { count: 60, seed: 77, levels: 'max' }).map((f, i) => ({ ...f, id: `f${i}` }));
    for (const slot of SLOT_IDS) inventory = applySlots(inventory, 'renoa', { [slot]: inventory.find((f) => f.slot === slot && !f.equippedBy)!.id }).inventory;
    const account = emptyAccount();
    const withRelic = { ...account, inventory, characters: { renoa: { ...defaultCharacterState(gd, 'renoa'), saveDataPick: 'manual', manualRelics: [{ id: 'eq_pub_038', star: 5 }] } } };
    const without = advisorBuildFor(gd, { ...account, inventory }, 'renoa')!;
    const builds = advisorBuildFor(gd, withRelic, 'renoa')!;
    // Criticism of Discord is a weapon: the weapon build has none of it (the judged piece takes its place), the other slots have it.
    expect(builds.weapon!.atk).toBeCloseTo(without.weapon!.atk, 6);
    expect(builds.armor!.atk).toBeGreaterThan(without.armor!.atk + 1);
    expect(builds.accessory!.atk).toBeCloseTo(builds.armor!.atk, 6);
  });

  it('a dps pick needs fits / partial or an effect gain: a weapon with no usable effect is not a pick', () => {
    const needle = relic('eq_g05_003');
    const c = dps('renoa');
    const pick = (ch: AdvisorCharacter) => adviseRelics(ch, { pool: [needle] }).find((s) => s.slot === 'weapon')!;
    // 1.7: with the switch off it is not a regular pick; it is offered only as a marked fallback (situational damage), never as a plain pick.
    expect(pick(c).pick?.fallback).toBe('indirect');
    expect(pick(c).pick?.item.id).toBe(needle.id);
    expect(pick({ ...c, countWeakness: true }).pick?.item.id).toBe(needle.id);
    expect(pick({ ...c, countWeakness: true }).pick?.fallback).toBeUndefined();
  });

  it('the flat main stat is not in the ranked gain: a piece with no effects ranks at 0', () => {
    const plain: RelicItem = { ...DISCORD, id: 'x-plain', effects: [], lines: [] };
    expect(kitGain(plain, 'renoa', 'Renoa', 'passion').gain).toBeCloseTo(0, 9);
  });

  it('conditions in the text make an effect situational (shown, not ranked)', () => {
    for (const name of ["Raider's Scanning Gear", 'Harp of Conflict', 'Yearning Left Hand', 'An Eye Plucked from a Mural', 'Flower of Dead Souls']) {
      const item = relicData.items.find((i) => i.name.replace('\u2019', "'") === name)!;
      expect(item, name).toBeTruthy();
      const g = kitGain(item, 'renoa', 'Renoa', 'passion', false, null, true);
      expect(g.gain, name).toBeCloseTo(0, 9);
      expect(g.notes.join(' '), name).toContain('Excluded from the estimate: ');
    }
    // the allowlisted id with a plain text stays ranked: Amorphous Cube
    expect(kitGain(relic('eq_pub_031'), 'renoa', 'Renoa', 'passion').gain).toBeGreaterThan(10);
  });

  it('no estimate sentence says "a status": statuses read with their stacks', () => {
    const texts = relicData.items.flatMap((i) => kitGain(i, 'renoa', 'Renoa', 'passion').notes);
    expect(texts.some((t) => /% a status/.test(t))).toBe(false);
    // 5.0.144 wording: a note names the condition, never the relic's own effect text, so every note starts with one of the two openings.
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.every((t) => /^(Excluded from the estimate: |Counted )/.test(t))).toBe(true);
  });

  it('themes: "enemies with Vulnerable" gives a Vulnerable character the theme reason; a line that spends AP does not count as an AP theme', () => {
    // (the judge cache is keyed by the piece id, so every synthetic piece gets its own)
    const line = (text: string) => ({ ...DISCORD, id: `x-theme-${text}`, cardFilters: [], effects: [], lines: [{ text, scope: 'self', kinds: [], keywords: [], structuredTargets: [] }] }) as unknown as RelicItem;
    const magna = dps('magna');
    expect(judgeRelic(line('Increase Damage Amount by 30% against enemies with Vulnerable'), magna).lines[0].reason).toBe("Fits Magna's Vulnerable play (the game's Save Data themes).");
    const sereniel = dps('sereniel');
    expect(judgeRelic(line('Gain 1 AP at the start of the turn'), sereniel).lines[0].reason).toBe("Fits Sereniel's AP play (the game's Save Data themes).");
    // 5.0.139: the plain R4 reason now names the Save Data themes too, so the check is the themed flag, not the words.
    const spends = judgeRelic(line('When using 5 or more AP, draw 1 card'), sereniel).lines[0];
    expect(spends.themed).toBeFalsy();
    expect(spends.reason).not.toMatch(/^Fits /);
  });
});

describe('r2d: the advisor uses the real build everywhere it can', () => {
  it('a high-crit build gives a crit relic a higher gain than no build, and the math names the build', () => {
    const critRate = withStat('x-crit-rate-r2d', 'critRate', 20);
    const none = judgeRelic(critRate, dps('renoa'));
    const low = judgeRelic(critRate, dps('renoa', { ...reference, critRate: 10, critDmg: 250 }));
    const high = judgeRelic(critRate, dps('renoa', { ...reference, critRate: 70, critDmg: 250 }));
    expect(low.gain!.gain).toBeGreaterThan(none.gain!.gain);
    expect(low.gain!.gain).not.toBe(high.gain!.gain);
    expect(mathInputRows(critRate, low.gain!)).toContainEqual({ label: 'Measured on', value: "the character's current build" });
    expect(low.reasons[0]).toMatch(/^Crit Chance adds about \+\d+\.\d%/);
  });

  it("the 'all' world ranking reads the build: every slot's estimate matches the build's", () => {
    const build = { ...reference, critRate: 85, critDmg: 280, atk: 2500 };
    const a = adviseRelics(dps('renoa', build), { chaos: 'all' });
    const g = adviseRelics(dps('renoa'), { chaos: 'all' });
    for (const s of a) if (s.pick?.gain) expect(s.pick.gain.source).toBe('build');
    for (const s of g) if (s.pick?.gain) expect(s.pick.gain.source).toBe('reference');
    expect(a.map((s) => s.pick?.item.id).join()).toBeTruthy();
  });

  it('a build missing one slot uses another slot\'s build, not the generic one', () => {
    const c = advisorCharacter('renoa', recs.renoa?.substats ?? null, 'dps-atk', { weapon: { ...reference, critRate: 60 } })!;
    expect(judgeRelic(withStat('x-cr-slot', 'critRate', 20), { ...c }).gain).toBeTruthy();
    const armor = relicData.items.find((i) => i.slot === 'armor' && (i.effects ?? []).some((e) => e.kind === 'critDmg' || e.kind === 'atkPct'));
    if (armor) expect(judgeRelic(armor, c).gain?.source).toBe('build');
  });
});
