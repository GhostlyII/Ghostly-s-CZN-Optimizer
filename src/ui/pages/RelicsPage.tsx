import { SectionTabs } from '../components/SectionTabs';
import { useRemembered, writePref } from '../pagePrefs';
import { GitCompareArrows, Heart, Search, Shield, Swords, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildRoleOf, relicPoolLabel } from '../../domain/relics/advisor';
import type { AdvisorBuilds } from '../../domain/relics/kitGain';
import type { GameData } from '../../domain/gameData';
import type { AccountDocument } from '../../persistence/schema';
import { advisorBuildFor, advisorEpiphaniesFor } from '../../domain/relics/advisorBuild';
import { MAX_COMPARE, relicPickIdsByPiece, sameSlotOk, suggestedForRoster } from '../../domain/relics/rosterPicks';
import {
  CHAOS_WORLDS,
  CHAOS_WORLDS_NEWEST_FIRST,
  filterRelics,
  hasUnknownChaosSource,
  LIVE_SEASON,
  NEW_TO_CHAOS,
  newestChaosName,
  RARITY_LABEL,
  RELIC_RARITIES,
  RELIC_SLOTS,
  relicData,
  relicKinds,
  chaosWorldName,
  relicStatsByStar,
  SLOT_LABEL,
  type RelicItem,
  type RelicRarity,
  type RelicSlot,
  sortRelics,
} from '../../domain/relics/relics';
import { accountBuildRanks } from '../../domain/calc/accountRanks';
import { useStatView } from '../statView';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { useRelicChaos, useRelicCountWeakness } from '../relicChaos';
import { AttrDot, Avatar, Empty, Seg, Toggle } from '../components/common';
import { RelicChaosSelect } from '../components/RelicChaosSelect';
import { SearchSelect } from '../components/SearchSelect';
import { RelicStrip } from '../components/RelicStrip';
import { RelicWeaknessSwitch } from '../components/RelicWeaknessSwitch';
import '../styles/relicsBeta2.css';
import { RelicCompareTray, RELIC_DRAG } from '../components/RelicCompareTray';
import { RelicPicture } from '../components/RelicPicture';
import { ObtainSection, RelicTile, STAT_ICON, WorldBadge } from '../components/RelicTile';
import { isRelicNew, markRelicsSeen, readSeenRelics } from '../relicSeen';
import { KeywordText } from '../components/KeywordText';
import { shownText } from '../../domain/gameText';
import { PageSubtitle } from '../components/PageSubtitle';

const PAGE = 40;
const SUGGESTED_PAGE = 20;

/**
 * 5.0.2612 (the owner): the "Suggested" tab. Every character the player owns (unowned ones with the switch), best-built first like the Dashboard card,
 * with the same suggested relics (RelicStrip). Rows are added 20 at a time because every row runs the advisor.
 */
/** Chaos world pick lookups, kept per world and roster so a world change back to a seen world costs nothing (2026-12-12; the advice is roster-wide). */
const pickIdsCache = new Map<string, Map<string, string[]>>();
/**
 * The cache key's roster part. It names the bundled game data (game-data version, relics rip and count, applied edits) and the account's settings, so a data update
 * or a settings change never reuses an old answer; computed once per roster / account change (see useRosterSignature), not on every world change.
 */
