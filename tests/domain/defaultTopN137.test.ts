import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { recommendationConfig } from '@/domain/calc/accountRanks';
import { DEFAULT_TOP_N, defaultOptimizerConfig, PRESET_VERSION } from '@/domain/optimizer/prepare';
import { defaultSettings, emptyAccount, parseAccount, SETTINGS_DEFAULTS_VERSION } from '@/persistence/schema';

// 5.0.137 (the owner, 2026-11-30): the default result count is 50. Saved values that still hold the old default 10 give way; values the player changed stay.
const gd = bundledGameData();
const profile = gd.profilesByCharacter.renoa[0];

describe('default result count 50', () => {
  it('is the default for a new setup, and a saved account default still wins', () => {
    expect(DEFAULT_TOP_N).toBe(50);
    expect(defaultOptimizerConfig(gd, 'renoa', profile).topN).toBe(50);
    expect(defaultOptimizerConfig(gd, 'renoa', profile, { defaultTopN: 20 }).topN).toBe(20);
    expect(defaultSettings().defaultTopN).toBe(50);
    expect(defaultSettings().defaultsVersion).toBe(SETTINGS_DEFAULTS_VERSION);
  });

  describe('saved per-character settings', () => {
    const base = { ...defaultOptimizerConfig(gd, 'renoa', profile), presetVersion: 2 };
    const upgraded = (topN: number, presetVersion?: number) => recommendationConfig(gd, 'renoa', profile, defaultSettings(), { ...base, topN, presetVersion }, false, [profile]);

    it('a saved 10 from before (stamped 2, or unstamped) becomes 50 and is stamped', () => {
      for (const v of [2, 1, 0]) {
        const cfg = upgraded(10, v);
        expect(cfg.topN).toBe(50);
        expect(cfg.presetVersion).toBe(PRESET_VERSION);
      }
    });
    it('a count the player chose (20, 200) stays', () => {
      expect(upgraded(20, 2).topN).toBe(20);
      expect(upgraded(200, 2).topN).toBe(200);
      expect(upgraded(20, 2).presetVersion).toBe(PRESET_VERSION);
    });
    it('once stamped with the new version, a deliberate 10 stays 10', () => {
      expect(upgraded(10, PRESET_VERSION).topN).toBe(10);
    });
  });

  describe('saved account settings', () => {
    const load = (settings: Record<string, unknown> | undefined) => {
      const doc = JSON.parse(JSON.stringify({ ...emptyAccount(), settings })) as Record<string, unknown>;
      if (settings === undefined) delete doc.settings;
      const r = parseAccount(doc);
      if (!r.ok) throw new Error(r.error);
      return r.value.account.settings;
    };
    const old = (extra: Record<string, unknown>) => {
      const { defaultsVersion: _v, ...rest } = defaultSettings();
      return { ...rest, ...extra };
    };

    it('a saved 10 from before the stamp becomes 50 and is stamped', () => {
      const s = load(old({ defaultTopN: 10 }));
      expect(s.defaultTopN).toBe(50);
      expect(s.defaultsVersion).toBe(SETTINGS_DEFAULTS_VERSION);
    });
    it('a count the player chose stays, stamp or not', () => {
      expect(load(old({ defaultTopN: 20 })).defaultTopN).toBe(20);
      expect(load(old({ defaultTopN: 200 })).defaultTopN).toBe(200);
    });
    it('after the stamp a deliberate 10 stays 10', () => {
      expect(load({ ...defaultSettings(), defaultTopN: 10 }).defaultTopN).toBe(10);
    });
    it('an account without settings gets the new default and the stamp', () => {
      const s = load(undefined);
      expect(s.defaultTopN).toBe(50);
      expect(s.defaultsVersion).toBe(SETTINGS_DEFAULTS_VERSION);
    });
  });
});
