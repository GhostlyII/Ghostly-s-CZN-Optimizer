import type { GameData } from '../domain/gameData';
import type { AccountDocument } from '../persistence/schema';
import { goalBasis, type OptimizerConfig } from '../domain/optimizer/prepare';

/** True when two saved optimizer setups only differ in the result count and the preset stamp (5.0.137), which change no result. */
export function sameConfig(a: unknown, b: unknown): boolean {
  const strip = (c: unknown) => {
    if (!c || typeof c !== 'object') return c;
    const { presetVersion: _v, topN: _n, ...rest } = c as Record<string, unknown>;
    return rest;
  };
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

/** Shared by Optimizer and Compare so both recognize an outdated search result. */
export function searchRunKey(cfg: OptimizerConfig, partnerChoice: string, inputKey: string, statView: 'screen' | 'combat' = 'combat'): string {
  // The result count and the preset stamp do not change which builds are best, so a run is not out of date because of them
  // (5.0.137: the default count moved from 10 to 50, which re-stamps saved settings).
  const { presetVersion: _v, topN: _n, ...rest } = cfg;
  // 5.0.141: the stat view decides which layer the player's own goals read, so a run is out of date when it changes (the view itself is never saved).
  // It only matters Before combat with a goal of the player's own: without one (or In combat, the default) the view changes no result.
  const viewMatters = statView === 'screen' && cfg.constraints.some((c) => c.enabled && goalBasis(c, 'combat') === 'combat');
  return JSON.stringify({ cfg: rest, partnerChoice, inputKey, ...(viewMatters ? { statView } : {}) });
}

// Results are session-only. A new validated game-data object invalidates the old model.
const revisions = new WeakMap<GameData, number>();
let nextRevision = 0;
export function searchInputsKey(gd: GameData, account: AccountDocument): string {
  if (!revisions.has(gd)) revisions.set(gd, ++nextRevision);
  return JSON.stringify({
    gameData: revisions.get(gd),
    inventory: account.inventory.map(({ updatedAt, createdAt, notes, tags, favorite, source, ...f }) => f),
    characters: Object.fromEntries(Object.entries(account.characters).map(([id, { notes, favorite, ownedAt, ...c }]) => [id, c])),
    partners: account.partners,
    profiles: account.customProfiles,
    calculation: [account.settings.critModel, account.settings.setBonusStacking],
    priority: [account.settings.characterOrder, account.settings.placedCharacters],
  });
}
