import { matches } from '../keybinds';
import { useResetPage } from '../pagePrefs';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowDownUp, ArrowUp, Bookmark, Columns3, Copy, Download, Equal, Filter, Grid3x3, Lock, Pencil, Plus, Search, SlidersHorizontal, Star, Table2, Tags, Trash2, TrendingUp, Unlock, UserMinus, X } from 'lucide-react';
import { Fragment as ReactFragment, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { accountStatModels, characterSetup, selectedPreset } from '../../domain/calc/accountRanks';
import { ratePiece, ratingContext, type PieceRating, type RatingContext } from '../../domain/calc/pieceRating';
import { buildRoleOf } from '../../domain/relics/advisor';
import { assessInventory } from '../../domain/calc/assessment';
import { potentialAcross, potentialScorer, type PotentialSummary } from '../../domain/calc/potential';
import { critValue, critValueTitle } from '../../domain/calc/critValue';
import { validateFragment } from '../../domain/calc/rolls';
import { clearChip, COLUMNS, defaultViewState, filterChips, gradeClass, gridTemplate, groupRows, gridMinWidth, readColumns, readViewState, UPGRADE_MIN_POTENTIAL, vsWorn, wornIndex, worthUpgrading, writeColumns, writeViewState, type ColumnId, type GroupBy, type TableRow, type VsWorn } from '../../domain/inventory/pageInsights';
import { PiecePreview } from '../components/PiecePreview';
import '../styles/phase2.css';
import { SearchSelect } from '../components/SearchSelect';
import { applyFilter, emptyFilter, isFilterActive, sortFragments, type SortKey } from '../../domain/inventory/filter';
import { findDuplicateGroups } from '../../domain/inventory/ops';
import { groupByReserved, savedBuildsUsing, sortByUpgradeGain, unusedPieceIds, upgradeGain } from '../../domain/inventory/laneBInsights';
import { fragmentKey, newId } from '../../domain/io/importer';
import { exportFileName } from '../../domain/io/exportFormat';
import { RARITY_IDS, SLOT_IDS, type Fragment, type InventoryFilter, type StatId } from '../../domain/types';
import { APP_VERSION } from '../../persistence/schema';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { Avatar, Callout, Empty, InfoTip, Modal, NumberInput, PieceImage, Popover, PotentialBadge, RankBadge, Seg, SetBadge, SlotBadge, Tip, Toggle } from '../components/common';
import { FIT_MIN, FragmentCard, type PieceFit } from '../components/FragmentCard';
import { FragmentEditor } from '../components/FragmentEditor';
import { fmtStat, plural } from '../format';
import { useProfiles } from '../hooks';
import { useAdvanced } from '../advanced';

function MultiCheck<T extends string>(props: { options: { value: T; label: ReactNode }[]; value: T[]; onChange(v: T[]): void }) {
  return (
    <div className="stack tight">
      <button className="btn sm" disabled={props.value.length === 0} onClick={() => props.onChange([])} data-testid="multicheck-clear">
        Clear{props.value.length ? ` (${props.value.length})` : ''}
      </button>
      {props.options.map((o) => (
        <label key={o.value} className="check">
          <input type="checkbox" checked={props.value.includes(o.value)} onChange={(e) => props.onChange(e.target.checked ? [...props.value, o.value] : props.value.filter((v) => v !== o.value))} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

/** Grid card sizing. Rows size to their content (measured); this is only the first-paint estimate. */
const CARD_EST_H = 215;
const CARD_MIN_W = 240;
const CARD_GAP = 14;
const ROW_H = 38;

/** Built-in presets: legendary pieces worth upgrading, and pieces no character can use (dismantle candidates). */
const DISMANTLE_MAX_POTENTIAL = 30;
const POTENTIAL_TIP =
  'Potential: how close a piece can get to a perfect piece for a character, 0-100. The big number is the average expected after the remaining upgrades, the small one the best case (every upgrade a maximum roll on the best sub-stat). 100 = +5 Legendary with the four most valuable sub-stats and every roll maximal; about 60 matches the pieces behind build rank SS. With several characters, each piece shows the one it suits best. Uses each character\'s Optimizer settings (Optimize for); set effects are not counted.';

/** Lane B (Q23, Q27): two more choices on top of the stored sort and grouping. The 'upgradeGain' sort is stored with the other sorts (the view state keeps any sort key as text); only the 'reserved' grouping is remembered just until the page closes (it is saved as no grouping). */
type InvSort = SortKey | 'upgradeGain';
type InvGroup = GroupBy | 'reserved';

export function InventoryPage({ navigation }: { navigation?: ReactNode } = {}) {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const settings = useApp((s) => s.account.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const updateFragments = useApp((s) => s.updateFragments);
  const deleteFragments = useApp((s) => s.deleteFragments);
  const duplicateFragment = useApp((s) => s.duplicateFragment);
  const unequip = useApp((s) => s.unequip);
  const removeSampleData = useApp((s) => s.removeSampleData);
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const focusId = useUi((s) => s.inventoryFocusId);
  // IN11: the last sort, filter and grouping are remembered on this PC (browser storage; not part of the account).
  const [remembered] = useState(() => readViewState());
  const [filter, setFilter] = useState<InventoryFilter>(() => {
    // Opened from the Dashboard's set-by-slot table: start on that set and slot (used once).
    const preset = useUi.getState().inventoryPreset;
    return preset ? { ...emptyFilter(), ...(preset.sets ? { sets: preset.sets } : {}), ...(preset.slots ? { slots: preset.slots as InventoryFilter['slots'] } : {}) } : remembered.filter;
  });
  const [sortKey, setSortKey] = useState<InvSort>(remembered.sortKey as InvSort);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(remembered.sortDir);
  const [groupBy, setGroupBy] = useState<InvGroup>(remembered.groupBy);
  const [tint, setTint] = useState(remembered.tint);
  const [columns, setColumnsState] = useState<ColumnId[]>(() => readColumns());
  const setColumns = (c: ColumnId[]) => {
    setColumnsState(c);
    writeColumns(c);
  };
  const [preview, setPreview] = useState<{ f: Fragment; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set(focusId ? [focusId] : []));
  const [lastClicked, setLastClicked] = useState<string | null>(null);
  const [editing, setEditing] = useState<Fragment | null | 'new'>(null);
  /** '' = owned characters (everyone if none is owned), '__all__' = every character, else one character. */
  const [potFor, setPotFor] = useState<string>(remembered.potFor === '__all__' || remembered.potFor === '' || useApp.getState().gd.characterById[remembered.potFor] ? remembered.potFor : '');
  const [dupesOnly, setDupesOnly] = useState(remembered.dupesOnly);
  const [warningsOnly, setWarningsOnly] = useState(false);
  /** Q25: only pieces no build uses (not worn, in no saved build, not reserved). Optimizer results do not count as use. */
  const [unusedOnly, setUnusedOnly] = useState(false);
  /** One full reset of everything that narrows the list (the filter and the three More-menu switches). */
  const clearAllFilters = () => { setFilter(emptyFilter()); setDupesOnly(false); setWarningsOnly(false); setUnusedOnly(false); };
  useResetPage(clearAllFilters);
  const [comparing, setComparing] = useState(false);
  const [tagInput, setTagInput] = useState<string | null>(null);
  const [presetName, setPresetName] = useState<string | null>(null);
  const view = settings.inventoryView;
  const searchRef = useRef<HTMLInputElement>(null);

  const one = potFor !== '' && potFor !== '__all__' ? potFor : null;
  const profiles = useProfiles(one ?? '__none__');
  const characters = useApp((s) => s.account.characters);
  const customProfiles = useApp((s) => s.account.customProfiles);
  const optimizerConfigs = useApp((s) => s.account.optimizerConfigs);
  const partners = useApp((s) => s.account.partners);
  const profile = one ? selectedPreset(gd, one, profiles, characters[one]?.activeProfileId) : null;
  const ownedCount = useMemo(() => gd.characters.filter((c) => characters[c.id]?.owned).length, [gd, characters]);
  const models = useMemo(
    () => accountStatModels(gd, { characters, customProfiles, optimizerConfigs, settings, partners }, one ? [one] : potFor === '__all__' ? gd.characters.map((c) => c.id) : undefined),
    [gd, characters, customProfiles, optimizerConfigs, settings, partners, potFor, one],
  );
  const scorers = useMemo(() => new Map([...models].map(([cid, m]) => [cid, potentialScorer(gd, m)] as const)), [gd, models]);
  const potOf = useMemo(() => {
    const cache = new WeakMap<Fragment, PotentialSummary>();
    return (f: Fragment) => {
      let p = cache.get(f);
      if (!p) {
        p = potentialAcross(scorers, f);
        cache.set(f, p);
      }
      return p;
    };
  }, [scorers]);
  // Piece grade on the build-grade scale (SSS to F; the owner, 2026-11-27). One character chosen: graded for them. 'Any': the best grade across the
  // characters of the chosen role (DPS or Support). The grade is how strong the rolls are for that character, not a pick of the best piece.
  const [gradeRole, setGradeRole] = useState<'dps' | 'support'>('dps');
  const advanced = useAdvanced();
  // The View menu is marked while any of its choices differs from the plain view (5.0.135).
  const viewChanged = groupBy !== 'none' || tint !== 'off' || potFor !== '' || gradeRole !== 'dps';
  const gradeCtxs = useMemo(() => {
    const src = { characters, customProfiles, optimizerConfigs, settings, partners };
    const out: { cid: string; role: 'dps' | 'support'; ctx: RatingContext }[] = [];
    for (const [cid, m] of models) out.push({ cid, role: buildRoleOf(gd, { characters, customProfiles }, cid) === 'support' ? 'support' : 'dps', ctx: ratingContext(gd, m, characterSetup(gd, src, cid).profile) });
    return out;
  }, [gd, models, characters, customProfiles, optimizerConfigs, settings, partners]);
  const gradeOf = useMemo(() => {
    const pool = one ? gradeCtxs.filter((g) => g.cid === one) : gradeCtxs.filter((g) => g.role === gradeRole);
    const cache = new WeakMap<Fragment, { rating: PieceRating; cid: string } | null>();
    return (f: Fragment) => {
      if (cache.has(f)) return cache.get(f)!;
      let best: { rating: PieceRating; cid: string } | null = null;
      for (const g of pool) {
        const r = ratePiece(gd, g.ctx, f);
        if (!best || r.percent > best.rating.percent) best = { rating: r, cid: g.cid };
      }
      cache.set(f, best);
      return best;
    };
  }, [gd, gradeCtxs, one, gradeRole]);
  // IN6: the piece the character a free piece suits best wears in that slot, and which one is better for that character.
  const wornBy = useMemo(() => wornIndex(inventory), [inventory]);
  const vsOf = useMemo(() => {
    const cache = new WeakMap<Fragment, VsWorn | null>();
    const scoreFor = (cid: string, f: Fragment) => scorers.get(cid)?.(f) ?? null;
    return (f: Fragment) => {
      if (cache.has(f)) return cache.get(f)!;
      const v = vsWorn(f, inventory, potOf(f), scoreFor, wornBy);
      cache.set(f, v);
      return v;
    };
  }, [scorers, inventory, potOf, wornBy]);
  // IN10: the Discard verdict of Fragment Analysis is the piece the game's trash mark would go on (worn pieces never get it).
  const loadouts = useApp((s) => s.account.loadouts);
  const unusedIds = useMemo(() => unusedPieceIds(inventory, loadouts), [inventory, loadouts]);
  const assessed = useMemo(
    () => (columns.includes('marks') || view === 'grid' ? assessInventory(gd, { inventory, characters, customProfiles, optimizerConfigs, settings, partners, loadouts }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gd, inventory, characters, customProfiles, optimizerConfigs, settings, partners, loadouts, columns.includes('marks'), view === 'grid'],
  );
  const trashIds = useMemo(() => new Set(assessed ? inventory.filter((f) => !f.equippedBy && assessed.get(f.id)?.verdict === 'discard').map((f) => f.id) : []), [assessed, inventory]);
  const potScope: 'one' | 'many' = one ? 'one' : 'many';
  // "Fragment Potential for": the characters (of the "Fragment Potential for" choice) this piece scores at least
  // FIT_MIN for after its remaining upgrades on average, best first.
  const fitsOf = useMemo(() => {
    const scorers = [...models].map(([cid, m]) => [cid, potentialScorer(gd, m)] as const);
    const cache = new WeakMap<Fragment, PieceFit[]>();
    return (f: Fragment) => {
      let fits = cache.get(f);
      if (!fits) {
        fits = scorers.map(([characterId, score]) => ({ characterId, score: score(f).average })).filter((x) => x.score >= FIT_MIN);
        fits.sort((a, b) => b.score - a.score);
        cache.set(f, fits);
      }
      return fits;
    };
  }, [gd, models]);
  const highlight = useMemo(() => {
    const m = one ? models.get(one) : undefined;
    return m ? m.ranked.filter((s) => (m.perUnit[s] ?? 0) > 0).slice(0, 4) : [];
  }, [one, models]);

  const dupeKeys = useMemo(() => new Set(findDuplicateGroups(inventory).map((g) => fragmentKey(g[0]))), [inventory]);
  const warnIds = useMemo(() => (warningsOnly ? new Set(inventory.filter((f) => f.valueCheck === 'failed' || validateFragment(gd, f).warnings.length > 0).map((f) => f.id)) : null), [warningsOnly, inventory, gd]);

  // Sorting re-renders the grid; deferring it keeps the sort menu responsive while the list catches up.
  const sortKeyShown = useDeferredValue(sortKey);
  const sortDirShown = useDeferredValue(sortDir);
  const list = useMemo(() => {
    let l = applyFilter(gd, inventory, filter, potOf);
    if (dupesOnly) l = l.filter((f) => dupeKeys.has(fragmentKey(f)));
    if (warnIds) l = l.filter((f) => warnIds.has(f.id));
    if (unusedOnly) l = l.filter((f) => unusedIds.has(f.id));
    const sorted = !dupesOnly && sortKeyShown === 'upgradeGain' ? sortByUpgradeGain(l, potOf, sortDirShown) : sortFragments(gd, l, dupesOnly || sortKeyShown === 'upgradeGain' ? 'set' : sortKeyShown, sortDirShown, potOf, (f) => gradeOf(f)?.rating.percent ?? null);
    return dupesOnly ? [...sorted].sort((a, b) => fragmentKey(a).localeCompare(fragmentKey(b))) : sorted;
  }, [gd, inventory, filter, sortKeyShown, sortDirShown, dupesOnly, dupeKeys, warnIds, potOf, unusedOnly, unusedIds, gradeOf]);

  const tableRows = useMemo(() => (groupBy === 'reserved' ? groupByReserved(gd, list) : groupRows(gd, list, groupBy, potOf)), [gd, list, groupBy, potOf]);
  useEffect(() => {
    writeViewState({ filter, sortKey, sortDir, potFor, dupesOnly, groupBy: groupBy === 'reserved' ? 'none' : groupBy, tint });
  }, [filter, sortKey, sortDir, potFor, dupesOnly, groupBy, tint]);
  const chips = useMemo(() => filterChips(gd, filter, { dupesOnly, warningsOnly }), [gd, filter, dupesOnly, warningsOnly]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || document.querySelector('[role="dialog"], [role="alertdialog"], .drawer, .popover-panel')) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return;
      if (matches(e, 'invSearch')) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (matches(e, 'invAdd')) {
        e.preventDefault();
        setEditing('new');
      } else if (matches(e, 'invSelectAll')) {
        e.preventDefault();
        setSelected(new Set(list.map((f) => f.id)));
      } else if (e.key === 'Escape') setSelected(new Set());
      else if (matches(e, 'invDelete') && selected.size) void bulkDelete();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toggleSelect = (f: Fragment, e: React.MouseEvent) => {
    const next = new Set(selected);
    if (e.shiftKey && lastClicked) {
      const a = list.findIndex((x) => x.id === lastClicked);
      const b = list.findIndex((x) => x.id === f.id);
      if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(list[i].id);
    } else if (e.ctrlKey || e.metaKey || selected.size > 0) {
      if (next.has(f.id)) next.delete(f.id);
      else next.add(f.id);
    } else {
      setEditing(f);
      return;
    }
    setLastClicked(f.id);
    setSelected(next);
  };

  const ids = [...selected];
  const bulkDelete = async () => {
    const equippedCount = inventory.filter((f) => selected.has(f.id) && f.equippedBy).length;
    const lockedCount = inventory.filter((f) => selected.has(f.id) && f.locked).length;
    if (
      settings.confirmDestructive &&
      !(await confirm({
        title: `Delete ${plural(ids.length, 'fragment')}?`,
        body: `${equippedCount ? `${equippedCount} of them are equipped. ` : ''}${lockedCount ? `${lockedCount} are locked. ` : ''}Saved builds will show these pieces as missing. You can undo with Ctrl+Z.`,
        confirmLabel: 'Delete',
        danger: true,
      }))
    )
      return;
    deleteFragments(ids);
    setSelected(new Set());
    toast(`Deleted ${plural(ids.length, 'fragment')}.`, 'success', undefined, { label: 'Undo', run: () => useApp.getState().undo() });
  };

  const exportSelected = async () => {
    const items = inventory.filter((f) => selected.has(f.id));
    const text = JSON.stringify({ format: 'czno-optimizer', kind: 'inventory', version: 1, exportedAt: new Date().toISOString(), appVersion: APP_VERSION, gameDataVersion: gd.meta.dataVersion, data: { inventory: items } }, null, 2);
    if (window.czno) {
      const r = await window.czno.files.saveText(exportFileName('inventory'), text);
      if (!r.canceled) toast(`Exported ${plural(items.length, 'fragment')}.`, 'success');
    }
  };

  const filterActive = isFilterActive(filter) || dupesOnly || !!warnIds || unusedOnly;
  const qualityActive = filter.minRollQuality !== null || filter.minPotential !== null || filter.maxPotential !== null;
  const pct = (v: number | null) => (v === null ? null : Math.max(0, Math.min(100, v)));
  const sampleCount = useMemo(() => inventory.filter((f) => f.source.kind === 'sample').length, [inventory]);

  return (
    <div className="page inventory-page" data-testid="page-inventory" style={{ paddingBottom: 12 }}>
      <div className="page-head">
        <div>
          <h1>Inventory</h1>
          <p>
            {plural(inventory.length, 'Memory Fragment')}. Click a fragment to edit it; Ctrl/Shift-click to select several.
          </p>
        </div>
        <div className="actions">
          {sampleCount > 0 && (
            <button
              className="btn"
              onClick={async () => {
                if (await confirm({ title: 'Remove sample fragments?', body: `${sampleCount} generated sample fragments will be deleted. Your own fragments are not touched.`, confirmLabel: 'Remove samples', danger: true })) {
                  const n = removeSampleData();
                  toast(`Removed ${n} sample fragments.`, 'success');
                }
              }}
            >
              Remove sample data
            </button>
          )}
          <button className="btn primary" onClick={() => setEditing('new')} data-testid="inv-add" title="Add a fragment (N)">
            <Plus size={15} /> Add fragment
          </button>
        </div>
      </div>
      {navigation}

      <div className="card tight czn-card" style={{ marginBottom: 10 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="row" style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--faint)' }} />
            <input ref={searchRef} className="input" style={{ paddingLeft: 28, width: 230 }} aria-label="Search fragments" placeholder="Search sets, stats, tags… ( / )" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} data-testid="inv-search" />
          </div>
          {SLOT_IDS.map((s) => (
            <button key={s} className={`chip ${filter.slots.includes(s) ? 'on' : ''}`} onClick={() => setFilter({ ...filter, slots: filter.slots.includes(s) ? filter.slots.filter((x) => x !== s) : [...filter.slots, s] })} title={gd.slotById[s].name}>
              {gd.slotById[s].numeral}
            </button>
          ))}
          <Popover label={<><Filter size={12} /> Sets{filter.sets.length ? ` (${filter.sets.length})` : ''}</>} active={filter.sets.length > 0}>
            <MultiCheck options={gd.sets.map((s) => ({ value: s.id, label: <SetBadge setId={s.id} /> }))} value={filter.sets} onChange={(v) => setFilter({ ...filter, sets: v })} />
          </Popover>
          <Popover label={<>Roll quality &amp; potential{qualityActive ? ' •' : ''}</>} active={qualityActive}>
            <div className="stack" style={{ minWidth: 250 }}>
              <div className="row">
                <span className="small" style={{ width: 130 }}>
                  Roll quality ≥ <InfoTip>Equipment roll quality, 0-100: how lucky the sub-stat rolls were, independent of the character.</InfoTip>
                </span>
                <NumberInput size="sm" width={60} min={0} max={100} value={filter.minRollQuality} onChange={(v) => setFilter({ ...filter, minRollQuality: pct(v) })} placeholder="any" testId="filter-min-rq" />
              </div>
              <div className="row">
                <span className="small" style={{ width: 130 }}>
                  Potential ≥ <InfoTip>Average potential (the big number on each piece) for the characters chosen in "Fragment Potential for": what the piece is expected to reach after its remaining upgrades.</InfoTip>
                </span>
                <NumberInput size="sm" width={60} min={0} max={100} value={filter.minPotential} onChange={(v) => setFilter({ ...filter, minPotential: pct(v) })} placeholder="any" testId="filter-min-potential" />
              </div>
              <div className="row">
                <span className="small" style={{ width: 130 }}>
                  Best case ≤ <InfoTip>Pieces that cannot get above this potential even if every remaining upgrade rolls perfectly, for any of the characters chosen in "Fragment Potential for".</InfoTip>
                </span>
                <NumberInput size="sm" width={60} min={0} max={100} value={filter.maxPotential} onChange={(v) => setFilter({ ...filter, maxPotential: pct(v) })} placeholder="any" testId="filter-max-potential" />
              </div>
            </div>
          </Popover>
          <Popover label={<>Main stat{filter.mainStats.length ? ` (${filter.mainStats.length})` : ''}</>} active={filter.mainStats.length > 0}>
            <MultiCheck options={gd.stats.map((s) => ({ value: s.id, label: s.label }))} value={filter.mainStats} onChange={(v) => setFilter({ ...filter, mainStats: v as StatId[] })} />
          </Popover>
          <Popover label={<>Sub-stat{filter.substats.length ? ` (${filter.substats.length})` : ''}</>} active={filter.substats.length > 0}>
            <MultiCheck options={gd.substatPool.map((s) => ({ value: s, label: gd.statById[s].label }))} value={filter.substats} onChange={(v) => setFilter({ ...filter, substats: v as StatId[] })} />
          </Popover>
          <Popover label={<>More{filter.rarities.length || filter.minLevel !== null || filter.lock !== 'any' || filter.assignment !== 'any' || filter.equippedBy || filter.favoritesOnly || dupesOnly || warningsOnly || unusedOnly ? ' •' : ''}</>}>
            <div className="stack">
              <div className="field">
                <label>Rarity</label>
                <MultiCheck options={RARITY_IDS.map((r) => ({ value: r, label: gd.rarityById[r].name }))} value={filter.rarities} onChange={(v) => setFilter({ ...filter, rarities: v })} />
              </div>
              <div className="row">
                <span className="small">Level</span>
                <NumberInput size="sm" width={56} value={filter.minLevel} onChange={(v) => setFilter({ ...filter, minLevel: v })} placeholder="min" />
                <span className="faint">-</span>
                <NumberInput size="sm" width={56} value={filter.maxLevel} onChange={(v) => setFilter({ ...filter, maxLevel: v })} placeholder="max" />
              </div>
              <Seg size="sm" value={filter.lock} onChange={(v) => setFilter({ ...filter, lock: v })} options={[{ value: 'any', label: 'Any' }, { value: 'locked', label: 'Locked' }, { value: 'unlocked', label: 'Unlocked' }]} />
              <Seg size="sm" value={filter.assignment} onChange={(v) => setFilter({ ...filter, assignment: v })} options={[{ value: 'any', label: 'Any' }, { value: 'equipped', label: 'Equipped' }, { value: 'unequipped', label: 'Free' }, { value: 'reserved', label: 'Reserved' }]} />
              <SearchSelect
                size="sm"
                options={[{ value: '', label: 'Equipped by anyone' }, ...gd.characters.map((c) => ({ value: c.id, label: c.name }))]}
                value={filter.equippedBy ?? ''}
                onChange={(v) => setFilter({ ...filter, equippedBy: v || null })}
                ariaLabel="Equipped by"
                testId="inv-equipped-by"
              />
              <Toggle checked={filter.favoritesOnly} onChange={(v) => setFilter({ ...filter, favoritesOnly: v })} label="Favorites only" />
              <span className="row" style={{ gap: 4 }}>
                <Toggle checked={dupesOnly} onChange={setDupesOnly} label={`Identical stats (${dupeKeys.size})`} />
                <InfoTip>Shows pieces whose slot, set, rarity, level and every stat are the same, usually a piece entered twice by hand. They stay separate pieces; nothing is merged.</InfoTip>
              </span>
              <span className="row" style={{ gap: 4 }}>
                <Toggle checked={unusedOnly} onChange={setUnusedOnly} label={`Unused pieces (${unusedIds.size})`} />
                <InfoTip>Pieces that are not worn by anyone, are in none of your saved builds and are not reserved for a character. A piece an Optimizer result lists but you never saved or equipped still counts as unused. Only a list: nothing is deleted or changed.</InfoTip>
              </span>
              <span className="row" style={{ gap: 4 }}>
                <Toggle checked={warningsOnly} onChange={setWarningsOnly} label="Values to check" />
                <InfoTip>Shows fragments with stats outside the possible roll values (for example a typo when entering one by hand). Check imported, scanned or manually entered numbers against the game.</InfoTip>
              </span>
            </div>
          </Popover>
          <Popover label="Presets" testId="inv-presets">
            <div className="stack tight" style={{ minWidth: 230 }}>
              <span className="tiny faint">Built in</span>
              <span className="row" style={{ gap: 4 }}>
                <button
                  className="btn sm grow"
                  data-testid="preset-upgrade"
                  onClick={() => {
                    setFilter({ ...emptyFilter(), rarities: ['legendary'], maxLevel: gd.rarityById.legendary.maxLevel - 1, minPotential: UPGRADE_MIN_POTENTIAL });
                    setSortKey('potAvg');
                    setSortDir('desc');
                  }}
                >
                  Enhance (Fragment Analysis)
                </button>
                <InfoTip>Legendary pieces below +{gd.rarityById.legendary.maxLevel} whose average potential is at least {UPGRADE_MIN_POTENTIAL} for the characters in "Fragment Potential for", best first.</InfoTip>
              </span>
              <span className="row" style={{ gap: 4 }}>
                <button
                  className="btn sm grow"
                  data-testid="preset-dismantle"
                  onClick={() => {
                    setPotFor('');
                    setFilter({ ...emptyFilter(), assignment: 'unequipped', lock: 'unlocked', maxPotential: DISMANTLE_MAX_POTENTIAL });
                    setSortKey('potMax');
                    setSortDir('asc');
                  }}
                >
                  Discard (Fragment Analysis)
                </button>
                <InfoTip>Free, unlocked pieces that stay at {DISMANTLE_MAX_POTENTIAL} or below even with perfect upgrades, for every character you own. Only a list: nothing is deleted here, and nothing is changed in the game.</InfoTip>
              </span>
              <span className="tiny faint" style={{ marginTop: 4 }}>Saved</span>
              {settings.filterPresets.length === 0 && <span className="small muted">No presets saved.</span>}
              {settings.filterPresets.map((p) => (
                <div key={p.id} className="row">
                  <button className="btn sm grow" onClick={() => { setFilter(p.filter); setDupesOnly(!!p.dupesOnly); setWarningsOnly(!!p.warningsOnly); setUnusedOnly(!!p.unusedOnly); }}>
                    {p.name}
                  </button>
                  <button className="btn ghost sm icon" onClick={() => updateSettings({ filterPresets: settings.filterPresets.filter((x) => x.id !== p.id) })}>
                    <X size={12} />
                  </button>
                </div>
              ))}
              <button className="btn sm" disabled={!filterActive} onClick={() => setPresetName(`Preset ${settings.filterPresets.length + 1}`)}>
                Save current filter
              </button>
            </div>
          </Popover>
          {/* Always in the row (hidden when not needed) so the toolbar never jumps; with no results the empty box below has the button. */}
          <button
              className="btn sm ghost"
              style={filterActive && list.length > 0 ? undefined : { visibility: 'hidden' }}
              tabIndex={filterActive && list.length > 0 ? undefined : -1}
              aria-hidden={filterActive && list.length > 0 ? undefined : true}
              onClick={clearAllFilters}
              data-testid="inv-clear-filters"
            >
              <X size={13} /> Clear filters
            </button>
        </div>
        <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
          <Seg
            size="sm"
            value={view}
            onChange={(v) => updateSettings({ inventoryView: v })}
            options={[
              { value: 'grid', label: <><Grid3x3 size={13} /> Grid</> },
              { value: 'table', label: <><Table2 size={13} /> Table</> },
            ]}
          />
          {/* Calmer Inventory (5.0.135): with Show advanced details off, grouping, row tint, columns, "Grade as" and "Fragment Potential for"
              sit in one View menu; with it on they stay inline as before. */}
          {advanced ? (
            <>
          {view === 'table' && (
            <>
              <select className="select sm" value={groupBy} onChange={(e) => setGroupBy(e.target.value as InvGroup)} aria-label="Group the table" data-testid="inv-group">
                <option value="none">No grouping</option>
                <option value="set">Group by set</option>
                <option value="character">Group by best character</option>
                <option value="reserved">Group by reserved character</option>
              </select>
              <select className="select sm" value={tint} onChange={(e) => setTint(e.target.value as typeof tint)} aria-label="Row tint" data-testid="inv-tint">
                <option value="off">No row tint</option>
                <option value="grade">Tint by grade</option>
                <option value="lock">Tint locked pieces</option>
              </select>
              <Popover label={<><Columns3 size={13} /> Columns</>} testId="inv-columns">
                <div className="stack tight" style={{ minWidth: 170 }}>
                  {COLUMNS.map((c) => (
                    <label key={c.id} className="check">
                      <input type="checkbox" checked={columns.includes(c.id)} disabled={columns.length === 1 && columns.includes(c.id)} onChange={(e) => setColumns(COLUMNS.map((x) => x.id).filter((id) => (id === c.id ? e.target.checked : columns.includes(id))))} data-testid={`inv-col-${c.id}`} />
                      {c.label}
                    </label>
                  ))}
                  <button className="btn sm" onClick={() => setColumns(COLUMNS.map((c) => c.id))}>
                    Show all
                  </button>
                </div>
              </Popover>
            </>
          )}
          <span className="row" style={{ gap: 4 }}>
            <ArrowDownUp size={13} className="faint" />
            <select className="select sm" value={sortKey} onChange={(e) => setSortKey(e.target.value as InvSort)} data-testid="inv-sort">
              <option value="updated">Recently changed</option>
              <option value="created">Recently added</option>
              <option value="level">Level</option>
              <option value="rarity">Rarity</option>
              <option value="slot">Slot</option>
              <option value="set">Set</option>
              <option value="main">Main stat value</option>
              <option value="grade">Piece grade (SSS to F)</option>
              <option value="cv">Crit Value</option>
              <option value="potAvg">Potential (average)</option>
              <option value="potMax">Potential (best case)</option>
              <option value="potNow">Potential (now)</option>
              <option value="upgradeGain">Upgrade gain (average minus now)</option>
              <optgroup label="Stats">
                {gd.substatPool.map((s) => (
                  <option key={s} value={`sub:${s}`}>
                    {gd.statById[s].label}
                  </option>
                ))}
              </optgroup>
            </select>
            <button className="btn sm" onClick={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')}>
              {sortDir === 'asc' ? 'Asc' : 'Desc'}
            </button>
            {!one && (
              <select className="select sm" value={gradeRole} onChange={(e) => setGradeRole(e.target.value as 'dps' | 'support')} aria-label="Grade as" title="With no character chosen, a piece's grade is the best grade among the characters of this role." data-testid="inv-grade-role">
                <option value="dps">Grade as DPS</option>
                <option value="support">Grade as Support</option>
              </select>
            )}
          </span>
          <span className="row" style={{ gap: 4 }}>
            <span className="small muted">Fragment Potential for</span>
            <SearchSelect
              size="sm"
              options={[
                { value: '', label: ownedCount ? `Owned characters (${ownedCount})` : 'All characters (none owned yet)' },
                { value: '__all__', label: 'All characters' },
                ...gd.characters.map((c) => ({ value: c.id, label: c.name })),
              ]}
              value={potFor}
              onChange={setPotFor}
              ariaLabel="Fragment Potential for"
              testId="inv-potential-for"
            />
            <InfoTip>{POTENTIAL_TIP}</InfoTip>
          </span>
            </>
          ) : (
            <>
          <span className="row" style={{ gap: 4 }}>
            <ArrowDownUp size={13} className="faint" />
            <select className="select sm" value={sortKey} onChange={(e) => setSortKey(e.target.value as InvSort)} data-testid="inv-sort">
              <option value="updated">Recently changed</option>
              <option value="created">Recently added</option>
              <option value="level">Level</option>
              <option value="rarity">Rarity</option>
              <option value="slot">Slot</option>
              <option value="set">Set</option>
              <option value="main">Main stat value</option>
              <option value="grade">Piece grade (SSS to F)</option>
              <option value="cv">Crit Value</option>
              <option value="potAvg">Potential (average)</option>
              <option value="potMax">Potential (best case)</option>
              <option value="potNow">Potential (now)</option>
              <option value="upgradeGain">Upgrade gain (average minus now)</option>
              <optgroup label="Stats">
                {gd.substatPool.map((s) => (
                  <option key={s} value={`sub:${s}`}>
                    {gd.statById[s].label}
                  </option>
                ))}
              </optgroup>
            </select>
            <button className="btn sm" onClick={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')}>
              {sortDir === 'asc' ? 'Asc' : 'Desc'}
            </button>
          </span>
          <Popover label={<><SlidersHorizontal size={12} /> View{viewChanged ? ' (changed)' : ''}</>} active={viewChanged} testId="inv-view">
            <div className="stack tight" style={{ minWidth: 260 }}>
              {view === 'table' && (
                <>
              <select className="select sm" value={groupBy} onChange={(e) => setGroupBy(e.target.value as InvGroup)} aria-label="Group the table" data-testid="inv-group">
                <option value="none">No grouping</option>
                <option value="set">Group by set</option>
                <option value="character">Group by best character</option>
                <option value="reserved">Group by reserved character</option>
              </select>
              <select className="select sm" value={tint} onChange={(e) => setTint(e.target.value as typeof tint)} aria-label="Row tint" data-testid="inv-tint">
                <option value="off">No row tint</option>
                <option value="grade">Tint by grade</option>
                <option value="lock">Tint locked pieces</option>
              </select>
                  <details>
                    <summary className="small" style={{ cursor: 'pointer' }}>
                      <Columns3 size={12} /> Columns
                    </summary>
                <div className="stack tight" style={{ minWidth: 170 }}>
                  {COLUMNS.map((c) => (
                    <label key={c.id} className="check">
                      <input type="checkbox" checked={columns.includes(c.id)} disabled={columns.length === 1 && columns.includes(c.id)} onChange={(e) => setColumns(COLUMNS.map((x) => x.id).filter((id) => (id === c.id ? e.target.checked : columns.includes(id))))} data-testid={`inv-col-${c.id}`} />
                      {c.label}
                    </label>
                  ))}
                  <button className="btn sm" onClick={() => setColumns(COLUMNS.map((c) => c.id))}>
                    Show all
                  </button>
                </div>
                  </details>
                </>
              )}
            {!one && (
              <select className="select sm" value={gradeRole} onChange={(e) => setGradeRole(e.target.value as 'dps' | 'support')} aria-label="Grade as" title="With no character chosen, a piece's grade is the best grade among the characters of this role." data-testid="inv-grade-role">
                <option value="dps">Grade as DPS</option>
                <option value="support">Grade as Support</option>
              </select>
            )}
          <span className="row" style={{ gap: 4 }}>
            <span className="small muted">Fragment Potential for</span>
            <SearchSelect
              size="sm"
              options={[
                { value: '', label: ownedCount ? `Owned characters (${ownedCount})` : 'All characters (none owned yet)' },
                { value: '__all__', label: 'All characters' },
                ...gd.characters.map((c) => ({ value: c.id, label: c.name })),
              ]}
              value={potFor}
              onChange={setPotFor}
              ariaLabel="Fragment Potential for"
              testId="inv-potential-for"
            />
            <InfoTip>{POTENTIAL_TIP}</InfoTip>
          </span>
            </div>
          </Popover>
            </>
          )}
          {profile && <span className="small faint">Using the "{profile.name}" build type</span>}
          <span className="grow" />
          <button className="btn sm" onClick={() => setSelected(new Set(list.map((f) => f.id)))}>
            Select all shown
          </button>
        </div>
        <div className="row wrap p2-summary-line" data-testid="inv-summary">
          <b data-testid="inv-shown">{list.length.toLocaleString()} shown</b>
          <span className="muted small">of {inventory.length.toLocaleString()}</span>
          {chips.map((c) => (
            <span key={c.key} className="chip on p2-chip" data-testid="inv-chip">
              {c.label}
              <button
                className="p2-chip-x"
                aria-label={`Remove the filter ${c.label}`}
                onClick={() => {
                  if (c.key === 'dupesOnly') setDupesOnly(false);
                  else if (c.key === 'warningsOnly') setWarningsOnly(false);
                  else setFilter(clearChip(filter, c.key));
                }}
              >
                <X size={10} />
              </button>
            </span>
          ))}
          {unusedOnly && (
            <span className="chip on p2-chip" data-testid="inv-chip-unused">
              No build uses it
              <button className="p2-chip-x" aria-label="Remove the filter No build uses it" onClick={() => setUnusedOnly(false)}>
                <X size={10} />
              </button>
            </span>
          )}
          {(chips.length > 0 || unusedOnly) && (
            <button className="btn sm ghost" onClick={() => setPresetName(`Preset ${settings.filterPresets.length + 1}`)} disabled={!filterActive} data-testid="inv-save-preset" title="Save these filters as a preset (Presets menu)">
              <Bookmark size={12} /> Save as preset
            </button>
          )}
        </div>
        {filter.sets.length > 0 && (
          <div className="set-bonus-strip" data-testid="set-bonus-strip">
            <div className="row" style={{ gap: 8 }}>
              <span className="tiny faint grow">Set effects (potential - they are active only when a character wears enough pieces; see a character's build for active bonuses):</span>
              <button className="btn sm" onClick={() => setFilter({ ...filter, sets: [] })} data-testid="clear-sets">
                Clear sets
              </button>
            </div>
            {filter.sets.map((sid) => {
              const s = gd.setById[sid];
              if (!s) return null;
              return (
                <div key={sid} className="row small" style={{ gap: 8 }}>
                  <SetBadge setId={sid} showName={false} />
                  <b>{s.name}</b>
                  <span className="badge">{s.pieces}-piece</span>
                  <span className="muted" style={{ whiteSpace: 'pre-line' }}>{s.effectText}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {selected.size > 0 && (
        <div className="card tight czn-card row wrap p2-floating" style={{ marginBottom: 10, borderColor: 'var(--accent)' }} data-testid="bulk-bar">
          <b>{selected.size} selected</b>
          <button className="btn sm" onClick={() => updateFragments(ids, { locked: true }, 'Lock fragments')}>
            <Lock size={13} /> Lock
          </button>
          <button className="btn sm" onClick={() => updateFragments(ids, { locked: false }, 'Unlock fragments')}>
            <Unlock size={13} /> Unlock
          </button>
          <button className="btn sm" onClick={() => updateFragments(ids, (f) => ({ favorite: !f.favorite }), 'Toggle favorite')}>
            <Star size={13} /> Favorite
          </button>
          <button className="btn sm" onClick={() => setTagInput('')}>
            <Tags size={13} /> Tag
          </button>
          <Tip tip='Adds the tag "discard" to the selected pieces. It is a note in this app only (search or filter for it); nothing is changed or marked in the game. The game-side trash marks come from Fragment Analysis.'>
            <button
              className="btn sm"
              data-testid="bulk-discard-tag"
              onClick={() => {
                updateFragments(ids, (f) => ({ tags: f.tags.includes('discard') ? f.tags : [...f.tags, 'discard'] }), 'Tag pieces discard');
                toast(`Tagged ${plural(ids.length, 'piece')} "discard" (a note in this app only).`, 'success');
              }}
            >
              <Trash2 size={13} /> Tag discard
            </button>
          </Tip>
          <SearchSelect
            size="sm"
            options={[{ value: '__none__', label: 'Clear reservation' }, ...gd.characters.map((c) => ({ value: c.id, label: c.name }))]}
            value=""
            placeholder="Reserve for…"
            ariaLabel="Reserve for"
            testId="bulk-reserve-for"
            onChange={(v) => {
              if (!v) return;
              updateFragments(ids, { reservedFor: v === '__none__' ? null : v }, 'Reserve fragments');
              toast(v === '__none__' ? 'Reservations cleared.' : `Reserved for ${gd.characterById[v].name}.`, 'success');
            }}
          />
          <button className="btn sm" onClick={() => unequip(ids)}>
            <UserMinus size={13} /> Unequip
          </button>
          {selected.size === 1 && (
            <button
              className="btn sm"
              onClick={() => {
                const id = duplicateFragment(ids[0]);
                if (id) toast('Fragment duplicated (as a separate piece).', 'success');
              }}
            >
              <Copy size={13} /> Duplicate
            </button>
          )}
          <button className="btn sm" disabled={selected.size !== 2} title={selected.size === 2 ? 'Compare the two selected pieces' : 'Select exactly two pieces to compare them'} onClick={() => setComparing(true)} data-testid="bulk-compare">
            Compare
          </button>
          {window.czno && (
            <button className="btn sm" onClick={() => void exportSelected()}>
              <Download size={13} /> Export
            </button>
          )}
          <button className="btn sm danger" onClick={() => void bulkDelete()} data-testid="bulk-delete">
            <Trash2 size={13} /> Delete
          </button>
          <button className="btn sm ghost" style={{ marginLeft: 'auto' }} onClick={() => setSelected(new Set())}>
            Clear selection
          </button>
          {selected.size === 1 && <PieceSavedBuilds pieceId={ids[0]} />}
        </div>
      )}

      {inventory.length === 0 ? (
        <div className="card">
          <Empty title="No Memory Fragments yet" actions={<button className="btn primary" onClick={() => setEditing('new')}><Plus size={14} /> Add your first fragment</button>}>
            Add fragments by hand, import a file from the Import / Export page, or load the sample inventory from the Dashboard to try things out.
          </Empty>
        </div>
      ) : list.length === 0 ? (
        <div className="card">
          <Empty title="Nothing matches these filters" actions={<button className="btn" onClick={clearAllFilters} data-testid="inv-empty-clear">Clear filters</button>} />
        </div>
      ) : view === 'grid' ? (
        <GridView gradeOf={gradeOf} list={list} selected={selected} onClick={toggleSelect} potential={potOf} scope={potScope} fits={fitsOf} highlight={highlight} trash={trashIds} />
      ) : (
        <TableView gradeOf={gradeOf} rows={tableRows} list={list} selected={selected} onClick={toggleSelect} potential={potOf} scope={potScope} setSelected={setSelected} columns={columns} tint={tint} highlight={highlight} trash={trashIds} vsOf={vsOf} preview={setPreview} />
      )}
      {preview && <PiecePreview f={preview.f} x={preview.x} y={preview.y} />}

      {editing && <FragmentEditor initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {comparing && selected.size === 2 && <CompareModal ids={ids} onClose={() => setComparing(false)} />}
      {presetName !== null && (
        <Modal
          title="Save filter preset"
          size="narrow"
          onClose={() => setPresetName(null)}
          footer={
            <button
              className="btn primary"
              disabled={!presetName.trim()}
              onClick={() => {
                updateSettings({ filterPresets: [...settings.filterPresets, { id: newId('preset'), name: presetName.trim().slice(0, 60), filter, ...(dupesOnly ? { dupesOnly } : {}), ...(warningsOnly ? { warningsOnly } : {}), ...(unusedOnly ? { unusedOnly } : {}) }] });
                setPresetName(null);
                toast('Filter preset saved.', 'success');
              }}
            >
              Save
            </button>
          }
        >
          <input className="input" style={{ width: '100%' }} autoFocus value={presetName} onChange={(e) => setPresetName(e.target.value)} />
        </Modal>
      )}
      {tagInput !== null && (
        <Modal
          title="Add or remove a tag"
          size="narrow"
          onClose={() => setTagInput(null)}
          footer={
            <>
              <button
                className="btn"
                disabled={!tagInput.trim()}
                onClick={() => {
                  const t = tagInput.trim();
                  updateFragments(ids, (f) => ({ tags: f.tags.filter((x) => x !== t) }), 'Remove tag');
                  setTagInput(null);
                }}
              >
                Remove tag
              </button>
              <button
                className="btn primary"
                disabled={!tagInput.trim()}
                onClick={() => {
                  const t = tagInput.trim().slice(0, 40);
                  updateFragments(ids, (f) => ({ tags: f.tags.includes(t) ? f.tags : [...f.tags, t] }), 'Add tag');
                  setTagInput(null);
                }}
              >
                Add tag
              </button>
            </>
          }
        >
          <input className="input" style={{ width: '100%' }} autoFocus value={tagInput} onChange={(e) => setTagInput(e.target.value)} placeholder="tag name" />
        </Modal>
      )}
    </div>
  );
}

interface PotentialProps {
  potential(f: Fragment): PotentialSummary;
  scope: 'one' | 'many';
}

function GridView(props: { list: Fragment[]; selected: Set<string>; onClick(f: Fragment, e: React.MouseEvent): void; highlight: StatId[]; fits(f: Fragment): PieceFit[]; trash: Set<string>; gradeOf(f: Fragment): { rating: PieceRating; cid: string } | null } & PotentialProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const cols = Math.max(1, Math.floor((width - 4 + CARD_GAP) / (CARD_MIN_W + CARD_GAP)));
  const rows = Math.ceil(props.list.length / cols);
  const v = useVirtualizer({ count: rows, getScrollElement: () => parentRef.current, estimateSize: () => CARD_EST_H + CARD_GAP, overscan: 4 });
  return (
    <div ref={parentRef} className="inventory-scroll" data-testid="inv-grid">
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((row) => (
          <div key={row.key} ref={v.measureElement} data-index={row.index} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${row.start}px)`, display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: CARD_GAP, alignItems: 'stretch', paddingBottom: CARD_GAP }}>
            {props.list.slice(row.index * cols, row.index * cols + cols).map((f) => (
              <div key={f.id} style={{ display: 'grid', height: '100%', borderRadius: 10 }}>
                <FragmentCard f={f} selected={props.selected.has(f.id)} onClick={(e) => props.onClick(f, e)} fits={f.equippedBy ? null : props.fits(f)} highlight={props.highlight} trash={props.trash.has(f.id)} rating={props.gradeOf(f)?.rating} ratedFor={props.gradeOf(f)?.cid} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const POT_COLUMN_TIP =
  'The big number is the average potential after the remaining upgrades; the small "/N" is the best case (every remaining upgrade a maximum roll on the best sub-stat). The round picture is the character the piece suits best. Hover the number for the full explanation.';

function TableView(
  props: {
    gradeOf(f: Fragment): { rating: PieceRating; cid: string } | null;
    rows: TableRow[];
    list: Fragment[];
    selected: Set<string>;
    onClick(f: Fragment, e: React.MouseEvent): void;
    setSelected(s: Set<string>): void;
    columns: ColumnId[];
    tint: 'off' | 'grade' | 'lock';
    highlight: StatId[];
    trash: Set<string>;
    vsOf(f: Fragment): VsWorn | null;
    preview(p: { f: Fragment; x: number; y: number } | null): void;
  } & PotentialProps,
) {
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  const parentRef = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: props.rows.length, getScrollElement: () => parentRef.current, estimateSize: () => ROW_H, overscan: 12 });
  const cols = gridTemplate(props.columns);
  const minW = gridMinWidth(props.columns);
  const shown = COLUMNS.filter((c) => props.columns.includes(c.id));
  const hl = new Set(props.highlight);
  const timer = useRef<number | undefined>(undefined);
  const leave = () => {
    window.clearTimeout(timer.current);
    props.preview(null);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const enter = (f: Fragment, e: React.MouseEvent) => {
    window.clearTimeout(timer.current);
    const { clientX: x, clientY: y } = e;
    timer.current = window.setTimeout(() => props.preview({ f, x, y }), 350);
  };

  const cell = (id: ColumnId, f: Fragment) => {
    switch (id) {
      case 'slot':
        return (
          <span key={id} className="row" style={{ gap: 4 }}>
            <PieceImage setId={f.setId} slot={f.slot} size={26} />
            <SlotBadge slot={f.slot} />
          </span>
        );
      case 'set':
        // Gutter after the badge so a long set name ends in an ellipsis before the rarity column; the full name is in the title and in the badge's text.
        return (
          <span key={id} className="inv-set-cell" title={gd.setById[f.setId]?.name ?? f.setId}>
            <SetBadge setId={f.setId} />
          </span>
        );
      case 'rarity':
        return (
          <span key={id} style={{ color: 'var(--r-text, var(--r))', fontWeight: 650 }}>
            {gd.rarityById[f.rarity].name}
          </span>
        );
      case 'level': {
        const avg = props.potential(f).average;
        return (
          <span key={id} className="row" style={{ gap: 3 }}>
            +{f.level}
            {worthUpgrading(gd, f, avg) && (
              <Tip tip={`Worth upgrading: a Legendary piece below +${gd.rarityById.legendary.maxLevel} with an average potential of ${avg} (the Enhance rule, ${UPGRADE_MIN_POTENTIAL}+). Click to open Fragment Analysis, where upgrades are judged and watched.`}>
                <button
                  className="p2-icon-btn p2-upgrade"
                  aria-label="Worth upgrading: open Fragment Analysis"
                  data-testid="inv-upgrade"
                  onClick={(e) => {
                    e.stopPropagation();
                    go('assessment');
                  }}
                >
                  <TrendingUp size={13} />
                </button>
              </Tip>
            )}
          </span>
        );
      }
      case 'grade':
        return (
          <span key={id}>
            {(() => { const g = props.gradeOf(f); return g ? <RankBadge f={f} rating={g.rating} ratedFor={g.cid} /> : <RankBadge f={f} />; })()}
          </span>
        );
      case 'main':
        return (
          <span key={id}>
            {gd.statById[f.mainStat.stat].label} <b>{fmtStat(gd, f.mainStat.stat, f.mainStat.value)}</b>
          </span>
        );
      case 'subs': {
        const text = f.substats.map((s) => `${gd.statById[s.stat].label} ${fmtStat(gd, s.stat, s.value)}`).join(' · ');
        return (
          <span key={id} className="ellipsis muted" title={text}>
            {f.substats.map((s, i) => (
              <ReactFragment key={`${s.stat}-${i}`}>
                {i > 0 && ' · '}
                <span className={hl.has(s.stat) ? 'p2-hi' : ''} data-testid={hl.has(s.stat) ? 'inv-useful-roll' : undefined}>
                  {gd.statById[s.stat].label} {fmtStat(gd, s.stat, s.value)}
                </span>
              </ReactFragment>
            ))}
          </span>
        );
      }
      case 'cv': {
        const cv = critValue(f);
        return (
          <span key={id} className={cv.cv > 0 ? 'num' : 'faint'} title={cv.cv > 0 ? critValueTitle(cv) : 'No Crit Chance or Crit DMG sub-stats.'} data-testid="inv-cv">
            {cv.cv > 0 ? cv.cv.toFixed(1) : '-'}
          </span>
        );
      }
      case 'potential': {
        const p = props.potential(f);
        const gain = Math.round(upgradeGain(p));
        return (
          <span key={id} className="row" style={{ gap: 4 }}>
            <PotentialBadge p={p} scope={props.scope} showWho />
            {gain > 0 && (
              <span className="tiny faint" title={`Upgrade gain: the remaining upgrades are expected to add about ${gain} potential (average after upgrades ${Math.round(p.average)} minus ${Math.round(p.now)} now). Display only; sort by it in the Sort menu.`} data-testid="inv-upgrade-gain">
                +{gain}
              </span>
            )}
          </span>
        );
      }
      case 'equipped': {
        const owner = f.equippedBy ? gd.characterById[f.equippedBy] : null;
        const vs = props.vsOf(f);
        return (
          <span key={id} className="row p2-equipped" style={{ gap: 4, minWidth: 0 }}>
            {owner ? (
              <button
                className="p2-link"
                title={`Open ${owner.name}`}
                data-testid="inv-owner-link"
                onClick={(e) => {
                  e.stopPropagation();
                  go('character', { characterId: owner.id });
                }}
              >
                <Avatar character={owner} size={20} />
                <span className="ellipsis">{owner.name}</span>
              </button>
            ) : f.reservedFor ? (
              <span className="faint ellipsis">
                <Bookmark size={11} /> {gd.characterById[f.reservedFor]?.name}
              </span>
            ) : (
              <span className="faint">-</span>
            )}
            {vs && (
              <Tip tip={`For ${gd.characterById[vs.characterId]?.name ?? vs.characterId} (the character this piece suits best): average potential ${vs.mine} against ${vs.worn} for the piece worn in this slot now. Set effects are not counted.`}>
                <span className={`p2-vs ${vs.verdict}`} data-testid="inv-vs" data-verdict={vs.verdict} aria-label={vs.verdict === 'better' ? 'Better than the worn piece' : vs.verdict === 'worse' ? 'Worse than the worn piece' : 'About the same as the worn piece'}>
                  {vs.verdict === 'better' ? <ArrowUp size={13} /> : vs.verdict === 'worse' ? <ArrowDown size={13} /> : <Equal size={13} />}
                </span>
              </Tip>
            )}
          </span>
        );
      }
      case 'marks':
        return (
          <span key={id} className="row" style={{ gap: 4, color: 'var(--muted)' }}>
            {f.locked && <Lock size={12} aria-label="Locked" data-testid="lock-mark" />}
            {f.favorite && <Star size={12} aria-label="Favorite" />}
            {/* 5.0.135 -> 5.0.136 comfy round 2: quiet grey mark with a hover title instead of red. */}
            {props.trash.has(f.id) && <Trash2 size={12} style={{ color: 'var(--muted)' }} aria-label="Discard (Fragment Analysis)" data-testid="trash-mark"><title>Fragment Analysis: discard</title></Trash2>}
          </span>
        );
    }
  };

  return (
    <div className="card czn-card inventory-table-card" style={{ padding: 0 }}>
      {/* Header and rows reserve the same scrollbar space, so their columns line up. The header stays in place while the rows scroll. */}
      <div style={{ display: 'grid', gridTemplateColumns: cols, padding: '8px 10px', borderBottom: '1px solid var(--border)', overflow: 'hidden', scrollbarGutter: 'stable', minWidth: minW }} className="label" data-testid="inv-table-head">
        <span>
          <input
            type="checkbox"
            aria-label="Select all shown"
            checked={props.list.length > 0 && props.list.every((f) => props.selected.has(f.id))}
            onChange={(e) => props.setSelected(new Set(e.target.checked ? props.list.map((f) => f.id) : []))}
          />
        </span>
        {shown.map((c) => (
          <span key={c.id}>
            {c.label}
            {c.id === 'potential' && <InfoTip>{POT_COLUMN_TIP}</InfoTip>}
          </span>
        ))}
        <span />
      </div>
      <div ref={parentRef} className="inventory-scroll" style={{ scrollbarGutter: 'stable', minWidth: minW }} data-testid="inv-table">
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((r) => {
            const row = props.rows[r.index];
            if (row.kind === 'header') {
              return (
                <div key={`h-${row.key}`} className="p2-group-head" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW_H, transform: `translateY(${r.start}px)` }} data-testid="inv-group-head">
                  {row.setId && <SetBadge setId={row.setId} />}
                  {row.characterId && gd.characterById[row.characterId] && <Avatar character={gd.characterById[row.characterId]} size={22} />}
                  {!row.setId && <b>{row.label}</b>}
                  <span className="badge" data-testid="inv-group-count">{row.count}</span>
                </div>
              );
            }
            const f = row.f;
            const grade = props.tint === 'grade' ? gradeClass(gd, f) : null;
            const tintClass = props.tint === 'grade' && grade ? `p2-tint-g-${grade}` : props.tint === 'lock' && f.locked ? 'p2-tint-locked' : '';
            return (
              <div
                key={f.id}
                className={`rarity-${f.rarity} ${tintClass}`}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW_H, transform: `translateY(${r.start}px)`, display: 'grid', gridTemplateColumns: cols, alignItems: 'center', padding: '0 10px', borderBottom: '1px solid var(--border)', background: props.selected.has(f.id) ? 'var(--accent-soft)' : undefined, cursor: 'pointer', fontSize: 12.5 }}
                onClick={(e) => {
                  leave();
                  props.onClick(f, e);
                }}
                onMouseEnter={(e) => enter(f, e)}
                onMouseLeave={leave}
                data-testid="inv-row"
              >
                <span onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={props.selected.has(f.id)}
                    onChange={(e) => {
                      const n = new Set(props.selected);
                      if (e.target.checked) n.add(f.id);
                      else n.delete(f.id);
                      props.setSelected(n);
                    }}
                  />
                </span>
                {shown.map((c) => cell(c.id, f))}
                <span className="row" style={{ gap: 4, color: 'var(--muted)' }}>
                  <Pencil size={12} />
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Q26: the saved builds that use one piece, each a link that opens its character (the Saved builds tab lists it). */
function PieceSavedBuilds({ pieceId }: { pieceId: string }) {
  const gd = useApp((s) => s.gd);
  const loadouts = useApp((s) => s.account.loadouts);
  const go = useUi((s) => s.go);
  const used = savedBuildsUsing(loadouts, pieceId);
  return (
    <div className="row wrap small" style={{ gap: 6, flexBasis: '100%' }} data-testid="piece-saved-builds">
      <span className="muted">{used.length ? 'Used by saved builds:' : 'In no saved build.'}</span>
      {used.map((l) => (
        <span key={l.id} className="row" style={{ gap: 4 }}>
          <button className="p2-link" title={`Open ${gd.characterById[l.characterId]?.name ?? 'the character'} (Saved builds tab)`} data-testid="piece-build-link" onClick={() => go('character', { characterId: l.characterId })}>
            {gd.characterById[l.characterId]?.name ?? l.characterId}: {l.name}
          </button>
          <button className="p2-link faint" title="Compare this saved build with the current build" onClick={() => go('compare', { characterId: l.characterId, compare: { characterId: l.characterId, left: 'current', right: `loadout:${l.id}` } })}>
            (compare)
          </button>
        </span>
      ))}
    </div>
  );
}

function CompareModal(props: { ids: string[]; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const [a, b] = props.ids.map((id) => inventory.find((f) => f.id === id)!);
  const stats = [...new Set([a.mainStat.stat, b.mainStat.stat, ...a.substats.map((s) => s.stat), ...b.substats.map((s) => s.stat)])];
  const val = (f: Fragment, s: StatId) => (f.mainStat.stat === s ? f.mainStat.value : f.substats.find((x) => x.stat === s)?.value ?? 0);
  return (
    <Modal title="Compare fragments" onClose={props.onClose}>
      <div className="grid cols-2">
        <FragmentCard f={a} />
        <FragmentCard f={b} />
      </div>
      {a.slot !== b.slot && <div style={{ marginTop: 10 }}><Callout kind="info">These fragments go in different slots, so they never compete for the same place.</Callout></div>}
      <table className="tbl" style={{ marginTop: 12 }}>
        <thead>
          <tr>
            <th>Stat</th>
            <th className="num">First</th>
            <th className="num">Second</th>
            <th className="num">Difference</th>
          </tr>
        </thead>
        <tbody>
          {stats.map((s) => {
            const d = val(b, s) - val(a, s);
            return (
              <tr key={s}>
                <td>{gd.statById[s].label}</td>
                <td className="num">{fmtStat(gd, s, val(a, s))}</td>
                <td className="num">{fmtStat(gd, s, val(b, s))}</td>
                <td className={`num ${d > 0 ? 'pos' : d < 0 ? 'neg' : 'faint'}`}>{d === 0 ? '-' : `${d > 0 ? '+' : '−'}${fmtStat(gd, s, Math.abs(d))}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="small muted">For the effect on a character's whole build (including set effects), open the character and click the slot - pieces are ranked by their real effect.</p>
    </Modal>
  );
}
