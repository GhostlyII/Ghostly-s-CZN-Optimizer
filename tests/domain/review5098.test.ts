import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { resolvePartner, withPartnerChoice } from '@/domain/calc/partners';
import { checkConstraints, type StatConstraint } from '@/domain/calc/objectives';
import { computeBuildStats, defaultCharacterState, prepareCharacter } from '@/domain/calc/stats';
import { generateFragments } from '@/domain/inventory/sample';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, defaultPoolOptions } from '@/domain/optimizer/prepare';
import { runSearch } from '@/domain/optimizer/search';
import type { CharacterState, FinalStatId, PartnerInstance } from '@/domain/types';
import { statGoalBadge } from '@/ui/statGoalBadge';

// Regressions for the pre-release review of 5.0.98 (2026-11-12), F1, F3 and F4. F2 is in fullyBuffed.test.ts.
const gd = bundledGameData();
const t = '2026-11-12T00:00:00.000Z';
const kiara: PartnerInstance = { id: 'i-kiara', partnerId: 'kiara', level: 60, ascend: 5, limitBreak: 4, locked: false, notes: '', createdAt: t, updatedAt: t };
const settings = { critModel: 'default' as const, setBonusStacking: 'default' as const };
const base = defaultCharacterState(gd, 'renoa');
// The review's reproduction: Renoa with a manual partner of ATK +1000.
const manualOnly: CharacterState = { ...base, partner: { ...base.partner, name: 'Typed in', atk: 1000 } };
const manualAndCard: CharacterState = { ...manualOnly, partnerInstanceId: kiara.id };
const atk = (st: CharacterState, partners: PartnerInstance[] = []) => computeBuildStats(gd, prepareCharacter(gd, 'renoa', st, undefined, partners), []).finals.atk;

describe('F1: Without a partner leaves out manual partner stats too', () => {
  it('drops the manual stats for a no-partner calculation, without changing the saved character', () => {
    const noPartner = atk(base);
    expect(atk(manualOnly)).toBeGreaterThan(noPartner + 900); // the saved setup still uses them
    expect(atk(withPartnerChoice(manualOnly, null))).toBeCloseTo(noPartner, 9);
    expect(resolvePartner(gd, withPartnerChoice(manualOnly, null), []).mode).toBe('none');
    expect(manualOnly.partner.atk).toBe(1000); // never written back
    expect(withPartnerChoice(manualOnly, undefined)).toBe(manualOnly);
  });

  it('with a card equipped as well: the card normally, nothing for Without a partner, another card when tried', () => {
    expect(resolvePartner(gd, withPartnerChoice(manualAndCard, undefined), [kiara]).mode).toBe('collection');
    expect(atk(withPartnerChoice(manualAndCard, null), [kiara])).toBeCloseTo(atk(base), 9);
    expect(resolvePartner(gd, withPartnerChoice(manualOnly, kiara.id), [kiara]).mode).toBe('collection');
  });

  it('searches and rescoring without a partner match the character with no partner at all', () => {
    const inv = generateFragments(gd, { count: 30, seed: 5098, levels: 'max', sets: ['black-wing', 'executioners-tool', 'conquerors-aspect'] });
    const cfg = defaultOptimizerConfig(gd, 'renoa', gd.profilesByCharacter.renoa[0]);
    cfg.pool = defaultPoolOptions();
    cfg.constraints = [];
    cfg.setRequirement = { mode: 'any' };
    cfg.topN = 3;
    const pool = buildCandidatePool(inv, 'renoa', cfg.pool);
    const without = buildSearchRequest(gd, 'renoa', manualAndCard, settings, cfg, pool, 'f1-none', { partners: [kiara], partnerInstanceId: null });
    const bare = buildSearchRequest(gd, 'renoa', base, settings, cfg, pool, 'f1-bare', { partners: [kiara] });
    expect(without.prepared.partner).toEqual(bare.prepared.partner);
    const a = runSearch(without).results.map((r) => r.score);
    const b = runSearch(bare).results.map((r) => r.score);
    expect(a.length).toBeGreaterThan(0);
    a.forEach((s, i) => expect(s).toBeCloseTo(b[i], 9));
    // The normal (no override) search still counts the equipped card.
    expect(buildSearchRequest(gd, 'renoa', manualAndCard, settings, cfg, pool, 'f1-card', { partners: [kiara] }).prepared.partner.atkPct).toBeGreaterThan(0);
  });
});

describe('F3: the stat row badge reflects every enabled goal on that stat', () => {
  const fmt = (_s: FinalStatId, v: number) => `${v.toFixed(1)}%`;
  const finals = { critRate: 14.9 } as never;
  const badge = (cons: StatConstraint[]) => statGoalBadge('critRate', checkConstraints(finals, cons, finals).details, fmt)!;

  it('shows an unmet 99% goal even when a 1% goal comes first (the review reproduction)', () => {
    const b = badge([{ stat: 'critRate', basis: 'screen', min: 1 }, { stat: 'critRate', basis: 'screen', min: 99 }]);
    expect(b.cls).toBe('bad');
    expect(b.text).toBe('stat goal ≥ 99');
    expect(b.title).toContain('≥ 1: current 14.9%, met');
    expect(b.title).toContain('≥ 99: current 14.9%, not met');
  });

  it('names each layer, keeps optional goals distinct and only says met when every goal is met', () => {
    const both = badge([{ stat: 'critRate', basis: 'screen', min: 10 }, { stat: 'critRate', basis: 'combat', min: 12 }]);
    expect(both).toMatchObject({ cls: 'ok', text: '2 stat goals met' });
    expect(both.title).toContain('Before combat stat goal ≥ 10');
    expect(both.title).toContain('In combat stat goal ≥ 12');
    expect(badge([{ stat: 'critRate', min: 10 }, { stat: 'critRate', min: 30, optional: true }])).toMatchObject({ cls: 'warn', text: 'optional goal ≥ 30' });
    // A failed required goal wins over a failed optional one.
    expect(badge([{ stat: 'critRate', min: 30, optional: true }, { stat: 'critRate', min: 20 }])).toMatchObject({ cls: 'bad', text: 'stat goal ≥ 20' });
    expect(statGoalBadge('atk', checkConstraints(finals, [{ stat: 'critRate', min: 1 }], finals).details, fmt)).toBeNull();
  });
});

describe('F4: estimated damage mixes keep their own provenance', () => {
  it("keeps the saved estimate for Blazebell and Rossweisse and none for Vribbels' characters", () => {
    for (const id of ['blazebell', 'rossweisse']) {
      expect(gd.characterFocus[id].estimate, id).toMatch(/^App estimate \(\d{4}-\d{2}-\d{2}\).*Snowflake.*Bind cards.*Cursed Corpse/);
      expect(gd.characterFocus[id].estimate, id).not.toMatch(/Vribbels|Prydwen|Sproot/i);
    }
    expect(gd.characterFocus.renoa.estimate).toBeUndefined();
    // Numbers unchanged by the attribution fix.
    expect(gd.characterFocus.blazebell).toMatchObject({ extraAttack: 0, dot: 0, setShares: { 'snowflake-of-our-first-meeting': 0.6, 'cursed-corpse': 1 } });
  });
});
