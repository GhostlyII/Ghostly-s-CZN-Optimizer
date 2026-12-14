import type { GameData } from '../gameData';
import type { AccountDocument } from '../../persistence/schema';
import type { Fragment, PartnerInstance } from '../types';
import { characterSetup } from './accountRanks';
import { partnerHolders, partnerPassiveText, resolvePartner, shownRecs, withPartnerChoice } from './partners';
import { scoreBuild } from './potential';
import { prepareCharacter } from './stats';
import { relicCfgOf } from '../relics/relicCombat';

/**
 * Partners page helpers (page suggestions PT1-PT12, 2026-11-23). Everything here is display only: nothing changes a score,
 * a grade, a search result or a saved build.
 */

/** Copies of the same partner grouped (PT1), in the order the list is shown (a group sits where its first copy is). */
export function groupCopies<T extends { partnerId: string }>(list: T[]): { partnerId: string; copies: T[] }[] {
  const out: { partnerId: string; copies: T[] }[] = [];
  const at = new Map<string, number>();
  for (const x of list) {
    const i = at.get(x.partnerId);
    if (i === undefined) {
      at.set(x.partnerId, out.length);
      out.push({ partnerId: x.partnerId, copies: [x] });
    } else out[i].copies.push(x);
  }
  return out;
}

/** Splits a passive text into plain and numeric parts ("+16%", "12 s", "2") so the numbers can be highlighted (PT2). */
export function highlightNumbers(text: string): { text: string; num: boolean }[] {
  const out: { text: string; num: boolean }[] = [];
  const re = /[+-]?\d+(?:\.\d+)?\s?%?/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i), num: false });
    out.push({ text: m[0], num: true });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), num: false });
  return out;
}

/** Owned characters that list a partner among their recommendations (the characters that "want" it). */
export function wantedBy(gd: GameData, account: Pick<AccountDocument, 'characters'>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [cid, recs] of Object.entries(gd.partnerRecs)) {
    if (!account.characters[cid]?.owned || !gd.characterById[cid]) continue;
    for (const r of shownRecs(recs)) {
      const list = out.get(r.partnerId) ?? [];
      if (!list.includes(cid)) list.push(cid);
      out.set(r.partnerId, list);
    }
  }
  return out;
}

export interface RaiseHint {
  kind: 'promotion' | 'level' | 'ego';
  text: string;
}

/**
 * PT6: a partner is "worth raising" when someone you own uses it (equipped) or lists it as a recommendation, and it is below
 * what the data supports: Promotion under 5, level under its cap, or Ego under the Ego the recommendation names (the
 * recommendation's own `ego` field), or, with no named Ego, an Ego step that changes the passive text. The rule is this app's
 * inference; the numbers come from the game data.
 */
export function raiseHints(gd: GameData, account: Pick<AccountDocument, 'characters'>, inst: PartnerInstance, wanted: Map<string, string[]> = wantedBy(gd, account)): RaiseHint[] {
  const def = gd.partnerById[inst.partnerId];
  if (!def) return [];
  const equipped = partnerHolders(account.characters, inst.id).length > 0;
  const wantedHere = (wanted.get(inst.partnerId) ?? []).length > 0;
  if (!equipped && !wantedHere) return [];
  const out: RaiseHint[] = [];
  if (inst.ascend < 5) out.push({ kind: 'promotion', text: `Promotion ${inst.ascend} of 5` });
  const cap = (inst.ascend + 1) * 10;
  if (inst.level < cap) out.push({ kind: 'level', text: `Level ${inst.level} of ${cap}` });
  const egoRec = Math.max(0, ...Object.entries(gd.partnerRecs).filter(([cid]) => account.characters[cid]?.owned).flatMap(([, recs]) => recs.filter((r) => r.partnerId === inst.partnerId && typeof r.ego === 'number').map((r) => r.ego as number)));
  if (egoRec > inst.limitBreak) out.push({ kind: 'ego', text: `Ego E${inst.limitBreak}, a recommendation names E${egoRec}` });
  else if (egoRec === 0 && inst.limitBreak < 4 && partnerPassiveText(def, inst.limitBreak) !== partnerPassiveText(def, inst.limitBreak + 1)) out.push({ kind: 'ego', text: `Ego E${inst.limitBreak + 1} changes the passive` });
  return out;
}

export interface PartnerBenefit {
  characterId: string;
  current: number;
  withPartner: number;
  /** Change of the build score in percent (0 when this copy is already the character's partner). */
  deltaPct: number;
  already: boolean;
}

/** Owned characters that wear at least one piece, scored with and without this partner copy (PT5); biggest gain first. */
export function partnerBenefit(gd: GameData, account: AccountDocument, inst: PartnerInstance): PartnerBenefit[] {
  const worn = new Map<string, Fragment[]>();
  for (const f of account.inventory) if (f.equippedBy && gd.characterById[f.equippedBy]) worn.set(f.equippedBy, [...(worn.get(f.equippedBy) ?? []), f]);
  const partners = [...account.partners.filter((p) => p.id !== inst.id), inst];
  const out: PartnerBenefit[] = [];
  for (const [cid, frags] of worn) {
    const st = account.characters[cid];
    if (!st?.owned) continue;
    const { cfg, p } = characterSetup(gd, account, cid);
    const current = scoreBuild(gd, p, cfg.objective, frags);
    const already = st.partnerInstanceId === inst.id;
    const withPartner = already ? current : scoreBuild(gd, prepareCharacter(gd, cid, withPartnerChoice(st, inst.id), account.settings, partners, relicCfgOf(cfg.objective)), cfg.objective, frags);
    out.push({ characterId: cid, current, withPartner, deltaPct: current > 0 && !already ? (withPartner / current - 1) * 100 : 0, already });
  }
  return out.sort((a, b) => b.deltaPct - a.deltaPct || gd.characterById[a.characterId].name.localeCompare(gd.characterById[b.characterId].name));
}

export interface PartnerSuggestion {
  characterId: string;
  instance: PartnerInstance;
  source: string;
  kind: string;
  rank?: number;
}

/** PT10: for each owned character with no partner, the first recommended partner you own that nobody has equipped (null when none). */
export function suggestPartners(gd: GameData, account: AccountDocument): (PartnerSuggestion | { characterId: string; instance: null })[] {
  const taken = new Set<string>();
  const out: (PartnerSuggestion | { characterId: string; instance: null })[] = [];
  const free = (inst: PartnerInstance) => !taken.has(inst.id) && partnerHolders(account.characters, inst.id).length === 0;
  for (const c of gd.characters) {
    const st = account.characters[c.id];
    if (!st?.owned) continue;
    if (resolvePartner(gd, st, account.partners).mode !== 'none') continue;
    let found: PartnerSuggestion | null = null;
    for (const r of shownRecs(gd.partnerRecs[c.id] ?? [])) {
      const inst = account.partners.filter((p) => p.partnerId === r.partnerId && free(p)).sort((a, b) => b.level - a.level || b.ascend - a.ascend || b.limitBreak - a.limitBreak)[0];
      if (inst) {
        found = { characterId: c.id, instance: inst, source: r.source, kind: r.kind, rank: r.rank };
        taken.add(inst.id);
        break;
      }
    }
    out.push(found ?? { characterId: c.id, instance: null });
  }
  return out;
}
