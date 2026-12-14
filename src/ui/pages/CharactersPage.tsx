import { fmtGradePct } from '../format';
import { favoritesFirst } from '../favorites';
import { useResetPage } from '../pagePrefs';
import { Eraser, Search, Star, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ATTRIBUTE_IDS, CLASS_IDS, type AttributeId, type ClassId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { accountBuildRanks } from '../../domain/calc/accountRanks';
import { useStatView } from '../statView';
import { AttrDot, BuildRankBadge, Callout, ClassTag, InfoTip, Seg, Stars, Toggle, WidePortrait } from '../components/common';
import { LockBuildButton } from '../components/LockBuildButton';
import { CharacterListView } from '../components/CharacterListView';
import { CharacterGoalsView } from '../components/CharacterGoalsView';
import { accountPriority } from '../../domain/calc/priority';
import { attentionScore } from '../../domain/calc/pageViews';
import { readPref, writePref } from '../pagePrefs';
import '../styles/phase1.css';
import { resetAllBuilds } from '../resetBuilds';
import { PortraitPicker } from '../components/PortraitPicker';
import { PageSubtitle } from '../components/PageSubtitle';
import { RosterPicker } from '../components/RosterPicker';
import { Modal } from '../components/common';
import { useTour } from '../tour';

/** Release 1.0 (the owner 2026-12-12): the owned-characters pop-up opens by itself until the player closes it once. */
const OWNED_PICKER_SEEN = 'czno.characters.ownedPicker.seen';

export function CharactersPage() {
  // Release 1.0 (the owner): a blank account (nothing owned, nothing imported) gets the owned-characters pop-up until it is closed once.
  const [ownedPicker, setOwnedPicker] = useState(() => {
    // Like the first-run tutorial: only in the desktop app or the web build, never in a plain dev / smoke / render run.
    if (!(window.czno || __WEB_BUILD__) || new URLSearchParams(window.location.search).get('smoke') === '1') return false;
    const st = useApp.getState();
    const blank = st.account.inventory.length === 0 && !Object.values(st.account.characters).some((c) => c?.owned);
    return blank && !readPref<boolean>(OWNED_PICKER_SEEN, false, (v): v is boolean => typeof v === 'boolean');
  });
  // Wait while the (mandatory) first-run tutorial is open; the pop-up appears once it ends.
  const tourOpen = useTour((t) => t.open);
  const closeOwnedPicker = () => {
    writePref(OWNED_PICKER_SEEN, true);
    setOwnedPicker(false);
  };
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const go = useUi((s) => s.go);
  const pickFor = useUi((s) => s.pickFor);
  /** Opens the character, or hands it back to the page that asked for a character. */
  const open = (id: string, browseOrder?: string[]) => (pickFor ? go(pickFor, { characterId: id }) : go('character', { characterId: id, browseOrder: browseOrder ?? list.map(c => c.id) }));
  const [q, setQ] = useState('');
  const [attrs, setAttrs] = useState<AttributeId[]>([]);
  const [classes, setClasses] = useState<ClassId[]>([]);
  const [rarity, setRarity] = useState<0 | 4 | 5>(0);
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [favOnly, setFavOnly] = useState(false);
  type SortKey = 'name' | 'rarity' | 'attribute' | 'gear' | 'build' | 'priority' | 'attention';
  const SORT_KEYS: SortKey[] = ['name', 'rarity', 'attribute', 'gear', 'build', 'priority', 'attention'];
  // CH12: the sort is remembered on this PC, like the view mode.
  const [sort, setSort] = useState<SortKey>(() => readPref<SortKey>('czno.charactersSort', 'name', (v): v is SortKey => typeof v === 'string' && (SORT_KEYS as string[]).includes(v)));
  useEffect(() => writePref('czno.charactersSort', sort), [sort]);
  // CH4: saved filter presets (for example "Owned damage dealers").
  interface FilterPreset {
    name: string;
    attrs: AttributeId[];
    classes: ClassId[];
    rarity: 0 | 4 | 5;
    ownedOnly: boolean;
    favOnly: boolean;
    /** Search text; older saved presets have none. */
    q?: string;
  }
  const MAX_PRESETS = 12;
  const [presetMsg, setPresetMsg] = useState('');
  const [presets, setPresets] = useState<FilterPreset[]>(() => readPref<FilterPreset[]>('czno.charFilterPresets', [], (v): v is FilterPreset[] => Array.isArray(v)));
  const [presetName, setPresetName] = useState('');
  const savePresets = (next: FilterPreset[]) => {
    setPresets(next);
    writePref('czno.charFilterPresets', next);
  };
  // Grid (cards), List (priority list beside the showcase) or Goals (grades and Optimize roster); remembered on this PC.
  const [view, setViewState] = useState<'grid' | 'list' | 'goals'>(() => {
    try {
      const v = localStorage.getItem('czno.charactersView');
      return v === 'grid' || v === 'goals' ? v : 'list';
    } catch {
      return 'list';
    }
  });
  const setView = (v: 'grid' | 'list' | 'goals') => {
    setViewState(v);
    try {
      localStorage.setItem('czno.charactersView', v);
    } catch {
      /* not remembered */
    }
  };
  const statView = useStatView();
  const scores = useMemo(() => accountBuildRanks(gd, account, statView), [gd, account, statView]);
  const priority = useMemo(() => accountPriority(gd, account, scores), [gd, account, scores]);

  const gearCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of account.inventory) if (f.equippedBy) m.set(f.equippedBy, (m.get(f.equippedBy) ?? 0) + 1);
    return m;
  }, [account.inventory]);

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    const out = gd.characters.filter((c) => {
      const st = account.characters[c.id];
      if (k && !`${c.name} ${c.class} ${c.attribute} ${c.faction ?? ''}`.toLowerCase().includes(k)) return false;
      if (attrs.length && !attrs.includes(c.attribute)) return false;
      if (classes.length && !classes.includes(c.class)) return false;
      if (rarity && c.rarity !== rarity) return false;
      if (ownedOnly && !st?.owned) return false;
      if (favOnly && !st?.favorite) return false;
      return true;
    });
    return favoritesFirst(out.sort((a, b) => {
      if (sort === 'rarity') return b.rarity - a.rarity || a.name.localeCompare(b.name);
      if (sort === 'attribute') return a.attribute.localeCompare(b.attribute) || a.name.localeCompare(b.name);
      if (sort === 'gear') return (gearCount.get(b.id) ?? 0) - (gearCount.get(a.id) ?? 0) || a.name.localeCompare(b.name);
      if (sort === 'build') return (scores.get(b.id)?.percent ?? -1) - (scores.get(a.id)?.percent ?? -1) || a.name.localeCompare(b.name);
      if (sort === 'priority') return priority.indexOf(a.id) - priority.indexOf(b.id);
      if (sort === 'attention') {
        const need = (id: string) => attentionScore({ owned: !!account.characters[id]?.owned, pieces: gearCount.get(id) ?? 0, level: account.characters[id]?.level ?? null, promotion: account.characters[id]?.promotion ?? null });
        return need(b.id) - need(a.id) || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    }), account.characters);
  }, [gd, account.characters, q, attrs, classes, rarity, ownedOnly, favOnly, sort, gearCount, scores, priority]);

  const filtered = !!q || attrs.length > 0 || classes.length > 0 || rarity !== 0 || ownedOnly || favOnly;
  const clearFilters = () => {
    setQ('');
    setAttrs([]);
    setClasses([]);
    setRarity(0);
    setOwnedOnly(false);
    setFavOnly(false);
  };
  useResetPage(clearFilters);
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const applyPreset = (p: FilterPreset) => {
    setQ(p.q ?? '');
    setAttrs(p.attrs);
    setClasses(p.classes);
    setRarity(p.rarity);
    setOwnedOnly(p.ownedOnly);
    setFavOnly(p.favOnly);
  };
  const saveCurrentPreset = () => {
    const name = presetName.trim().slice(0, 40);
    if (!name || !filtered) return;
    if (!presets.some((p) => p.name === name) && presets.length >= MAX_PRESETS) {
      setPresetMsg(`You have ${MAX_PRESETS} saved presets, the most allowed. Delete one first.`);
      return;
    }
    setPresetMsg('');
    savePresets([...presets.filter((p) => p.name !== name), { name, attrs, classes, rarity, ownedOnly, favOnly, q: q.trim() }]);
    setPresetName('');
  };
  // Counts on the Attribute and Class chips: owned / all released characters of that kind.
  const countOf = (pred: (c: (typeof gd.characters)[number]) => boolean) => {
    const all = gd.characters.filter(pred);
    return `${all.filter((c) => account.characters[c.id]?.owned).length}/${all.length}`;
  };

  const anyEquipped = account.loadouts.length > 0 || gearCount.size > 0 || Object.values(account.characters).some((c) => c.partnerInstanceId);

  return (
    <div className={`page ${view === 'list' ? 'wide' : ''}`} data-testid="page-characters">
      {ownedPicker && !tourOpen && (
        <Modal title="Which characters do you own?" onClose={closeOwnedPicker} size="wide" testId="owned-picker" footer={<button className="btn primary" onClick={closeOwnedPicker} data-testid="owned-picker-done">Done</button>}>
          <p className="small muted" style={{ marginTop: 0 }}>Tick the characters you have; they become available for optimizing. You can change this any time with Which do you own? or on each character page.</p>
          <RosterPicker testId="owned-picker-roster" />
        </Modal>
      )}
      <div className="page-head">
        <div>
          <h1>Characters</h1>
          <PageSubtitle short={`${gd.characters.length} released combatants (${gd.meta.dataVersion}).`} more="Use the image button on a portrait to set your own picture." />
        </div>
        <div className="actions">
          <Seg size="sm" value={view} onChange={setView} options={[{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }, { value: 'goals', label: 'Goals', title: 'Grades, next steps and Optimize roster' }]} testId="char-view" />
            <select className="select sm" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} disabled={view !== 'grid'} data-testid="char-sort" title={view !== 'grid' ? 'This view is in your priority order (drag rows in List to change it)' : undefined}>
              <option value="name">Sort: name</option>
              <option value="priority">Sort: priority</option>
              <option value="rarity">Sort: rarity</option>
              <option value="attribute">Sort: attribute</option>
              <option value="gear">Sort: most equipped</option>
              <option value="build">Sort: build rank</option>
              <option value="attention">Sort: needs attention</option>
            </select>
        {!pickFor && (
          <>
          <button className="btn ghost" onClick={() => void resetAllBuilds()} disabled={!anyEquipped} title="Unequip all fragments and partners and delete saved builds in this profile (three confirmations and typing “I accept”; a backup is saved first)" data-testid="clear-all-builds">
            <Eraser size={14} /> Reset all builds
          </button>
          </>
        )}
        </div>
      </div>
      {pickFor && (
        <div style={{ marginBottom: 12 }} data-testid="pick-banner">
          <Callout kind="info" title={`Choose a character for the ${pickFor === 'optimizer' ? 'Optimizer' : pickFor}`}>
            Click a character to go back with them selected.{' '}
            <button className="btn sm" onClick={() => go(pickFor)}>
              Cancel
            </button>
          </Callout>
        </div>
      )}
      <div className="card tight char-filters" style={{ marginBottom: 14 }}>
        <div className="filter-row">
          <div className="row" style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--faint)' }} />
            <input className="input" style={{ paddingLeft: 28, width: 220 }} placeholder="Search name, class, faction…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="char-search" />
          </div>
          <span className="toolbar-spacer" />
          <Toggle checked={ownedOnly} onChange={setOwnedOnly} label="Owned" />
          <Toggle checked={favOnly} onChange={setFavOnly} label="Favorites" />
          <button className="btn ghost sm" onClick={() => setOwnedPicker(true)} title="Mark the characters you own, several at once" data-testid="owned-picker-open">
            Which do you own?
          </button>
          <button className="btn ghost sm" disabled={!filtered} onClick={clearFilters} data-testid="clear-char-filters">
            Clear filters
          </button>
        </div>
        <div className="filter-row">
          <span className="toolbar-label filter-label">Attribute</span>
          <div className="row wrap" style={{ gap: 5 }}>
            {ATTRIBUTE_IDS.map((a) => (
              <button key={a} className={`chip ${attrs.includes(a) ? 'on' : ''}`} onClick={() => setAttrs(toggle(attrs, a))} title="Owned / released characters of this attribute (the Teams page calls it the enemy weakness). Tick several to show any of them." data-testid={`chip-attr-${a}`}>
                <AttrDot attr={a} /> {gd.attributes.find((x) => x.id === a)?.name} <span className="chip-count num">{countOf((c) => c.attribute === a)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="filter-row">
          <span className="toolbar-label filter-label">Class</span>
          <div className="row wrap" style={{ gap: 5 }}>
            {CLASS_IDS.map((c) => (
              <button key={c} className={`chip ${classes.includes(c) ? 'on' : ''}`} onClick={() => setClasses(toggle(classes, c))} title="Owned / all released. Tick several to show any of them." data-testid={`chip-class-${c}`}>
                <ClassTag cls={c} /> <span className="chip-count num">{countOf((x) => x.class === c)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="filter-row">
          <span className="toolbar-label filter-label">Rarity</span>
          <Seg size="sm" value={rarity} onChange={setRarity} options={[{ value: 0, label: 'All' }, { value: 5, label: '5★' }, { value: 4, label: '4★' }]} />
        </div>
        <div className="filter-row" data-testid="char-presets">
          <span className="toolbar-label filter-label">Presets</span>
          <div className="row wrap" style={{ gap: 5 }}>
            {presets.map((p) => (
              <span key={p.name} className="chip preset-chip" data-testid="char-preset">
                <button className="preset-apply" onClick={() => applyPreset(p)} title="Apply this saved filter">
                  {p.name}
                </button>
                <button className="preset-del" onClick={() => { setPresetMsg(''); savePresets(presets.filter((x) => x.name !== p.name)); }} aria-label={`Delete preset ${p.name}`} title="Delete this preset">
                  <X size={11} />
                </button>
              </span>
            ))}
            <input className="input sm" style={{ width: 160 }} placeholder="Name for the current filter" value={presetName} onChange={(e) => setPresetName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveCurrentPreset()} data-testid="char-preset-name" />
            <button className="btn sm" disabled={!filtered || !presetName.trim()} onClick={saveCurrentPreset} data-testid="char-preset-save" title="Needs at least one active filter">
              Save preset
            </button>
            {presetMsg && <span className="muted" role="alert" data-testid="char-preset-msg">{presetMsg}</span>}
            <InfoTip>Saves the filters you have set on this page (search, attribute, class, rarity, Owned, Favorites) under a name, so you can apply them again in one click. Pick at least one filter first. This has nothing to do with Teams.</InfoTip>
          </div>
        </div>
      </div>
      {view === 'list' && <CharacterListView characters={list} ranks={scores} onOpen={open} onOptimizeRoster={() => setView('goals')} />}
      {view === 'goals' && <CharacterGoalsView characters={list} ranks={scores} priority={priority} onOpen={open} />}
      {view === 'grid' && (
      <div className="char-grid">
        {list.map((c) => {
          const st = account.characters[c.id];
          const n = gearCount.get(c.id) ?? 0;
          return (
            <div
              key={c.id}
              className={`char-card attr-${c.attribute} ${st?.owned ? '' : 'unowned'}`}
              onClick={() => open(c.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && open(c.id)}
              data-testid={`char-card-${c.id}`}
            >
              <div className="portrait-wrap">
                <WidePortrait character={c} className="portrait" />
                <PortraitPicker characterId={c.id} buttonsOnly />
                {n > 0 && (
                  <span className="badge gear-count" title={`${n} of 6 Memory Fragment slots filled`}>
                    {n}/6
                  </span>
                )}
              </div>
              <div className="corner">
                {(st?.ego ?? 0) > 0 && <span className="badge ego-badge" title={`Ego Manifestation E${st!.ego}`}>E{st!.ego}</span>}
                {!c.baseStats && !st?.baseStats && <span className="badge" title="Base stats missing - enter them on the character page">stats?</span>}
                <span style={{ marginLeft: 'auto', pointerEvents: 'auto', display: 'flex', gap: 4 }}>
                  <LockBuildButton characterId={c.id} overlay />
                  <button
                    className="btn ghost sm icon"
                    title={st?.favorite ? 'Unfavorite' : 'Favorite'}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateCharacter(c.id, { favorite: !st?.favorite });
                    }}
                    style={{ color: st?.favorite ? 'var(--legendary)' : '#fff', background: 'rgba(10,12,18,0.55)' }}
                  >
                    <Star size={13} fill={st?.favorite ? 'currentColor' : 'none'} />
                  </button>
                </span>
              </div>
              <div className="info">
                <div className="info-text">
                  <div className="name">
                    <AttrDot attr={c.attribute} /> <span className="ellipsis" title={c.name}>{c.name}</span>
                  </div>
                  <div className="meta">
                    {/* A flex row, no text separator: at 100% scale the old " · " drew a stray dot by the class icon and the stars sat lower (the owner, 2026-11-12). */}
                    <Stars n={c.rarity} pad={5} /> <ClassTag cls={c.class} />
                  </div>
                </div>
                {scores.get(c.id) && (
                  <div className="info-rank">
                    <BuildRankBadge r={scores.get(c.id)!} height={20} />
                    <span className="tiny muted num">{fmtGradePct(scores.get(c.id)!.percent)}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}
      {list.length === 0 && <p className="muted">No characters match these filters.</p>}
    </div>
  );
}
