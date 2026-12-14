import { Calculator, FileInput, Plus, SlidersHorizontal, Sparkles, Trophy, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { accountBuildRanks } from '../../domain/calc/accountRanks';
import { useStatView } from '../statView';
import type { BuildRank } from '../../domain/calc/buildRank';
import { validateFragment } from '../../domain/calc/rolls';
import { rankDelta, shortNextStep, worthBuilding } from '../../domain/calc/pageViews';
import { findDuplicateGroups, inventoryStats } from '../../domain/inventory/ops';
import { SLOT_IDS, type CharacterDef } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { AttrDot, Avatar, BuildRankBadge, buildRankTitle, Callout, ClassTag, InfoTip, PartnerBanner, Seg, SetBadge, SlotBadge, Stars, Toggle, WidePortrait } from '../components/common';
import { DashboardNext } from '../components/DashboardNext';
import { ChangeTiles, CustomizePanel, RecentActivity, SuggestedRelicsWidget } from '../components/DashboardExtras';
import { FragmentEditor } from '../components/FragmentEditor';
import { fmtGradePct, plural } from '../format';
import { useActiveProfileId } from '../../state/profilesStore';
import { DASH_HALF, DASH_WIDGETS, layoutGroups, rankBaseline, readLayout, saveRankSnapshot, writeLayout, type DashLayout, type DashWidget } from '../pagePrefs';
import '../styles/phase1.css';
import '../styles/miscBeta2.css';

type CharSort = 'score' | 'release' | 'added' | 'level';

const BUILD_SCORE_TIP =
  "Build rank compares your gear with a standard build for this character: six +5 Legendary pieces with the recommended sets and main stats, three useful sub-stats and one filler per piece, two average rolls each. 80% of the percentage comes from how well each piece suits the character (its main stat and useful sub-stat rolls), 20% from the build's damage or role value; the standard build is 100% (SS). The grade thresholds are F 40%, F+ 45%, D 50%, D+ 55%, C 60%, C+ 65%, B 70%, B+ 75%, A 80%, A+ 85%, S 90%, S+ 95%, SS 100%, SS+ 106%, SSS 113%, SSS+ 121%, WTF 130%, WTF+ 140%. Below 40% stays F. A missed required stat goal holds the rank at B+, a missed optional goal at A+. The scoring itself is this app's own, made for CZN; 100% is a generated standard, not a measured player average.";

export function DashboardPage() {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const loadSample = useApp((s) => s.loadSampleData);
  const go = useUi((s) => s.go);
  const toast = useUi((s) => s.toast);
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<CharSort>('score');
  const [showAll, setShowAll] = useState(false);
  const [layout, setLayout] = useState<DashLayout>(readLayout);
  const [customizing, setCustomizing] = useState(false);
  // Capture Escape before global popovers see it. When focus is in another
  // overlay, that overlay keeps its own keyboard behavior.
  useEffect(() => {
    if (!customizing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : document.activeElement;
      const inCustomize = target?.closest('[data-testid="dash-customize"], [data-testid="dash-customize-toggle"]');
      // A menu or popover open inside Customize keeps its own Esc (closes only itself).
      if (target?.closest('[role="menu"], .popover-panel, .ss-list, [role="combobox"][aria-expanded="true"]')) return;
      if (!inCustomize && document.querySelector('.overlay, [role="dialog"]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setCustomizing(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [customizing]);
  const changeLayout = (l: DashLayout) => {
    setLayout(l);
    writeLayout(l);
  };
  // The old "Most improvable" choice is gone; drop what it saved.
  useEffect(() => {
    try {
      localStorage.removeItem('czno.dashboardTopMode');
    } catch {
      /* nothing saved */
    }
  }, []);
  const [worthUnowned, setWorthUnowned] = useState(false);
  const profileId = useActiveProfileId();
  const baseline = profileId ? rankBaseline(profileId) : null;
  const inv = account.inventory;
  const stats = useMemo(() => inventoryStats(inv, (r) => gd.rarityById[r].maxLevel), [inv, gd]);
  const warnings = useMemo(() => inv.filter((f) => validateFragment(gd, f).warnings.length > 0).length, [inv, gd]);
  const dupes = useMemo(() => findDuplicateGroups(inv).length, [inv]);
  const statView = useStatView();
  const scores = useMemo(() => accountBuildRanks(gd, account, statView), [gd, account, statView]);
  const ownedCount = gd.characters.filter((c) => account.characters[c.id]?.owned).length;
  const missingOwned = gd.characters.filter((c) => !account.characters[c.id]?.owned);

  const top3 = useMemo(
    () =>
      [...scores.entries()]
        .filter(([cid]) => gd.characterById[cid])
        .sort((a, b) => b[1].percent - a[1].percent)
        .slice(0, 3)
        .map(([cid, s]) => ({ c: gd.characterById[cid], s })),
    [scores, gd],
  );

  /** Every geared character, best-built first: the relics widget lists those that have a suggestion. */
  const relicCandidates = useMemo(() => [...scores.entries()].filter(([cid]) => gd.characterById[cid]).sort((a, b) => b[1].percent - a[1].percent).map(([cid]) => gd.characterById[cid]), [scores, gd]);

  const worth = useMemo(() => {
    const owned = new Set(gd.characters.filter((c) => account.characters[c.id]?.owned).map((c) => c.id));
    return worthBuilding(gd, scores, owned, 5, worthUnowned);
  }, [gd, account, scores, worthUnowned]);
  // Remember today's ranks for the next run of the app (the baseline above stays as it was when the app started).
  useEffect(() => {
    const snap: Record<string, number> = {};
    for (const [cid, r] of scores) snap[cid] = r.percent;
    if (profileId) saveRankSnapshot(profileId, snap);
  }, [scores, profileId]);

  // Characters you have: owned, geared or favorited (or everyone, on request).
  const roster = useMemo(() => {
    const recent = account.settings.recentCharacters;
    const mine = gd.characters.filter((c) => showAll || account.characters[c.id]?.owned || scores.has(c.id) || account.characters[c.id]?.favorite);
    const gameId = (c: CharacterDef) => gd.assets.characters[c.id]?.gameId ?? 0;
    const added = (c: CharacterDef) => {
      const at = account.characters[c.id]?.ownedAt;
      if (at) return new Date(at).getTime();
      const r = recent.indexOf(c.id);
      return r >= 0 ? -1 - r : -1e9;
    };
    return mine.sort((a, b) => {
      if (sort === 'score') return (scores.get(b.id)?.percent ?? -1) - (scores.get(a.id)?.percent ?? -1) || a.name.localeCompare(b.name);
      if (sort === 'release') return gameId(b) - gameId(a);
      if (sort === 'added') return added(b) - added(a) || a.name.localeCompare(b.name);
      return (account.characters[b.id]?.level ?? -1) - (account.characters[a.id]?.level ?? -1) || a.name.localeCompare(b.name);
    });
  }, [gd, account, scores, sort, showAll]);

  // Sets (rows) by slot (columns).
  const setTable = useMemo(() => {
    const m = new Map<string, Record<string, number>>();
    for (const f of inv) {
      const row = m.get(f.setId) ?? {};
      row[f.slot] = (row[f.slot] ?? 0) + 1;
      m.set(f.setId, row);
    }
    return [...m.entries()].map(([setId, bySlot]) => ({ setId, bySlot, total: SLOT_IDS.reduce((a, s) => a + (bySlot[s] ?? 0), 0) })).sort((a, b) => b.total - a.total);
  }, [inv]);
  const [allSets, setAllSets] = useState(false);
  const maxCell = Math.max(1, ...setTable.flatMap((r) => SLOT_IDS.map((s) => r.bySlot[s] ?? 0)));

  const topWidget = (
    <div className="stack" data-testid="top-builds">
      {top3.length > 0 && (
        <div>
          <div className="row" style={{ marginBottom: 10 }}>
            <h2 className="row section-title" style={{ gap: 6, margin: 0 }}>
              <Trophy size={16} /> Best-built characters <InfoTip>{BUILD_SCORE_TIP}</InfoTip>
            </h2>
          </div>
          <div className="top-builds">
            {top3.map(({ c, s }, i) => (
              <TopBuildCard key={c.id} c={c} s={s} place={i + 1} delta={rankDelta(s.percent, baseline?.ranks[c.id])} onOpen={() => go('character', { characterId: c.id })} onOptimize={() => go('optimizer', { characterId: c.id })} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
  const worthWidget = <WorthBuildingCard rows={worth} unowned={worthUnowned} onUnowned={setWorthUnowned} onOpen={(id) => go('character', { characterId: id })} />;
  const tilesWidget = (
    <ChangeTiles total={stats.total} maxLevel={stats.maxLevel} equipped={stats.equipped} geared={scores.size} gearedBefore={baseline ? Object.keys(baseline.ranks).length : null} ownedCount={ownedCount} rosterSize={gd.characters.length} missing={missingOwned} history={account.importHistory} />
  );
  const nextWidget = inv.length > 0 ? <DashboardNext /> : null;
  const relicsWidget = <SuggestedRelicsWidget characters={relicCandidates} />;
  const charsWidget = (
    <div className="card czn-card" data-testid="dash-characters">
          <div className="card-head czn-card-head">
            <h2>Characters</h2>
            <div style={{ marginLeft: 'auto' }}>
              <Seg
                size="sm"
                value={sort}
                onChange={setSort}
                testId="dash-char-sort"
                options={[
                  { value: 'score', label: 'Build rank', title: 'Sort by build rank' },
                  { value: 'release', label: 'Newest', title: 'Release order (newest first)' },
                  { value: 'added', label: 'Recently added' },
                  { value: 'level', label: 'Level' },
                ]}
              />
            </div>
          </div>
          <p className="tiny faint" style={{ marginTop: 0 }}>
            {sort === 'release' && 'Release order follows the game\'s character ids, which are numbered in release order. '}
            {sort === 'added' && 'When a character was first marked owned in this app (imports and the Checker set it); others follow when you last opened them. '}
            {sort === 'level' && 'Levels come from Sync from game, imports or the Checker; characters without one are listed last. '}
            {roster.length === 0 ? 'Mark characters as owned, favorite them or equip pieces to list them here.' : `${plural(roster.length, 'character')}.`}{' '}
            {gd.characters.some((c) => !(account.characters[c.id]?.owned || scores.has(c.id) || account.characters[c.id]?.favorite)) && (
            <button className="btn sm" onClick={() => setShowAll(!showAll)} data-testid="dash-char-showall" style={{ marginLeft: 6 }}>
              {showAll ? 'Only mine' : 'Show all'}
            </button>
            )}
          </p>
          <div className="stack tight" style={{ maxHeight: 520, overflow: 'auto' }}>
            {roster.map((c) => {
              const s = scores.get(c.id);
              const st = account.characters[c.id];
              return (
                <div key={c.id} className="row dash-char" onClick={() => go('character', { characterId: c.id })} data-testid="dash-char-row">
                  <Avatar character={c} size={32} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 5 }}>
                      <AttrDot attr={c.attribute} size={14} />
                      <b className="ellipsis" title={c.name}>{c.name}</b>
                      <ClassTag cls={c.class} iconOnly size={13} />
                    </div>
                    <div className="tiny muted">
                      <Stars n={c.rarity} /> {st?.ego ? `E${st.ego} · ` : ''}{st?.level ? `Lv ${st.level} · ` : ''}
                      {s ? `${s.pieces}/6 slots filled` : 'no gear'}
                    </div>
                  </div>
                  {s && (
                    <div className="dash-grade" title={buildRankTitle(s)} data-testid="dash-grade">
                      <BuildRankBadge r={s} showPercent />
                      <span className="dash-grade-bar" aria-hidden>
                        <span className="dash-grade-fill" style={{ width: `${Math.max(2, Math.min(100, s.percent))}%` }} />
                      </span>
                    </div>
                  )}
                  <button
                    className="btn sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      go('optimizer', { characterId: c.id });
                    }}
                  >
                    Optimize
                  </button>
                </div>
              );
            })}
          </div>
        </div>
  );
  const setsWidget = (
    <div className="card czn-card" data-testid="dash-sets">
          <div className="card-head czn-card-head">
            <h2>Fragments by set and slot</h2>
          </div>
          {setTable.length === 0 ? (
            <p className="muted small">No fragments yet.</p>
          ) : (
            <>
              <div style={{ overflowX: 'auto' }}>
              <table className="tbl set-slot-table">
                <thead>
                  <tr>
                    <th>Set</th>
                    {SLOT_IDS.map((s) => (
                      <th key={s} className="num">
                        <SlotBadge slot={s} showName={false} />
                      </th>
                    ))}
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(allSets ? setTable : setTable.slice(0, 10)).map((r) => (
                    <tr key={r.setId}>
                      <td>
                        <SetBadge setId={r.setId} />
                      </td>
                      {SLOT_IDS.map((s) => {
                        const n = r.bySlot[s] ?? 0;
                        return (
                          <td key={s} className="num" style={{ background: n ? `color-mix(in srgb, var(--accent) ${Math.round(8 + (n / maxCell) * 34)}%, transparent)` : undefined }}>
                            {n ? (
                              <button
                                className="heat-cell"
                                onClick={() => go('inventory', { inventoryPreset: { sets: [r.setId], slots: [s] } })}
                                title={`Show the ${n} ${gd.setById[r.setId]?.name ?? r.setId} ${gd.slotById[s].name} piece${n === 1 ? '' : 's'} in Inventory`}
                                data-testid={`heat-${r.setId}-${s}`}
                              >
                                {n}
                              </button>
                            ) : (
                              <span className="faint">·</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="num">
                        <b>{r.total}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="muted">All sets</td>
                    {SLOT_IDS.map((s) => (
                      <td key={s} className="num muted">
                        {stats.bySlot[s]}
                      </td>
                    ))}
                    <td className="num">
                      <b>{stats.total}</b>
                    </td>
                  </tr>
                </tfoot>
              </table>
              </div>
              <div className="row wrap small" style={{ marginTop: 8 }}>
                {setTable.length > 10 && (
                  <a href="#" onClick={(e) => (e.preventDefault(), setAllSets(!allSets))}>
                    {allSets ? 'Show the top 10' : `Show all ${setTable.length} sets`}
                  </a>
                )}
                <span className="grow" />
                {gd.rarities.map((r) => (
                  <span key={r.id} className={`rarity-${r.id}`}>
                    <span style={{ color: 'var(--r)', fontWeight: 650 }}>{r.name}</span> {stats.byRarity[r.id] ?? 0}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
  );
  const activityWidget = <RecentActivity />;
  const widgets: Record<DashWidget, ReactNode> = { top: top3.length > 0 ? topWidget : null, tiles: tilesWidget, worth: worthWidget, next: nextWidget, relics: relicCandidates.length > 0 ? relicsWidget : null, characters: charsWidget, sets: setsWidget, activity: inv.length > 0 ? activityWidget : null };
  const [shortViewport, setShortViewport] = useState(() => globalThis.matchMedia?.('(max-height: 760px)').matches ?? false);
  useEffect(() => {
    const query = globalThis.matchMedia?.('(max-height: 760px)');
    if (!query) return;
    const update = () => setShortViewport(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const defaultOrder = !layout.hidden.length && DASH_WIDGETS.every((id, index) => layout.order[index] === id);
  const showNextFirst = shortViewport && defaultOrder && !customizing && !!nextWidget;
  const visibleLayout = showNextFirst ? { ...layout, hidden: [...layout.hidden, 'next' as const] } : layout;
  const groups = layoutGroups(visibleLayout)
    .map((g) => g.filter((id) => widgets[id]))
    .filter((g) => g.length > 0);

  return (
    <div className="page" data-testid="page-dashboard">
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          {/* Plain words (5.0.135): the game-data date lives in the footer (hover shows the full line), not in the page header. */}
          <p>What to do next and your best-built characters, at a glance.</p>
        </div>
        <div className="actions">
          <button className={`btn ${customizing ? 'primary' : ''}`} onClick={() => setCustomizing(!customizing)} data-testid="dash-customize-toggle" title="Show, hide and reorder the Dashboard's sections">
            <SlidersHorizontal size={15} /> Customize
          </button>
          <button className="btn" onClick={() => go('import')}>
            <FileInput size={15} /> Import
          </button>
          <button className="btn primary" onClick={() => setAdding(true)} data-testid="dash-add">
            <Plus size={15} /> Add fragment
          </button>
        </div>
      </div>

      {inv.length === 0 ? (
        <div className="card czn-card" style={{ marginBottom: 16 }} data-testid="dash-get-started">
          <h2>Get started</h2>
          <div className="grid cols-3">
            <div className="stack tight">
              <b>1. Add your Memory Fragments</b>
              {/* 5.0.135: the fastest path is the primary button (Sync from game in the desktop app, a file in the browser); typing by hand is last. */}
              {window.czno ? (
                <span className="muted small">Sync from game reads your fragments, characters and partners in one go. You can also use the Game Reader, import a file from another tool, or enter them by hand.</span>
              ) : (
                <span className="muted small">Import a file from another tool (account data, JSON or CSV), or enter them by hand. Sync from game and the Game Reader need the desktop app.</span>
              )}
              <div className="row wrap">
                {window.czno ? (
                  <>
                    <button className="btn sm primary" onClick={() => go('import')} data-testid="dash-start-sync">
                      <FileInput size={13} /> Sync from game
                    </button>
                    <button className="btn sm" onClick={() => go('import')}>
                      Import file
                    </button>
                    <button className="btn sm" onClick={() => go('scan')}>
                      Game Reader
                    </button>
                  </>
                ) : (
                  <button className="btn sm primary" onClick={() => go('import')} data-testid="dash-start-import">
                    <FileInput size={13} /> Import file
                  </button>
                )}
                <button className="btn sm" onClick={() => setAdding(true)}>
                  <Plus size={13} /> Enter by hand
                </button>
              </div>
            </div>
            <div className="stack tight">
              <b>2. Pick a character</b>
              <span className="muted small">Choose a character and check their recommended build, base stats, partner and current stats.</span>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => go('characters')}>
                <Users size={13} /> Characters
              </button>
            </div>
            <div className="stack tight">
              <b>3. Optimize</b>
              <span className="muted small">Search your fragments for builds that meet your settings, compare them with your current build and equip them in the app.</span>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => go('optimizer')}>
                <Calculator size={13} /> Optimizer
              </button>
            </div>
          </div>
          <div className="sep" />
          <div className="row wrap">
            <Sparkles size={15} style={{ color: 'var(--info)' }} />
            <span className="small muted grow">Just want to look around? Try randomly generated sample fragments (tagged "sample"; remove it any time from the Inventory page).</span>
            <button
              className="btn sm"
              data-testid="load-sample"
              onClick={() => {
                const n = loadSample();
                toast(`Loaded ${n} sample fragments.`, 'success');
              }}
            >
              Try sample fragments
            </button>
          </div>
        </div>
      ) : null}

      <div className="stack dash-notices">
        {account.settings.sampleDataLoaded && <Callout kind="info">Sample fragments are loaded. They are fake data for trying the app; remove them from the Inventory page before entering your own.</Callout>}
        {warnings > 0 && (
          <Callout kind="warn">
            {plural(warnings, 'fragment')} have values that do not match the published stat tables.{' '}
            <a href="#" onClick={(e) => (e.preventDefault(), go('inventory'))}>
              Review in Inventory
            </a>
            .
          </Callout>
        )}
        {dupes > 0 && <Callout kind="info">{plural(dupes, 'group')} of fragments have identical stats. That can be legitimate; the Inventory page can list them.</Callout>}
      </div>

      {customizing && <CustomizePanel layout={layout} onChange={changeLayout} />}
      <div className="dash-widgets" data-testid="dash-widgets">
        {showNextFirst && <div className="dash-full" data-widget="next">{nextWidget}</div>}
        {groups.map((g) =>
          DASH_HALF.includes(g[0]) ? (
            <div key={g.join('+')} className="dash-halves">
              {g.map((id) => (
                <div key={id} className="dash-half" data-widget={id}>
                  {widgets[id]}
                </div>
              ))}
            </div>
          ) : (
            <div key={g[0]} className="dash-full" data-widget={g[0]}>
              {widgets[g[0]]}
            </div>
          ),
        )}
      </div>
      {adding && <FragmentEditor onClose={() => setAdding(false)} />}
    </div>
  );
}

function TopBuildCard(props: { c: CharacterDef; s: BuildRank; place: number; delta: number | null; onOpen(): void; onOptimize(): void }) {
  const gd = useApp((s) => s.gd);
  const st = useApp((s) => s.account.characters[props.c.id]);
  const partners = useApp((s) => s.account.partners);
  const partner = st?.partnerInstanceId ? partners.find((p) => p.id === st.partnerInstanceId) : null;
  const partnerDef = partner ? gd.partnerById[partner.partnerId] : null;
  return (
    <div className={`top-build attr-${props.c.attribute} ${partnerDef ? 'has-partner' : ''}`} onClick={props.onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && props.onOpen()} data-testid="top-build">
      <WidePortrait character={props.c} className="top-build-art" position="50% 22%" art="closeup" />
      <span className="top-build-place">#{props.place}</span>
          <button
            className="btn sm top-build-optimize"
            onClick={(e) => {
              e.stopPropagation();
              props.onOptimize();
            }}
          >
            Optimize
          </button>
      {partnerDef && (
        <div className="top-build-partner" title={`Partner: ${partnerDef.name}`}>
          <PartnerBanner partnerId={partnerDef.id} />
          <span className="top-build-partner-name">{partnerDef.name}</span>
        </div>
      )}
      <div className="top-build-info">
        <div className="row" style={{ gap: 6 }}>
          <AttrDot attr={props.c.attribute} size={18} />
          <b className="top-build-name">{props.c.name}</b>
        </div>
        <div className="row small" style={{ gap: 8 }}>
          <ClassTag cls={props.c.class} />
          <Stars n={props.c.rarity} />
          {st?.ego ? <span className="badge ego-badge">E{st.ego}</span> : null}
          {st?.level ? <span>Lv {st.level}</span> : null}
        </div>
        <div className="row" style={{ gap: 8, marginTop: 4 }}>
          <BuildRankBadge r={props.s} height={22} />
          <span className="num top-build-pct" style={{ fontSize: 16, fontWeight: 500 }} title={buildRankTitle(props.s)}>
            {fmtGradePct(props.s.percent)}
          </span>
          {props.delta !== null && (
            <span className={`dash-delta ${props.delta > 0 ? 'up' : 'down'}`} title="Build rank change since your last session" data-testid="top-build-delta">
              {props.delta > 0 ? `+${props.delta}` : props.delta}
            </span>
          )}
          {/* 5.0.126 (the owner): the "share of the build" text is gone; only facts that need action remain. */}
          {(props.s.pieces < 6 || props.s.unmet.length > 0) && (
            <span className="tiny muted" title={buildRankTitle(props.s)}>
              {[props.s.pieces < 6 ? `${props.s.pieces}/6 slots filled` : '', props.s.unmet.length ? 'misses a stat goal' : ''].filter(Boolean).join(' · ')}
            </span>
          )}

        </div>
        <div className="top-build-next small" data-testid="top-build-next" title="What would move this build up a grade">
          Next: {shortNextStep(props.s)}
        </div>
      </div>
    </div>
  );
}

function WorthBuildingCard(props: { rows: ReturnType<typeof worthBuilding>; unowned: boolean; onUnowned(v: boolean): void; onOpen(id: string): void }) {
  const gd = useApp((s) => s.gd);
  return (
    <div className="card czn-card worth-card" data-testid="worth-building">
      <div className="card-head czn-card-head">
        <div>
          <h2>Worth investing in</h2>
          <p className="tiny faint" style={{ margin: 0 }}>The best next character for each attribute without an A build, then supports</p>
        </div>
        <span style={{ marginLeft: 'auto' }}>
          <Toggle checked={props.unowned} onChange={props.onUnowned} label="Include unowned" testId="worth-unowned" />
        </span>
      </div>
      {props.rows.length === 0 ? (
        <p className="muted small" data-testid="worth-none">
          Nothing to suggest right now.
        </p>
      ) : (
        <div className="stack tight">
          {props.rows.map((r) => {
            const c = r.id ? gd.characterById[r.id] : null;
            if (!c) {
              return (
                <div key={`none-${r.attribute}`} className="worth-row static" data-testid="worth-row">
                  {r.attribute && <AttrDot attr={r.attribute as never} size={20} />}
                  <span className="worth-who">
                    <b>{r.reason}</b>
                  </span>
                  <span className="small muted worth-reason">Mark the characters you own, or turn on Include unowned to see who to pull</span>
                </div>
              );
            }
            return (
              <button key={c.id} type="button" className="worth-row" onClick={() => props.onOpen(c.id)} data-testid="worth-row">
                <Avatar character={c} size={32} />
                <span className="worth-who">
                  <b>{c.name}</b>
                  <span className="row small muted" style={{ gap: 6 }}>
                    <AttrDot attr={c.attribute} size={12} /> {c.attribute[0].toUpperCase() + c.attribute.slice(1)}
                  </span>
                </span>
                <span className="small muted worth-reason">{r.reason}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
