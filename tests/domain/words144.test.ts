import { describe, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, judgeRelic, type RelicVerdict } from '@/domain/relics/advisor';
import { allCharacterPlay } from '@/domain/relics/characterPlay';
import { CHAOS_WORLDS, relicData } from '@/domain/relics/relics';
import { bundledGameData } from '@/domain/gameData';
import { reasonSaysNumber } from '@/domain/relics/kitGain';
import gameTables from '@data/game/game-tables.json';

// Wording pass: every reason the advisor writes names its condition precisely, never restates the relic's own text, uses the character's name and
// never says a character "never" does something (a divine epiphany can add abilities during a run).
const recs = (gameTables as unknown as { recommendations: Record<string, { substats: string[] }> }).recommendations;
const gd = bundledGameData();
const BANNED = /\bnever\b|it's| its | her | his | she | he |hits enemy weaknesses|hit a weakness/i;
const texts = (v: RelicVerdict): string[] => [...v.reasons, ...(v.gain?.notes ?? []), v.estimate ?? '', v.fallbackNote ?? '', v.gain?.neverTriggers ?? '', v.team?.reason ?? '', v.team?.source ?? '', ...v.lines.map((l) => l.reason)].filter(Boolean);

describe('advisor wording', () => {
  it('no reason across every character and Chaos world says "never", a pronoun for a character, or "hits enemy weaknesses"', () => {
    const bad: string[] = [];
    let seen = 0;
    for (const countWeakness of [false, true]) {
      for (const id of Object.keys(allCharacterPlay())) {
        const c = advisorCharacter(id, recs[id]?.substats ?? null, buildRoleOf(gd, null, id), null, countWeakness);
        if (!c) continue;
        for (const world of CHAOS_WORLDS) {
          for (const s of adviseRelics(c, { chaos: world })) {
            for (const v of [s.pick, ...s.alternatives, ...s.situational]) {
              if (!v) continue;
              for (const t of texts(v)) {
                seen++;
                if (BANNED.test(t)) bad.push(`${id}/${v.item.id}: ${t}`);
              }
            }
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(1000);
    expect([...new Set(bad)].slice(0, 5)).toEqual([]);
  });

  it('the pop-up number check matches whole numbers only ("0%" is not inside "20%")', () => {
    expect(reasonSaysNumber('Diana deals about 20% more damage.', 0)).toBe(false);
    expect(reasonSaysNumber('Diana deals about 140% more damage.', 40)).toBe(false);
    expect(reasonSaysNumber('Diana deals about 40% more damage.', 40)).toBe(true);
    expect(reasonSaysNumber('this relic adds about +18.0% to each hit', 18)).toBe(true);
    expect(reasonSaysNumber('adds 2.5% here', 2.5)).toBe(true);
    expect(reasonSaysNumber('adds 215% here', 2.5)).toBe(false);
    expect(reasonSaysNumber(undefined, 5)).toBe(false);
  });

  it('a Weakness Attack names the enemies it needs, once, and the reason does not repeat the relic text', () => {
    const diana = advisorCharacter('diana', recs.diana?.substats ?? null, buildRoleOf(gd, null, 'diana'), null, true)!;
    const v = judgeRelic(relicData.items.find((i) => i.id === 'eq_g05_003')!, diana);
    expect(v.reasons[0]).toMatch(/^Against enemies weak to \w+, Diana's Attack Cards deal about 40% more damage\.$/);
    expect(v.gain!.notes).toEqual(["Counted because Count Weakness Attacks is on."]);
    expect(v.reasons[0]).not.toMatch(/Damage Amount|On Weakness Attack/);
  });

  it('a kit without the trigger says "doesn\'t innately", never "never", and mentions the divine epiphany', () => {
    const nia = advisorCharacter('nia', recs.nia?.substats ?? null, 'support', null)!;
    const v = judgeRelic(relicData.items.find((i) => i.name === 'The Final Command')!, nia);
    expect(v.fit).toBe('no');
    expect(v.reasons[0]).toBe("Nia doesn't innately gain AP, so this relic only helps if a divine epiphany adds it.");
  });
});