function rosterSignature(gd: GameData, account: AccountDocument, countWeakness: boolean): string {
  let sig = `${gd.meta.dataVersion}@${gd.meta.compiledOn}|${relicData.meta.rip}#${relicData.meta.items}|${JSON.stringify(account.gameDataEdits ?? null)}|${account.optimizerPresetVersion ?? 0}|${JSON.stringify(account.settings)}|${countWeakness ? 'w' : 'n'}`;
  for (const c of gd.characters) {
    const build: AdvisorBuilds | null = advisorBuildFor(gd, account, c.id);
    sig += `|${c.id}:${buildRoleOf(gd, account, c.id) ?? ''}:${JSON.stringify(build)}:${JSON.stringify(advisorEpiphaniesFor(account, c.id) ?? null)}`;
  }
  return sig;
}
/** The roster signature, computed once per roster / account / data change. */
export function useRosterSignature(gd: GameData, account: AccountDocument, countWeakness: boolean): string {
  return useMemo(() => rosterSignature(gd, account, countWeakness), [gd, account, countWeakness]);
}
/** Piece id -> characters (ids) whose advice picks it in a Chaos world; computed on demand only, then remembered for that world and roster (signature from useRosterSignature). */
export function rosterPickIds(gd: GameData, account: AccountDocument, chaos: string, countWeakness: boolean, includeFallbacks: boolean, signature: string): Map<string, string[]> {
  const key = `${chaos}|${includeFallbacks ? 'f' : 'p'}|${signature}`;
  const hit = pickIdsCache.get(key);
  if (hit) return hit;
  const made = relicPickIdsByPiece((id) => gd.gameTables?.growthGuide?.[id]?.validSubstats ?? null, { chaos, countWeakness, epiphanyOf: (id) => advisorEpiphaniesFor(account, id) }, (id) => buildRoleOf(gd, account, id), (id) => advisorBuildFor(gd, account, id), includeFallbacks);
  if (pickIdsCache.size > 24) pickIdsCache.delete(pickIdsCache.keys().next().value as string);
  pickIdsCache.set(key, made);
  return made;
}

