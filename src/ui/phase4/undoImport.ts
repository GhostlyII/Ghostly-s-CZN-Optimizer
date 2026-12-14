import type { ImportSummary } from '../../domain/io/importer';
import type { AccountDocument } from '../../persistence/schema';

/**
 * The last import this session, kept outside the page so Undo survives leaving and coming back.
 * Undo puts back the whole safety copy, so it is only offered while everything that copy covers
 * is exactly as the import left it.
 */
export interface LastImport {
  fileName: string;
  summary: ImportSummary;
  inventory: AccountDocument['inventory'];
  characters: AccountDocument['characters'];
  partners: AccountDocument['partners'];
  loadouts: AccountDocument['loadouts'];
  customProfiles: AccountDocument['customProfiles'];
  optimizerConfigs: AccountDocument['optimizerConfigs'];
  settings: AccountDocument['settings'];
  gameDataEdits: AccountDocument['gameDataEdits'];
  optimizerPresetVersion: AccountDocument['optimizerPresetVersion'];
}

let last: LastImport | null = null;

export function rememberLastImport(fileName: string, summary: ImportSummary, account: AccountDocument): void {
  last = { fileName, summary, inventory: account.inventory, characters: account.characters, partners: account.partners, loadouts: account.loadouts, customProfiles: account.customProfiles, optimizerConfigs: account.optimizerConfigs, settings: account.settings, gameDataEdits: account.gameDataEdits, optimizerPresetVersion: account.optimizerPresetVersion };
}

export function forgetLastImport(): void {
  last = null;
}

/** The last import if nothing it covers changed since; otherwise it is dropped and null comes back. */
export function undoableImport(account: AccountDocument): LastImport | null {
  if (!last) return null;
  const same = last.inventory === account.inventory && last.characters === account.characters && last.partners === account.partners && last.loadouts === account.loadouts && last.customProfiles === account.customProfiles && last.optimizerConfigs === account.optimizerConfigs && last.settings === account.settings && last.gameDataEdits === account.gameDataEdits && last.optimizerPresetVersion === account.optimizerPresetVersion;
  if (!same) last = null;
  return last;
}
