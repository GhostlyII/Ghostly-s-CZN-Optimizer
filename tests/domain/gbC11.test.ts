import { afterEach, describe, expect, it } from 'vitest';
import { characterSetup } from '@/domain/calc/accountRanks';
import { kitHasShieldOrHeal } from '@/domain/calc/gameBuildMath';
import { presetLabel } from '@/domain/buildPresets';
import { bundledGameData } from '@/domain/gameData';
import { buildRoleOf } from '@/domain/relics/advisor';
import { kindForStyleGoal, resetPlayStylesForTests, shownPlayStyles, styledProfile } from '@/domain/playStyles';
import { defaultCharacterState } from '@/domain/calc/stats';
import { emptyAccount } from '@/persistence/schema';

const gd = bundledGameData();
afterEach(() => resetPlayStylesForTests());

/** An account where `cid` plays `style` (null = the file's default style). */
function setupFor(cid: string, style: string | null) {
  const account = emptyAccount();
  if (style) account.characters[cid] = { ...defaultCharacterState(gd, cid), playStyle: style };
  const { profile, cfg } = characterSetup(gd, account, cid);
  return { account, profile: profile!, cfg, role: buildRoleOf(gd, account, cid), label: presetLabel(profile!, [profile!]) };
}
/** The objective a Support style must give: Shield / Heal where the kit has one, else the weighted Stat order. */
const supportKind = (cid: string) => (kitHasShieldOrHeal(gd, cid) ? 'shield' : 'weighted');

describe('GB-C11 the support goal of a play style', () => {
  it('Veronica, Owen and Anika default to a Support build with the Support objective', () => {
    for (const [cid, def] of [['veronica', 'repose'], ['owen', 'wind-charge'], ['anika', 'ravage-support']] as const) {
      const s = setupFor(cid, null);
      expect(s.profile.role, cid).toBe('support');
      expect(s.label, cid).toBe('Recommended Support');
      expect(s.cfg.objective.kind, cid).toBe(supportKind(cid));
      if (supportKind(cid) === 'weighted') expect(s.cfg.objective.basis, cid).toBe('guide');
      expect(s.role, cid).toBe('support');
      expect(shownPlayStyles(cid).find((x) => x.id === def)?.goal, cid).toBe('support');
    }
  });

  it('their damage styles are damage dealers on the Damage goal with the damage relic role', () => {
    for (const [cid, style] of [['veronica', 'enhanced-ballista'], ['veronica', 'shelling-ballista'], ['veronica', 'piercing-ballista'], ['owen', 'wind-slash'], ['anika', 'damage'], ['nia', 'discard-attacks']] as const) {
      const s = setupFor(cid, style);
      expect(['dps-atk', 'dps-def'], `${cid}/${style}`).toContain(s.profile.role);
      expect(s.cfg.objective.kind, `${cid}/${style}`).toBe('weighted');
      expect(s.cfg.objective.basis, `${cid}/${style}`).toBe('kit');
      expect(s.profile.defaultObjective, `${cid}/${style}`).toBe('damage');
      expect(s.label, `${cid}/${style}`).toBe('Recommended DPS');
      expect(s.role, `${cid}/${style}`).toBe('dps-atk');
    }
  });

  it('Nia: Support by default (adagio, g-chord), a damage dealer on discard-attacks', () => {
    for (const style of [null, 'adagio', 'g-chord']) {
      const s = setupFor('nia', style);
      expect(s.profile.role).toBe('support');
      expect(s.cfg.objective.kind).toBe(supportKind('nia'));
      expect(s.role).toBe('support');
    }
    expect(setupFor('nia', 'discard-attacks').profile.defaultObjective).toBe('damage');
  });

  it('every support style has a sub-stat order, and the order follows the styled build', () => {
    for (const cid of ['veronica', 'nia', 'owen', 'anika']) {
      const raw = gd.profilesByCharacter[cid][0];
      for (const st of shownPlayStyles(cid)) {
        expect(raw.substatsByStyle?.[st.id], `${cid}/${st.id}`).toBeTruthy();
        expect(styledProfile(raw, cid, st.id).substats, `${cid}/${st.id}`).toBe(raw.substatsByStyle![st.id]);
      }
    }
  });

  it('the picker maps the support goal to Shield / Heal or the weighted Stat order, and a damage goal back to Damage', () => {
    expect(kindForStyleGoal('support', 'weighted', 'shield')).toBe('shield');
    expect(kindForStyleGoal('support', 'shield')).toBe('weighted');
    expect(kindForStyleGoal('damage', 'shield')).toBe('weighted');
  });
});