function SuggestedTab({ chaos, countWeakness }: { chaos: string; countWeakness: boolean }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const go = useUi((s) => s.go);
  const statView = useStatView();
  const [unowned, setUnowned] = useState(false);
  const [limit, setLimit] = useState(SUGGESTED_PAGE);
  const [query, setQuery] = useState('');
  // The ranks do not depend on the Chaos world or the weakness switch, so changing them does not recompute every character's rank.
  const settingsSig = JSON.stringify({ ...account.settings, relicChaos: null, relicCountWeakness: null });
  const rankAccount = useMemo(() => account, [account.characters, account.inventory, account.customProfiles, account.optimizerConfigs, account.partners, settingsSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const scores = useMemo(() => accountBuildRanks(gd, rankAccount, statView), [gd, rankAccount, statView]);
  /** One search for both: a character's name, or a relic's name (then every character it is suggested for is listed, with that relic marked). */
  const q = query.trim().toLowerCase();
  const matchedRelics = useMemo(() => (q ? new Set(relicData.items.filter((i) => i.name.toLowerCase().includes(q)).map((i) => i.id)) : new Set<string>()), [q]);
  // Only a relic-name search needs who each piece is suggested for (fallbacks included): computed then, not on every world change.
  const rosterSig = useRosterSignature(gd, account, countWeakness);
  const searchPickIds = useMemo(() => (matchedRelics.size ? rosterPickIds(gd, account, chaos, countWeakness, true, rosterSig) : new Map<string, string[]>()), [matchedRelics, gd, account, chaos, countWeakness, rosterSig]);
  const rows = useMemo(() => {
    const byRelic = new Set<string>();
    for (const id of matchedRelics) for (const cid of searchPickIds.get(id) ?? []) byRelic.add(cid);
    const list = gd.characters.filter((c) => (unowned || account.characters[c.id]?.owned) && (!q || c.name.toLowerCase().includes(q) || byRelic.has(c.id)));
    const rank = (id: string) => scores.get(id)?.percent ?? -1;
    return [...list].sort((a, b) => rank(b.id) - rank(a.id));
  }, [gd, account.characters, scores, unowned, q, matchedRelics, searchPickIds]);
  const shown = rows.slice(0, limit);
  return (
    <div data-testid="relic-suggested" style={{ marginTop: 12 }}>
      <div className="card row wrap relic-suggested-bar" style={{ gap: 14, alignItems: 'center', marginBottom: 12 }}>
        <RelicChaosSelect testId="relic-suggested-chaos" />
        <RelicWeaknessSwitch testId="relic-suggested-weakness" />
        <Toggle checked={unowned} onChange={(v) => { setUnowned(v); setLimit(SUGGESTED_PAGE); }} label="Show unowned" testId="relic-suggested-unowned" />
        <span className="small muted" data-testid="relic-suggested-count">{rows.length} characters</span>
      </div>
      <div className="relic-suggested-search" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', marginBottom: 12 }}>
        <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--faint)' }} />
        <input className="input" style={{ paddingLeft: 28, width: 300 }} placeholder="Search a character or a relic" aria-label="Search suggested relics by character or relic name" value={query} onChange={(e) => (setQuery(e.target.value), setLimit(SUGGESTED_PAGE))} data-testid="relic-suggested-search" />
        {q && matchedRelics.size > 0 && <span className="small muted" style={{ marginLeft: 10 }} data-testid="relic-suggested-relic-matches">{matchedRelics.size} {matchedRelics.size === 1 ? 'relic matches' : 'relics match'}</span>}
      </div>
      {rows.length === 0 ? (
        q ? <Empty title="Nothing found">No {unowned ? '' : 'owned '}character or suggested relic matches "{query.trim()}". {unowned ? '' : 'Turn on Show unowned to include the rest.'}</Empty> :
        <Empty title="No owned characters">Mark the characters you own (Teams, or each character page), or turn on Show unowned.</Empty>
      ) : (
        <div className="card relic-suggested-list">
          <div className="relic-suggested-head small muted">
            <span>Character</span>
            {RELIC_SLOTS.map((slot) => <span key={slot}>{SLOT_LABEL[slot]}</span>)}
          </div>
          {shown.map((c) => (
            <div key={c.id} className="relic-suggested-row" data-testid="relic-suggested-row">
              <div className="relic-suggested-who">
                <Avatar character={c} size={32} />
                <AttrDot attr={c.attribute} size={13} />
                <b className="ellipsis" title={c.name}>{c.name}</b>
              </div>
              <RelicStrip characterId={c.id} idPrefix={`sug-${c.id}`} compact slotColumns framedIcons highlightIds={matchedRelics} onOpen={() => go('character', { characterId: c.id })} />
            </div>
          ))}
        </div>
      )}
      {rows.length > limit && (
        <div style={{ marginTop: 12 }}>
          <button className="btn sm" onClick={() => setLimit(limit + SUGGESTED_PAGE)} data-testid="relic-suggested-more">
            Show {Math.min(SUGGESTED_PAGE, rows.length - limit)} more
          </button>
        </div>
      )}
    </div>
  );
}
/** The pieces in the Relics comparison, kept in memory until the app closes (5.0.125). */
let rememberedCompare: string[] = [];

/** Compact list view (5.0.125): one line per relic for scanning long slot groups; Compare and drag work the same as on a card. */
function RelicRow({ item, isNew, comparing, onCompare, world }: { item: RelicItem; isNew: boolean; comparing: boolean; onCompare(): void; world: string }) {
  const stars = relicStatsByStar(item.slot, item.rarity);
  const five = stars[4] ?? stars[stars.length - 1];
  const StatIcon = STAT_ICON[five.stat];
  const effect = item.lines.map((l) => shownText(l)).join(' · ');
  return (
    <div className={`relic-row rarity-${item.rarity}`} data-testid={`relic-${item.id}`} draggable onDragStart={(e) => { e.dataTransfer.setData(RELIC_DRAG, item.id); e.dataTransfer.effectAllowed = 'copy'; }} title={effect}>
      <span className="relic-row-pic"><RelicPicture item={item} size={40} /></span>
      <span className="relic-row-name">
        <b className="ellipsis">{item.name}</b>
        <span className="row relic-row-chips">
          {isNew && <span className="badge ok" data-testid="relic-new">New</span>}
          <WorldBadge item={item} world={world || 'all'} />
          <span className={`badge rarity-badge-${item.rarity}`}>{RARITY_LABEL[item.rarity]}</span>
        </span>
      </span>
      <div className="small">
        <span className="relic-row-effect">
          {item.lines.map((l, i) => (
            <span key={i}>
              {i > 0 && ' · '}
              <KeywordText text={shownText(l)} keywords={l.keywords} skip={l.createdCards} />
            </span>
          ))}
        </span>
        {hasUnknownChaosSource(item) && (
          <details>
            <summary aria-label={`Details of ${item.name}`}>Details</summary>
            <ObtainSection item={item} />
          </details>
        )}
      </div>
      <span className="relic-row-stat small nowrap" title="Stat at 5 stars">
        <StatIcon size={13} /> {five.value}
        {five.exact ? '' : '*'}
      </span>
      <button className={`chip ${comparing ? 'on' : ''}`} onClick={onCompare} aria-pressed={comparing} data-testid={`relic-compare-${item.id}`}>
        <GitCompareArrows size={12} /> {comparing ? 'Comparing' : 'Compare'}
      </button>
    </div>
  );
}

function RelicCard({ item, isNew, comparing, onCompare, world }: { item: RelicItem; isNew: boolean; comparing: boolean; onCompare(): void; world: string }) {
  return (
    <RelicTile
      item={item}
      world={world || 'all'}
      testId={`relic-${item.id}`}
      drag
      clamp
      title="Drag onto the comparison panel above the list, or use Compare"
      actions={
        <button className={`chip ${comparing ? 'on' : ''}`} onClick={onCompare} aria-pressed={comparing} title="Pick two pieces to compare them side by side" data-testid={`relic-compare-${item.id}`}>
          <GitCompareArrows size={12} /> {comparing ? 'Comparing' : 'Compare'}
        </button>
      }
      badges={
        <>
          {isNew && (
            <span className="badge ok" title={`The game lists this piece as new in ${newestChaosName()}`} data-testid="relic-new">
              New
            </span>
          )}
        </>
      }
    />
  );
}

/**
 * Relics (run 5, 2026-11-22; redesigned 2026-11-23): the game's Exploration equipment, display only. Weapon, Armor and Accessory pieces, grouped by slot,
 * with the effect first (a side bar marks Self or Team by the word ally/allies), the stat at 1 to 5 stars and the combatants the advisor suggests it for.
 * Nothing here changes a score, a grade or an optimizer result.
 */
export function RelicsPage() {
  const gd = useApp((s) => s.gd);
  const [slot, setSlot] = useRemembered<RelicSlot | null>('czno.relics.slot', null, (v): v is RelicSlot | null => v === null || RELIC_SLOTS.includes(v as RelicSlot));
  const [collapsed, setCollapsed] = useState<Set<RelicSlot>>(new Set());
  const [rarity, setRarity] = useRemembered<RelicRarity | null>('czno.relics.rarity', null, (v): v is RelicRarity | null => v === null || RELIC_RARITIES.includes(v as RelicRarity));
  // 5.0.125: relic sources are not shown or filtered until real acquisition data exists (Event / Combat / Elite / Shop / Boss). A source
  // remembered by an older version is forgotten, so it can never filter the list without being visible.
  useEffect(() => { writePref('czno.relics.source', ''); }, []);
  // 5.0.133: a Chaos world filter replaces the season filter (the old remembered season key is no longer read).
  const [world, setWorld] = useRemembered('czno.relics.world', '', (v): v is string => v === '' || v === 'general' || (typeof v === 'string' && CHAOS_WORLDS.includes(v)));
  const [scope, setScope] = useRemembered<'team' | 'self' | null>('czno.relics.scope', null, (v): v is 'team' | 'self' | null => v === null || v === 'team' || v === 'self');
  const [kind, setKind] = useRemembered('czno.relics.kind', '', (v): v is string => v === '' || (typeof v === 'string' && relicKinds().includes(v)));
  const [text, setText] = useRemembered('czno.relics.text', '', (v): v is string => typeof v === 'string');
  // 5.0.133: a new key, so an "off" left by the old Sortie dropdown does not carry over (New to Chaos is on by default again).
  const [thisSeason, setThisSeason] = useRemembered('czno.relics.newToChaos', true, (v): v is boolean => typeof v === 'boolean');
  /** 5.0.133 (the owner's tester): Sortie pieces have their own section and are never mixed into the Chaos list. */
  const [section, setSection] = useRemembered<'chaos' | 'sortie' | 'joint' | 'suggested'>('czno.relics.section', 'chaos', (v): v is 'chaos' | 'sortie' | 'joint' | 'suggested' => v === 'chaos' || v === 'sortie' || v === 'joint' || v === 'suggested');
  /** Sortie and Joint Operation pieces are not Chaos pieces: no Chaos filters, no roster filter. */
  const sortie = section === 'sortie' || section === 'joint';
  const joint = section === 'joint';
  const sectionWord = joint ? 'Joint Operation' : sortie ? 'Sortie' : 'Chaos';
  /** Only pieces the advisor suggests for a character the player owns (Q34). The advice covers the chosen Chaos world's pieces plus General. */
  const [rosterOnly, setRosterOnly] = useRemembered('czno.relics.roster', false, (v): v is boolean => typeof v === 'boolean');
  /** Up to two pieces picked for the side-by-side compare (Q34); picking a third drops the oldest. */
  // Cards or a compact one-line list (5.0.125), remembered on this PC.
  const [view, setView] = useRemembered<'cards' | 'list'>('czno.relics.view', 'cards', (v): v is 'cards' | 'list' => v === 'cards' || v === 'list');
  // Compare memory (5.0.125): the compared pieces stay until the app closes.
  const [cmp, setCmpState] = useState<string[]>(() => rememberedCompare);
  const setCmp = (next: string[]) => { rememberedCompare = next; setCmpState(next); };
  const toast = useUi((s) => s.toast);
  const relicOf = (id: string) => relicData.items.find((i) => i.id === id);
  /** Adds to the tray: one slot only, at most MAX_COMPARE; a refusal says why and nothing is dropped silently. */
  const addCompare = (id: string) => {
    const item = relicOf(id);
    if (!item) return;
    if (cmp.includes(id)) return toast(`${item.name} is already in the comparison.`, 'info');
    if (cmp.length >= MAX_COMPARE) return toast(`The comparison holds ${MAX_COMPARE} pieces. Remove one with its X first.`, 'warning');
    const current = cmp.map(relicOf).filter((i): i is RelicItem => !!i);
    if (!sameSlotOk(current, item)) return toast(`The comparison is for one slot at a time (${SLOT_LABEL[current[0].slot]}). Clear it or remove those first to compare ${SLOT_LABEL[item.slot]} pieces.`, 'warning');
    setCmp([...cmp, id]);
  };
  const toggleCompare = (id: string) => (cmp.includes(id) ? setCmp(cmp.filter((x) => x !== id)) : addCompare(id));
  const replaceCompare = (index: number, id: string) => {
    const item = relicOf(id);
    if (!item) return;
    if (cmp.includes(id)) return toast(`${item.name} is already in the comparison.`, 'info');
    const others = cmp.filter((_, i) => i !== index).map(relicOf).filter((i): i is RelicItem => !!i);
    if (!sameSlotOk(others, item)) return toast(`The comparison is for one slot at a time (${SLOT_LABEL[others[0].slot]}).`, 'warning');
    setCmp(cmp.map((x, i) => (i === index ? id : x)));
  };
  const moveCompare = (from: number, to: number) => {
    if (from === to || from < 0 || from >= cmp.length) return;
    const next = [...cmp];
    const [x] = next.splice(from, 1);
    next.splice(Math.min(to, next.length), 0, x);
    setCmp(next);
  };
  const [limit, setLimit] = useState(PAGE);
  /** Pieces shown on an earlier visit (read once): the "New" badge shows for live-season pieces not in it, then they are remembered. */
  const [seenBefore] = useState(() => readSeenRelics());

  const kinds = useMemo(() => relicKinds().filter((k) => k !== 'flavor'), []);
  const roleAccount = useApp((s) => s.account);
  const savedChaos = useRelicChaos();
  const chaos = section === 'chaos' && CHAOS_WORLDS.includes(world) ? world : savedChaos;
  const poolLabel = relicPoolLabel(chaos);
  const countWeakness = useRelicCountWeakness();
  const ownedIds = useMemo(() => new Set(Object.values(roleAccount.characters).filter((c) => c?.owned).map((c) => c.characterId)), [roleAccount.characters]);
  /** Words in the search box pause every filter (and the section split), so any piece can be found; the saved filters apply again when it is cleared. */
  const searching = text.trim() !== '';
  // The roster filter is the only user of the roster-wide advice here: computed while it is on (and remembered per world), never otherwise.
  const rosterFilterOn = rosterOnly && !sortie && !searching;
  const rosterSig = useRosterSignature(gd, roleAccount, countWeakness);
  const pickIds = useMemo(() => (rosterFilterOn ? rosterPickIds(gd, roleAccount, chaos, countWeakness, false, rosterSig) : null), [rosterFilterOn, gd, roleAccount, chaos, countWeakness, rosterSig]);
  const rows = useMemo(() => {
    const all = filterRelics(relicData.items, { newInSeason: thisSeason && !sortie ? LIVE_SEASON : null, hideSortie: !sortie, onlySortie: section === 'sortie', hideJoint: !joint, onlyJoint: joint, slot, rarity, source: null, world: sortie ? null : world || null, scope, kind: kind || null, text, hideFlavor: false, searchPausesFilters: true });
    // The advisor suggests Chaos pieces only, so the roster filter does not apply in the Sortie and Joint Operation sections.
    return pickIds ? suggestedForRoster(all, pickIds, ownedIds) : all;
  }, [thisSeason, sortie, joint, section, slot, rarity, world, scope, kind, text, searching, pickIds, ownedIds]);
  const compared = cmp.map((id) => relicData.items.find((i) => i.id === id)).filter((i): i is RelicItem => !!i);
  const shown = useMemo(() => sortRelics(rows).slice(0, limit), [rows, limit]);
  // A Chaos world change starts the list again at the first page, so the page never re-renders every card that was scrolled in.
  useEffect(() => { setLimit(PAGE); }, [chaos]);
  const sentinel = useRef<HTMLDivElement>(null);
  const more = rows.length > limit && collapsed.size === 0;
  // The rest of the cards load as the user scrolls: a sentinel under the list asks for the next page when it comes into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!more || !el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setLimit((l) => l + PAGE); }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [more, limit]);
  const groups = RELIC_SLOTS.map((s) => ({ slot: s, items: shown.filter((i) => i.slot === s), total: rows.filter((i) => i.slot === s).length })).filter((g) => g.items.length);
  useEffect(() => {
    markRelicsSeen(shown.filter((i) => i.newInSeason === LIVE_SEASON).map((i) => i.id));
  }, [shown]);
  // the owner 2026-12-12: the .5 footnote only when an open section shows a starred value (the cards show the 5-star stat).
  const hasRounded = shown.some((i) => !collapsed.has(i.slot) && relicStatsByStar(i.slot, i.rarity)[4]?.exact === false);
  const reset = () => {
    setSlot(null);
    setRarity(null);
    setWorld('');
    setScope(null);
    setKind('');
    setText('');
    setThisSeason(true);
    setRosterOnly(false);
    setLimit(PAGE);
  };
  const filtered = (rosterOnly && !sortie) || slot || rarity || (world && !sortie) || scope || kind || text || (!thisSeason && !sortie);
  const chip = (on: boolean, label: string, click: () => void, testId: string, title?: string) => (
    <button key={label} className={`chip ${on ? 'on' : ''}`} onClick={() => (click(), setLimit(PAGE))} data-testid={testId} title={title}>
      {label}
    </button>
  );

  return (
    <div className="page page-relics" data-testid="page-relics">
      <div className="page-head">
        <div>
          <h1>Relics</h1>
          <PageSubtitle short="The game's relics by Chaos world." more={`Starts with the pieces new to ${newestChaosName()}. Browsing this list changes nothing; the relics of your Save Data count before combat (character page and Optimizer).`} />

        </div>
      </div>
      <SectionTabs label="Relic sections"
          value={section}
          onChange={(v) => { setSection(v); setLimit(PAGE); }}
          options={[{ value: 'chaos', label: 'Chaos relics' }, { value: 'sortie', label: 'Sortie relics' }, { value: 'joint', label: 'Joint Operation relics' }, { value: 'suggested', label: 'Suggested' }]}
          testId="relic-section"
      >
            <details className="small muted on-art-note" style={{ marginTop: 4 }} data-testid="relic-about">
              <summary>About this page</summary>
              <p style={{ marginTop: 6 }}>
                {relicData.meta.items} pieces (Weapon, Armor, Accessory), read from the game data. This list does not change any score, grade or optimizer result; the Save Data relics on a character's page do (before combat: stat goals, and the stats the optimizer scores). A piece's stat at 1 to 5 stars is its tier value times
                the rarity rate: Weapon gives Attack, Armor Defense, Accessory Health. An effect is marked Ally effect (green bar) when its text says ally or allies, otherwise Wearer effect (blue bar). Each piece is filed under the Chaos
                world whose collection or equipment rewards include it (some are in several); General pieces are not tied to one world. The list starts with the pieces new to {newestChaosName()}, the
                newest world. Sortie equipment is used in Sortie only and has its own section.
                Use "Suggested for owned characters" to keep the pieces suggested for characters you own.
              </p>
            </details>
        {section === 'suggested' && <SuggestedTab chaos={chaos} countWeakness={countWeakness} />}
        {section === 'sortie' && (
          <p className="small muted" style={{ margin: '8px 0 0' }} data-testid="relic-sortie-note">
            Sortie equipment is used in Sortie only: it cannot be acquired or saved for Chaos.
          </p>
        )}
        {joint && (
          <p className="small muted" style={{ margin: '8px 0 0' }} data-testid="relic-joint-note">
            Joint Operation equipment is used in Joint Operation only: it cannot be acquired or saved for Chaos.
          </p>
        )}
        {section !== 'suggested' && (<>
        <div className="card relic-filters" style={{ margin: '12px 0' }}>
          <div className="row wrap" style={{ gap: 14, alignItems: 'center' }}>
            <div className="row" style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--faint)' }} />
              <input className="input" style={{ paddingLeft: 28, width: 240 }} placeholder="Search name, effect, keyword" value={text} onChange={(e) => (setText(e.target.value), setLimit(PAGE))} data-testid="relic-search" />
            </div>
            {searching && <span className="small muted" data-testid="relic-search-all">Searching all {sectionWord} relics, filters paused</span>}
            <div className="row wrap" style={{ gap: 5 }}>
              <span className="tiny faint">Slot</span>
              {RELIC_SLOTS.map((s) => chip(slot === s, SLOT_LABEL[s], () => setSlot(slot === s ? null : s), `relic-slot-${s}`))}
            </div>
            <div className="row wrap" style={{ gap: 5 }}>
              <span className="tiny faint">Rarity</span>
              {RELIC_RARITIES.map((r) => chip(rarity === r, RARITY_LABEL[r], () => setRarity(rarity === r ? null : r), `relic-rarity-${r}`))}
            </div>
            <div className="row wrap" style={{ gap: 5 }}>
              <span className="tiny faint">Show</span>
              {!sortie && chip(thisSeason, NEW_TO_CHAOS, () => setThisSeason(!thisSeason), 'relic-this-season')}
              {chip(scope === 'self', 'Wearer effect', () => setScope(scope === 'self' ? null : 'self'), 'relic-scope-self-filter')}
              {chip(scope === 'team', 'Ally effect', () => setScope(scope === 'team' ? null : 'team'), 'relic-scope-team-filter')}
              {!sortie && chip(rosterOnly, 'Suggested for owned characters', () => setRosterOnly(!rosterOnly), 'relic-roster-filter', `Pieces suggested for characters you own from ${poolLabel}`)}
            </div>
          </div>
          <div className="row wrap" style={{ gap: 10, marginTop: 8 }}>
            {!sortie && (
              <SearchSelect
                size="sm"
                chevron
                options={[
                  { value: '', label: 'All Chaos worlds' },
                  { value: 'general', label: 'General (not tied to one world)' },
                  ...CHAOS_WORLDS_NEWEST_FIRST.map((w) => ({ value: w, label: chaosWorldName(w) })),
                ]}
                value={world}
                onChange={(v) => {
                  setWorld(v);
                  // a world's pieces are mostly not new, so picking one turns "New in latest world" off
                  if (v) setThisSeason(false);
                  setLimit(PAGE);
                }}
                placeholder="All Chaos worlds"
                ariaLabel="Chaos world"
                testId="relic-world"
              />
            )}
            <SearchSelect
              size="sm"
              chevron
              options={[{ value: '', label: 'Effect: any' }, ...kinds.map((k) => ({ value: k, label: k }))]}
              value={kind}
              onChange={(v) => (setKind(v), setLimit(PAGE))}
              placeholder="Effect: any"
              ariaLabel="Effect kind"
              testId="relic-kind"
            />
            <button className="btn ghost sm" disabled={!filtered} onClick={reset} data-testid="relic-clear">
              Clear filters
            </button>
            <span className="small muted" data-testid="relic-count">
              {searching ? `${rows.length} ${rows.length === 1 ? 'piece' : 'pieces'} found in ${sectionWord}` : `${rows.length} ${sectionWord} relics${thisSeason && !sortie ? ` · new in ${newestChaosName()}` : ''}`}
            </span>
            <span style={{ marginLeft: 'auto' }}>
              <Seg size="sm" value={view} onChange={setView} options={[{ value: 'cards', label: 'Cards' }, { value: 'list', label: 'List' }]} testId="relic-view" />
            </span>
          </div>
        </div>
        <RelicCompareTray items={compared} onRemove={(id) => setCmp(cmp.filter((x) => x !== id))} onClear={() => setCmp([])} onAdd={addCompare} onReplace={replaceCompare} onMove={moveCompare} />
        {rows.length === 0 ? (
          <Empty title="No relic matches">
            {rosterOnly && !ownedIds.size
              ? 'Mark the characters you own (Teams, or each character page) to see the pieces suggested for them.'
              : 'Clear a filter or change the search.'}
          </Empty>
        ) : (
          groups.map((g) => (
            <section key={g.slot} className="relic-group" data-testid={`relic-group-${g.slot}`}>
              <h2 className="relic-group-title">
                <button
                  type="button"
                  className="btn ghost sm"
                  aria-expanded={!collapsed.has(g.slot)}
                  data-testid={`relic-toggle-${g.slot}`}
                  onClick={() => setCollapsed((c) => { const n = new Set(c); if (n.has(g.slot)) n.delete(g.slot); else n.add(g.slot); return n; })}
                  style={{ font: 'inherit', padding: '0 6px', marginRight: 6 }}
                >
                  {collapsed.has(g.slot) ? '▸' : '▾'}
                </button>
                {SLOT_LABEL[g.slot]} <span className="tiny faint">{g.total}</span>
              </h2>
              {!collapsed.has(g.slot) && view === 'cards' && (
                <div className="relic-grid">
                  {g.items.map((it) => (
                    <RelicCard key={it.id} item={it} isNew={isRelicNew(it, LIVE_SEASON, seenBefore)} comparing={cmp.includes(it.id)} onCompare={() => toggleCompare(it.id)} world={world} />
                  ))}
                </div>
              )}
              {!collapsed.has(g.slot) && view === 'list' && (
                <div className="relic-list" data-testid={`relic-list-${g.slot}`}>
                  {g.items.map((it) => (
                    <RelicRow key={it.id} item={it} isNew={isRelicNew(it, LIVE_SEASON, seenBefore)} comparing={cmp.includes(it.id)} onCompare={() => toggleCompare(it.id)} world={world} />
                  ))}
                </div>
              )}
            </section>
          ))
        )}
        {hasRounded && (
          <p className="small muted" style={{ marginTop: 10 }} data-testid="relic-footnote">
            * The product ends in .5; how the game rounds it is not confirmed.
          </p>
        )}
        {more && (
          <div ref={sentinel} style={{ marginTop: 12 }}>
            <button className="btn sm" onClick={() => setLimit(limit + PAGE)} data-testid="relic-more">
              Show {Math.min(PAGE, rows.length - limit)} more
            </button>
          </div>
        )}
        </>)}
      </SectionTabs>
    </div>
  );
}
