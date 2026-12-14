import type { GameData } from '../gameData';
import type { AccountDocument } from '../../persistence/schema';
import { APP_VERSION } from '../../persistence/schema';
import type { Fragment } from '../types';
import { toCsv } from './csv';
import { buildShareData } from './shareExport';

export const EXPORT_FORMAT = 'czno-optimizer';
export const EXPORT_VERSION = 1;
/** 'share' = "Export for a friend": pieces, saved builds and build types without anything that identifies the account (shareExport.ts). */
export type ExportKind = 'backup' | 'inventory' | 'profiles' | 'loadouts' | 'share';

export interface ExportEnvelope {
  format: typeof EXPORT_FORMAT;
  kind: ExportKind;
  version: number;
  exportedAt: string;
  appVersion: string;
  gameDataVersion: string;
  data: Record<string, unknown>;
}

export function buildExport(kind: ExportKind, account: AccountDocument, gd: GameData): ExportEnvelope {
  const base = {
    format: EXPORT_FORMAT,
    kind,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    gameDataVersion: gd.meta.dataVersion,
  } as const;
  switch (kind) {
    case 'backup':
      return { ...base, data: { account } };
    case 'inventory':
      return { ...base, data: { inventory: account.inventory } };
    case 'profiles':
      return { ...base, data: { customProfiles: account.customProfiles, characters: account.characters } };
    case 'loadouts':
      return { ...base, data: { loadouts: account.loadouts } };
    case 'share':
      return { ...base, data: { ...buildShareData(account, base.exportedAt) } };
  }
}

export function exportFileName(kind: ExportKind, ext = 'json'): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `czno-${kind}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
}

export const CSV_HEADER = [
  'id',
  'slot',
  'set',
  'rarity',
  'level',
  'main_stat',
  'main_value',
  'sub1_stat',
  'sub1_value',
  'sub2_stat',
  'sub2_value',
  'sub3_stat',
  'sub3_value',
  'sub4_stat',
  'sub4_value',
  'locked',
  'equipped_by',
  'reserved_for',
  'tags',
  'notes',
];

export function inventoryToCsv(gd: GameData, inventory: Fragment[]): string {
  const rows: (string | number | boolean | null)[][] = [CSV_HEADER];
  for (const f of inventory) {
    const subs = [0, 1, 2, 3].flatMap((i) => (f.substats[i] ? [gd.statById[f.substats[i].stat].label, f.substats[i].value] : ['', '']));
    rows.push([
      f.id,
      gd.slotById[f.slot].name,
      gd.setById[f.setId]?.name ?? f.setId,
      gd.rarityById[f.rarity].name,
      f.level,
      gd.statById[f.mainStat.stat].label,
      f.mainStat.value,
      ...subs,
      f.locked ? 'yes' : 'no',
      f.equippedBy ? gd.characterById[f.equippedBy]?.name ?? f.equippedBy : '',
      f.reservedFor ? gd.characterById[f.reservedFor]?.name ?? f.reservedFor : '',
      f.tags.join(';'),
      f.notes,
    ]);
  }
  return toCsv(rows);
}
