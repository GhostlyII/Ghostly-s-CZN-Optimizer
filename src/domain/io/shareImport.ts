import type { GameData } from '../gameData';
import { zProfile } from '../gameData/schema';
import type { BuildProfile, Loadout } from '../types';
import { zLoadout, type AccountDocument } from '../../persistence/schema';
import { planImport, stableJson, type ImportPlan } from './importer';
import { SHARE_FORMAT } from './shareExport';

/**
 * Plans the import of a "share" file: the pieces go through the normal inventory import (so "already have" and "same stats as one you have" show in the
 * preview), plus the saved builds and custom build types. A saved build that points at a piece you already own with the same stats uses your piece.
 */
export function planShareImport(gd: GameData, account: AccountDocument, text: string, fileName: string): { ok: true; plan: ImportPlan } | { ok: false; error: string } {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
  if (obj?.format !== SHARE_FORMAT || obj.kind !== 'share') return { ok: false, error: 'This is not a shared file from Ghostly’s CZN Optimizer.' };
  if (typeof obj.version === 'number' && obj.version > 1) return { ok: false, error: `This file was exported by a newer version of Ghostly’s CZN Optimizer (format ${obj.version}).` };
  const data = (obj.data ?? {}) as Record<string, unknown>;
  const base = planImport(gd, account, JSON.stringify({ ...obj, kind: 'inventory', data: { inventory: Array.isArray(data.inventory) ? data.inventory : [] } }), fileName);
  if (!base.ok) return base;
  const plan = base.plan;
  const messages = [`Shared file from ${String(obj.exportedAt ?? 'an unknown date')}: pieces, saved builds and custom build types only. It carries no account data, and nobody wears these pieces in your account.`];

  const remap = new Map<string, string>();
  for (const it of plan.items) if (it.status === 'identical' && it.existingId) remap.set(it.incoming.id, it.existingId);
  const loadouts: Loadout[] = [];
  for (const l of Array.isArray(data.loadouts) ? data.loadouts : []) {
    const z = zLoadout.safeParse(l);
    if (z.success && gd.characterById[z.data.characterId]) loadouts.push({ ...(z.data as Loadout), slots: Object.fromEntries(Object.entries(z.data.slots).map(([s, id]) => [s, (id && remap.get(id)) || id])) });
    else messages.push('Skipped an invalid saved build.');
  }
  const customProfiles: BuildProfile[] = [];
  for (const p of Array.isArray(data.customProfiles) ? data.customProfiles : []) {
    const z = zProfile.safeParse(p);
    if (z.success && gd.characterById[z.data.characterId]) {
      const incoming = { ...(z.data as BuildProfile), custom: true };
      const mine = account.customProfiles.find((x) => x.id === incoming.id);
      if (mine && stableJson(mine) !== stableJson(incoming)) messages.push(`Importing will replace your custom build type "${mine.name}" (it has the same id as "${incoming.name}" in this file).`);
      customProfiles.push(incoming);
    } else messages.push('Skipped an invalid build type.');
  }
  return { ok: true, plan: { ...plan, loadouts, customProfiles, messages: [...messages, ...plan.messages] } };
}
