import type { AccountDocument } from './schema';
import { withNewDefaults, zSettings } from './schema';

/**
 * Settings every profile shares (the owner, 2026-10-24): how the app looks and behaves
 * (including the showcase picture framing, 2026-10-29),
 * the helper consents, the calculation model, and the game-data edits and override (they describe the game,
 * not an account). Everything else (inventory, characters, builds, priorities, goals, optimizer settings,
 * the sync link, backups) stays with each profile.
 */
export const SHARED_SETTING_KEYS = ['theme', 'zoom', 'appearance', 'showcaseFraming', 'alwaysOnTop', 'helperConsents', 'confirmDestructive', 'critModel', 'setBonusStacking', 'optimizerThreads', 'showAdvancedDetails', 'checkForUpdates', 'updateChannel', 'relicChaos', 'relicCountWeakness'] as const;

export interface SharedSettings {
  version: 1;
  settings: Partial<Pick<AccountDocument['settings'], (typeof SHARED_SETTING_KEYS)[number]>>;
  gameDataEdits?: Record<string, number>;
  gameDataOverride?: unknown;
}

/** The shared part of an account. */
export function extractShared(account: AccountDocument): SharedSettings {
  const settings: SharedSettings['settings'] = {};
  for (const k of SHARED_SETTING_KEYS) (settings as Record<string, unknown>)[k] = account.settings[k];
  const out: SharedSettings = { version: 1, settings };
  if (account.gameDataEdits && Object.keys(account.gameDataEdits).length) out.gameDataEdits = account.gameDataEdits;
  if (account.gameDataOverride !== undefined && account.gameDataOverride !== null) out.gameDataOverride = account.gameDataOverride;
  return out;
}

/** The account with the shared values put in. Values that do not validate are ignored, one by one. */
export function applyShared(account: AccountDocument, shared: unknown): AccountDocument {
  if (!shared || typeof shared !== 'object') return account;
  const s = shared as Partial<SharedSettings>;
  const settings = { ...account.settings } as Record<string, unknown>;
  const shape = zSettings.shape as Record<string, { safeParse(v: unknown): { success: boolean; data?: unknown } }>;
  // The shared file has its own format version and may still contain a legacy Light or Paper choice.
  const sharedSettings = withNewDefaults({ settings: s.settings }).settings as Record<string, unknown>;
  for (const k of SHARED_SETTING_KEYS) {
    const v = sharedSettings[k];
    if (v === undefined) continue;
    const r = shape[k].safeParse(v);
    if (r.success) settings[k] = r.data;
  }
  const { gameDataEdits: _e, gameDataOverride: _o, ...rest } = account;
  const edits = s.gameDataEdits && typeof s.gameDataEdits === 'object' ? Object.fromEntries(Object.entries(s.gameDataEdits).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) : null;
  return {
    ...rest,
    settings: settings as unknown as AccountDocument['settings'],
    ...(edits && Object.keys(edits).length ? { gameDataEdits: edits } : {}),
    ...(s.gameDataOverride !== undefined && s.gameDataOverride !== null ? { gameDataOverride: s.gameDataOverride } : {}),
  } as AccountDocument;
}
