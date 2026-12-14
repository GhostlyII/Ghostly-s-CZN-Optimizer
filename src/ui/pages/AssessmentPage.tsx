import type { ReactNode } from 'react';
import { ClipboardCheck, Copy, Download, Eye, Pause, RefreshCw, ScanLine, Search, Trash2, TrendingUp, X } from 'lucide-react';
import { Fragment as ReactFragment, useEffect, useMemo, useState } from 'react';
import { assessInventory, KEEP_TAG, verdictCounts, type PieceAssessment, type Verdict } from '../../domain/calc/assessment';
import { markValueCheck } from '../../domain/calc/rolls';
import { describeSyncPlan, fragmentFromDraft, planInventorySync } from '../../domain/calc/inventorySync';
import { newId } from '../../domain/io/importer';
import type { Fragment } from '../../domain/types';
import { useApp } from '../../state/store';
import { useMarkPass } from '../../state/markPass';
import { resetOverlayPosition, useUpgradeWatch } from '../../state/upgradeWatch';
import { useUi } from '../../state/ui';
import { requireConsent } from '../helperConsent';
import { dataDatesText } from '../../domain/gameData/dataDates';
import { PageSubtitle } from '../components/PageSubtitle';
import { RollOptions } from '../components/RollOptions';
import { Callout, Empty, GradeMark, InfoTip, PieceImage, SetBadge, SlotBadge, Toggle } from '../components/common';
import { BestForChip, FreshnessBadges, ReasonChips } from '../components/AssessmentExtras';
import { ADMIN_TIP, RestartAdminButton, useNeedsAdmin } from '../components/AdminGate';
import { collapseIdentical, pieceListText } from '../../domain/calc/pageViews';
import { readPref, writePref } from '../pagePrefs';
import '../styles/phase1.css';
import { SearchSelect } from '../components/SearchSelect';
import { fmtStat } from '../format';

const VERDICTS: { id: Verdict; label: string; badge: string; tip: string }[] = [
  { id: 'discard', label: 'Discard', badge: 'bad', tip: 'No character who uses this set could realistically use the piece. Review these before discarding. This list changes nothing in the game; Mark in game puts the trash marker on them only after you confirm.' },
  { id: 'spare', label: 'Spare', badge: 'warn', tip: 'Not needed now: only its best rolls would help, or it suits a character you do not own yet. Never marked; what can go first if storage gets full.' },
  { id: 'enhance', label: 'Enhance', badge: 'info', tip: 'Upgrading it should, on average, beat the piece a user of its set wears in that slot. "Upgrade / Stop" shows the chance that upgrading it fully gets there (stop below 25%).' },
  { id: 'keep', label: 'Keep', badge: 'ok', tip: 'Already better than what a user of its set wears in that slot, or protected (locked, worn, in a saved build, or tagged "keep").' },
];
const PAGE = 60;

/** Fragment Analysis (the owner, 2026-10-25): a verdict and its reasons for every piece; Discard is what the game pass marks. */
export function AssessmentPage({ navigation }: { navigation?: ReactNode } = {}) {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const characters = useApp((s) => s.account.characters);
  const customProfiles = useApp((s) => s.account.customProfiles);
  const optimizerConfigs = useApp((s) => s.account.optimizerConfigs);
  const settings = useApp((s) => s.account.settings);
  const partners = useApp((s) => s.account.partners);
  const loadouts = useApp((s) => s.account.loadouts);
  const updateFragments = useApp((s) => s.updateFragments);
  const addFragments = useApp((s) => s.addFragments);
  const [show, setShow] = useState<Verdict>('discard');
  // AS8: "Include worn pieces" sits with the filters and is remembered on this PC.
  const [worn, setWornState] = useState<boolean>(() => readPref<boolean>('czno.assessWorn', false, (v): v is boolean => typeof v === 'boolean'));
  const setWorn = (v: boolean) => {
    setWornState(v);
    writePref('czno.assessWorn', v);
  };
  const [setFilter, setSetFilter] = useState('');
  const [slotFilter, setSlotFilter] = useState('');
  // AS9: 'chance' lists pieces by their chance of ending at A or better; 'group' groups by set and slot (AS2).
  const [sortMode, setSortMode] = useState<'group' | 'chance'>('group');
  const [markSet, setMarkSet] = useState('');
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const importHistory = useApp((s) => s.account.importHistory);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const assessed = useMemo(
    () => assessInventory(gd, { inventory, characters, customProfiles, optimizerConfigs, settings, partners, loadouts }),
    [gd, inventory, characters, customProfiles, optimizerConfigs, settings, partners, loadouts],
  );
  const pool = useMemo(() => inventory.filter((f) => worn || !f.equippedBy), [inventory, worn]);
  const counts = useMemo(() => verdictCounts(new Map(pool.map((f) => [f.id, assessed.get(f.id)!] as const))), [pool, assessed]);
  const rows = useMemo(() => {
    const k = q.trim().toLowerCase();
    const name = (f: Fragment) => `${gd.setById[f.setId]?.name ?? ''} ${gd.slotById[f.slot]?.name ?? ''} ${gd.statById[f.mainStat.stat]?.label ?? ''}`.toLowerCase();
    return pool
      .map((f) => ({ f, a: assessed.get(f.id)! }))
      .filter((x) => x.a.verdict === show && (!setFilter || x.f.setId === setFilter) && (!slotFilter || x.f.slot === slotFilter) && (!k || name(x.f).includes(k) || x.a.reasons.join(' ').toLowerCase().includes(k)))
      .sort((x, y) =>
        sortMode === 'chance'
          ? (y.a.likely?.chanceA ?? -1) - (x.a.likely?.chanceA ?? -1) || x.f.setId.localeCompare(y.f.setId) || x.f.slot.localeCompare(y.f.slot)
          : x.f.setId.localeCompare(y.f.setId) || x.f.slot.localeCompare(y.f.slot) || y.a.best - x.a.best,
      );
  }, [pool, assessed, show, q, gd, setFilter, slotFilter, sortMode]);
  // AS2: identical pieces are one row with a count; headers per set and slot in the grouped order.
  const groups = useMemo(() => collapseIdentical(rows), [rows]);
  const shownGroups = groups.slice(0, limit);
  const perSetSlot = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of groups) m.set(`${g.rep.f.setId}|${g.rep.f.slot}`, (m.get(`${g.rep.f.setId}|${g.rep.f.slot}`) ?? 0) + g.items.length);
    return m;
  }, [groups]);
  const setsHere = useMemo(() => [...new Set(inventory.map((f) => f.setId))].sort((a, b) => (gd.setById[a]?.name ?? a).localeCompare(gd.setById[b]?.name ?? b)), [inventory, gd]);

  const keepIt = (items: Fragment[], keep: boolean) =>
    updateFragments(items.map((f) => f.id), (f) => ({ tags: keep ? [...new Set([...f.tags, KEEP_TAG])] : f.tags.filter((t) => t !== KEEP_TAG) }), keep ? 'Keep a piece' : 'Stop keeping a piece');
  // AS12: j and k move through the rows, a keeps (or un-keeps) the focused row's pieces by hand.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName))) return;
      const key = e.key.toLowerCase();
      if (key !== 'j' && key !== 'k' && key !== 'a') return;
      const list = shownGroups;
      if (!list.length) return;
      const i = list.findIndex((g) => g.key === focusKey);
      if (key === 'a') {
        if (i < 0) return;
        e.preventDefault();
        const g = list[i];
        keepIt(g.items.map((x) => x.f), !g.rep.f.tags.includes(KEEP_TAG));
        return;
      }
      e.preventDefault();
      const next = key === 'j' ? Math.min(list.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
      setFocusKey(list[next].key);
      requestAnimationFrame(() => {
        const row = [...document.querySelectorAll('[data-group-key]')].find((el) => el.getAttribute('data-group-key') === list[next].key);
        if (row instanceof HTMLElement && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // AS11: copy or save the list on screen.
  const copyList = async () => {
    try {
      await navigator.clipboard.writeText(pieceListText(gd, rows));
      toast(`Copied ${rows.length} piece${rows.length === 1 ? '' : 's'}.`, 'success');
    } catch {
      toast('Could not copy; use Save list instead.', 'warning');
    }
  };
  const saveList = () => {
    try {
      const url = URL.createObjectURL(new Blob([pieceListText(gd, rows)], { type: 'text/plain' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${show}-pieces.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast('Could not save the list.', 'warning');
    }
  };

  const mark = useMarkPass();
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const canRead = typeof window !== 'undefined' && !!window.czno?.scan;
  const busy = mark.status === 'running' || mark.status === 'waiting-window';
  // Esc ends the pass while it runs, and closes its result message afterwards (the owner, 2026-11-22).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const m = useMarkPass.getState();
      if (m.status === 'running' || m.status === 'waiting-window') m.pause('Stopped (Esc).');
      else if (m.message) m.dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const goTo = useUi((s) => s.go);
  // After a Mark in game sweep: how the saved pieces compare with what the game showed (run 2, 2026-11-22). Upgrades can be applied; new pieces only after a complete sweep; nothing is ever removed.
  const plan = useMemo(() => (!busy && mark.reads.length > 0 ? planInventorySync(gd, inventory, mark.reads) : null), [busy, mark.reads, gd, inventory]);
  const sync = useMemo(() => (plan ? describeSyncPlan(plan, mark.complete) : null), [plan, mark.complete]);
  const applyUpdates = () => {
    if (!plan || plan.updates.length === 0) return;
    const patches = new Map(plan.updates.map((u) => [u.id, u.patch] as const));
    updateFragments([...patches.keys()], (f) => patches.get(f.id) ?? {}, 'Sync upgrades from the game');
    toast(`${patches.size} piece${patches.size === 1 ? '' : 's'} brought up to date (Ctrl+Z undoes it).`, 'success');
  };
  const applyAdds = async () => {
    if (!plan || !mark.complete || plan.added.length === 0) return;
    const n = plan.added.length;
    const ok = await confirm({ title: `Add ${n} piece${n === 1 ? '' : 's'} the game has?`, body: 'These pieces were read in Storage and match no saved piece. They are added as not worn and not locked; the Game Reader sets who wears what. Ctrl+Z undoes it.', confirmLabel: 'Add' });
    if (!ok) return;
    const at = new Date().toISOString();
    addFragments(plan.added.map((d) => markValueCheck(gd, fragmentFromDraft(d, newId(), at))), 'Add pieces from the game');
    toast(`${n} piece${n === 1 ? '' : 's'} added.`, 'success');
  };
  // Discard pieces nobody wears (worn ones are never discards; this keeps the list to Storage pieces).
  const allTargets = useMemo(() => inventory.filter((f) => !f.equippedBy && assessed.get(f.id)?.verdict === 'discard'), [inventory, assessed]);
  // AS7: mark only the discards of one set when asked.
  const targets = useMemo(() => (markSet ? allTargets.filter((f) => f.setId === markSet) : allTargets), [allTargets, markSet]);
  const targetSets = useMemo(() => [...new Set(allTargets.map((f) => f.setId))].sort((a, b) => (gd.setById[a]?.name ?? a).localeCompare(gd.setById[b]?.name ?? b)), [allTargets, gd]);
  const startMarking = async () => {
    if (!(await requireConsent('mark'))) return;
    const ok = await confirm({
      title: `Mark ${targets.length} discard piece${targets.length === 1 ? '' : 's'} in the game?`,
      body: "In the game, open Storage → Memory Fragments and click the first fragment, so its pop-up shows. Then press Start and switch to the game, and keep your hands off the mouse and keyboard (if you touch them it waits until you let go, checks the pop-up and carries on; after more than three touches it stops). Ghostly’s CZN Optimizer reads each fragment, clicks the trash icon on the Discard ones (it only marks them; it never dismantles) and checks it turned red, then presses › for the next. It stops when every Discard piece is marked or Storage ends.\n\n" + dataDatesText(gd) + " Check the Discard list first: a piece for a character or set newer than this data can show as Discard.",
      confirmLabel: 'Start',
    });
    if (ok) await mark.start(gd, targets);
  };
  const watch = useUpgradeWatch();
  const watching = watch.status === 'running' || watch.status === 'waiting-window';
  const startWatch = async () => {
    if (await requireConsent('reader')) await watch.start(gd);
  };
  const needsAdmin = useNeedsAdmin();
  const restartAsAdmin = async () => {
    await useApp.getState().flush();
    const res = await window.czno?.scan.restartAsAdmin();
    if (res && !res.ok) toast(res.error, 'error');
  };

  const who = (a: PieceAssessment) => (a.bestFor ? gd.characterById[a.bestFor]?.name ?? a.bestFor : null);

  return (
    <div className="page" data-testid="page-assessment">
      <div className="page-head">
        <div>
          <div className="row wrap" style={{ gap: 12 }}>
            <h1>Fragment Analysis</h1>
            <FreshnessBadges
              lastImportAt={importHistory[0]?.at ?? null}
              tip={<span data-testid="assess-data-dates">{dataDatesText(gd)} Pieces for a newer character or set can look like Discard until the data is updated.</span>}
            />
          </div>
          <PageSubtitle short="Which Memory Fragments to keep, upgrade, hold or discard." more="Each piece is judged for the characters whose builds use its set, against the piece they wear in that slot now." />
        </div>
        <div className="actions" style={{ flexShrink: 0 }}>
          <button className="btn" disabled={rows.length === 0} onClick={() => void copyList()} title="Copy this list as text" data-testid="assess-copy">
            <Copy size={13} /> Copy list
          </button>
          <button className="btn" disabled={rows.length === 0} onClick={saveList} title="Save this list as a text file" data-testid="assess-save">
            <Download size={13} /> Save list
          </button>
        </div>
      </div>
      {navigation}

      <div className="card tight czn-card" style={{ marginBottom: 10 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <div className="row" style={{ position: 'relative', alignSelf: 'flex-start' }}>
            <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--faint)' }} />
            <input className="input" style={{ paddingLeft: 28, width: 230 }} aria-label="Search fragments" placeholder="Search set, slot, stat, reason" value={q} onChange={(e) => setQ(e.target.value)} data-testid="assess-search" />
          </div>
          {VERDICTS.map((v) => {
            const total = counts.discard + counts.spare + counts.enhance + counts.keep;
            const share = total ? Math.round((counts[v.id] / total) * 100) : 0;
            return (
              <button key={v.id} className={`chip verdict-tab ${show === v.id ? 'on' : ''}`} onClick={() => (setShow(v.id), setLimit(PAGE))} title={v.tip} data-testid={`assess-${v.id}`}>
                <span className="verdict-tab-top">
                  <span className={`badge ${v.badge}`}>{counts[v.id]}</span>
                  <b>{v.label}</b>
                  <span className="small muted">{share}%</span>
                </span>
                <span className="verdict-bar" aria-hidden>
                  <span className={`verdict-bar-fill ${v.badge}`} style={{ width: `${share}%` }} />
                </span>
              </button>
            );
          })}
          <InfoTip>
            A piece is <b>Discard</b> only when no character who uses its set could realistically use it: its main stat is not in their builds (slots IV-VI), it fails the goal sub-stat rule (a 3-line piece with one goal sub-stat that is not a top-two, a 4-line piece with one), or even its best rolls stay under the piece they wear. Pieces that suit characters you do not own are <b>Spare</b>. Locked, worn, saved-build and "keep"-tagged pieces are never discarded. Numbers are potential (0-100 against a perfect piece): now, average and best after the remaining upgrades.
          </InfoTip>
        </div>
        <p className="small muted" style={{ margin: '8px 0 0' }}>{VERDICTS.find((v) => v.id === show)!.tip}</p>
        <div className="row wrap as-filters" style={{ gap: 8, marginTop: 10 }} data-testid="assess-filters">
          <SearchSelect
            size="sm"
            options={[{ value: '', label: 'All sets' }, ...setsHere.map((id) => ({ value: id, label: gd.setById[id]?.name ?? id }))]}
            value={setFilter}
            onChange={(v) => (setSetFilter(v), setLimit(PAGE))}
            ariaLabel="Set"
            chevron
            testId="assess-set-filter"
          />
          <select className="select sm" value={slotFilter} onChange={(e) => (setSlotFilter(e.target.value), setLimit(PAGE))} aria-label="Slot" data-testid="assess-slot-filter">
            <option value="">All slots</option>
            {gd.slots.map((sl) => (
              <option key={sl.id} value={sl.id}>
                {sl.numeral} {sl.name}
              </option>
            ))}
          </select>
          <select className="select sm" value={sortMode} onChange={(e) => setSortMode(e.target.value as 'group' | 'chance')} aria-label="Sort" data-testid="assess-sort">
            <option value="group">Sort: set and slot</option>
            <option value="chance">Sort: chance of A or better</option>
          </select>
          <button className="btn sm" onClick={() => (setShow('enhance'), setSortMode('chance'), setLimit(PAGE))} title="Pieces worth upgrading, most likely to reach A or better first" data-testid="assess-candidates">
            <TrendingUp size={13} /> Upgrade candidates
          </button>
          <label className="check" title="Worn pieces are never discards; this lists them too. Remembered on this PC.">
            <input type="checkbox" checked={worn} onChange={(e) => setWorn(e.target.checked)} data-testid="assess-worn" /> Include worn pieces
          </label>
        </div>
      </div>

      {rows.length === 0 ? (
        <Empty icon={<ClipboardCheck size={28} />} title={`No ${VERDICTS.find((v) => v.id === show)!.label.toLowerCase()} pieces`} />
      ) : (
        <div className="card">
          <div className="assessment-table-wrap" role="region" aria-label="Fragment recommendations" tabIndex={0}><table className="tbl" data-testid="assess-table">
            <thead>
              <tr>
                <th>Piece</th>
                <th>Sub-stats</th>
                <th>Best for</th>
                <th>Why</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shownGroups.map((g, gi) => {
                const { f, a } = g.rep;
                const kept = f.tags.includes(KEEP_TAG);
                const prev = gi > 0 ? shownGroups[gi - 1].rep.f : null;
                const header = sortMode === 'group' && (!prev || prev.setId !== f.setId || prev.slot !== f.slot);
                const n = g.items.length;
                const gradeTitle = a.grade && `Grade now for ${a.gradeBy ? gd.characterById[a.gradeBy]?.name ?? a.gradeBy : 'the best fit'}${a.likely ? `; likely ${a.likely.label} at +5 (${Math.round(a.likely.chanceA * 100)}% to reach A or better)` : ''}`;
                return (
                  <ReactFragment key={g.key}>
                    {header && (
                      <tr className="as-group-head" data-testid="assess-group-head">
                        <td colSpan={5}>
                          <span className="row" style={{ gap: 8 }}>
                            <SetBadge setId={f.setId} showName />
                            <SlotBadge slot={f.slot} />
                            <span className="muted small num">{perSetSlot.get(`${f.setId}|${f.slot}`)} pieces</span>
                          </span>
                        </td>
                      </tr>
                    )}
                    <tr data-testid="assess-row" data-group-key={g.key} className={focusKey === g.key ? 'as-focus' : ''} onClick={() => setFocusKey(g.key)}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div className="row" style={{ gap: 8 }}>
                          <PieceImage setId={f.setId} slot={f.slot} size={40} />
                          <div>
                            <div className="row" style={{ gap: 6 }}>
                              <SlotBadge slot={f.slot} />
                              <SetBadge setId={f.setId} showName />
                              {a.grade && gradeTitle && (
                                <GradeMark rank={a.grade.rank} modifier={a.grade.modifier} title={gradeTitle} testId="assess-grade" />
                              )}
                              {n > 1 && (
                                <span className="badge info" title={`${n} identical pieces: same set, slot, level, main stat and sub-stats`} data-testid="assess-count">
                                  ×{n}
                                </span>
                              )}
                            </div>
                            <div className="small muted">
                              +{f.level} · {gd.statById[f.mainStat.stat]?.label ?? f.mainStat.stat} {fmtStat(gd, f.mainStat.stat, f.mainStat.value)}
                              {f.locked ? ' · locked' : ''}
                              {f.equippedBy ? ` · worn by ${gd.characterById[f.equippedBy]?.name ?? f.equippedBy}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="small">{f.substats.map((x) => `${gd.statById[x.stat]?.label ?? x.stat} ${fmtStat(gd, x.stat, x.value)}`).join(' · ')}</td>
                      <td className="small">
                        <BestForChip a={a} />
                        {a.likely && (
                          <div className="tiny muted" data-testid="assess-likely" title="The middle outcome of the remaining upgrades played out with the game's roll odds">
                            Likely {a.likely.label} at +5 · {Math.round(a.likely.chanceA * 100)}% to reach A or better
                          </div>
                        )}
                        {a.advice && (
                          <span className={`badge ${a.advice === 'upgrade' ? 'ok' : 'warn'}`} title={`Chance that upgrading it fully beats the piece ${who(a)} wears in this slot (played out 300 times with the game's roll odds).`} data-testid="assess-advice">
                            {a.advice === 'upgrade' ? 'Upgrade' : 'Stop'} {Math.round((a.chance ?? 0) * 100)}%
                          </span>
                        )}
                      </td>
                      <td className="small">
                        <ReasonChips reasons={a.reasons} />
                      </td>
                      <td>
                        {show === 'discard' || kept ? (
                          <button className="btn sm ghost" onClick={(e) => (e.stopPropagation(), keepIt(g.items.map((x) => x.f), !kept))} title={kept ? 'Remove the "keep" tag (key: a)' : `Tag ${n > 1 ? 'these pieces' : 'it'} "keep": never discarded or marked (key: a)`} data-testid="assess-keep">
                            {kept ? 'Unkeep' : 'Keep it'}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  </ReactFragment>
                );
              })}
            </tbody>
          </table></div>
          {groups.length > limit && (
            <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setLimit(limit + PAGE * 2)}>
              Show more ({groups.length - limit} left)
            </button>
          )}
          <p className="tiny faint" style={{ margin: '8px 0 0' }}>Keys: j and k move through the rows, a tags the focused row "keep" by hand (or removes the tag).</p>
        </div>
      )}

      <section className="assess-tools" aria-labelledby="assess-tools-heading">
        <h2 id="assess-tools-heading">In-game tools</h2>
        <div className="assess-tool-cards">
          <div className="card" data-testid="assess-mark">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <b>Mark discards in the game</b>
              <span className="small muted">
                {targets.length} piece{targets.length === 1 ? '' : 's'} · Press Mark in game: it goes to Storage → Memory Fragments by itself (or continues from an open fragment).
              </span>
            </div>
            <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
              <SearchSelect
                size="sm"
                options={[{ value: '', label: `All sets (${allTargets.length})` }, ...targetSets.map((id) => ({ value: id, label: `${gd.setById[id]?.name ?? id} (${allTargets.filter((f) => f.setId === id).length})` }))]}
                value={markSet}
                onChange={setMarkSet}
                disabled={busy}
                ariaLabel="Mark only this set"
                chevron
                title="Mark only the discards of one set (no time estimate: the app has no measured time per piece)"
                testId="assess-mark-set"
              />
              <span className="row wrap" style={{ gap: 8 }}>
                {busy ? (
                  <button className="btn sm" onClick={() => mark.pause('Stopped.')} data-testid="assess-mark-stop">
                    <Pause size={13} /> Stop
                  </button>
                ) : (
                  <button className="btn sm primary" disabled={!canRead || needsAdmin || targets.length === 0} onClick={() => void startMarking()} title={needsAdmin ? ADMIN_TIP : canRead ? undefined : 'Clicking in the game needs the desktop app.'} data-testid="assess-mark-start">
                    <Trash2 size={13} /> Mark in game
                  </button>
                )}
                <button className="btn sm" onClick={() => goTo('scan')} title="Open the Game Reader to read your characters and worn pieces first" data-testid="assess-open-reader">
                  <ScanLine size={13} /> Game Reader
                </button>
                {needsAdmin && !busy && <RestartAdminButton testId="assess-mark-admin" />}
                {!needsAdmin && mark.elevationBlocked && !busy && (
                  <button className="btn sm" onClick={() => void restartAsAdmin()} title="Needed when the game runs as administrator" data-testid="assess-mark-admin">
                    Restart as administrator
                  </button>
                )}
              </span>
            </div>
            {mark.message && (
              <div style={{ marginTop: 8 }}>
                <Callout kind={mark.status === 'finished' ? 'ok' : mark.status === 'paused' ? 'warn' : 'info'}>
                  <span className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                    <span style={{ flex: 1 }}>{mark.message}</span>
                    {!busy && (
                      <button className="btn sm ghost" onClick={() => mark.dismiss()} aria-label="Close this message (Esc)" title="Close (Esc)" data-testid="assess-mark-close">
                        <X size={13} />
                      </button>
                    )}
                  </span>
                </Callout>
              </div>
            )}
          </div>

          {sync && plan && (
            <div className="card" data-testid="assess-sync">
              <div className="row wrap" style={{ gap: 8 }}>
                <b>Saved pieces vs the game</b>
                <span className="small muted">From the last Mark in game sweep ({mark.reads.length} read{mark.complete ? ', the whole Storage list' : ''}).</span>
                <span className="row" style={{ gap: 8, marginLeft: 'auto' }}>
                  <button className="btn sm" disabled={sync.canUpdate === 0} onClick={applyUpdates} data-testid="assess-sync-update">
                    <RefreshCw size={13} /> Update {sync.canUpdate} upgraded
                  </button>
                  <button className="btn sm" disabled={sync.canAdd === 0} onClick={() => void applyAdds()} data-testid="assess-sync-add" title={mark.complete ? undefined : 'Only after a complete sweep'}>
                    Add {sync.canAdd} new
                  </button>
                </span>
              </div>
              <ul className="small muted" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                {sync.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="card" data-testid="assess-watch">
            <div className="row wrap" style={{ gap: 8 }}>
              <b>Keep upgrading?</b>
              <span className={`badge ${watch.status === 'running' ? 'ok' : watch.status === 'waiting-window' ? 'warn' : ''}`} data-testid="assess-watch-status">
                {watch.status === 'running' ? 'On' : watch.status === 'waiting-window' ? 'Waiting for the game' : 'Off'}
              </span>
              {watch.status === 'running' && watch.autoScan && <span className="small muted">scans by itself after each upgrade</span>}
              {!watching && <span className="small muted">Watches the game while you enhance a piece and says whether to keep going.</span>}
              <span className="row" style={{ gap: 8, marginLeft: 'auto' }}>
                {watch.status === 'running' && (
                  <button className="btn sm" onClick={() => void watch.scan()} data-testid="assess-watch-scan">
                    <ScanLine size={13} /> Scan
                  </button>
                )}
                {watching ? (
                  <button className="btn sm" onClick={() => void watch.stop()} data-testid="assess-watch-stop">
                    <Pause size={13} /> Stop
                  </button>
                ) : (
                  <button className="btn sm primary" disabled={!canRead} onClick={() => void startWatch()} title={canRead ? undefined : 'Reading the game needs the desktop app.'} data-testid="assess-watch-start">
                    <Eye size={13} /> Start
                  </button>
                )}
              </span>
            </div>
            {/* 5.0.136 comfy round 2: the long explanation and the toggles fold into Options while the watch is idle. */}
            <details data-testid="assess-watch-options" open={watching || !!watch.summary} style={{ marginTop: 8 }}>
              <summary className="small muted" style={{ cursor: 'pointer' }}>Options</summary>
              <p className="small muted">A small window on top of the game shows a piece's grade and whether it is still worth upgrading. Open a piece's Upgrade screen in the game: it scans by itself and again after each upgrade. If a scan fails (or for a piece on a character's Memory Fragments list), press Scan on the window. It only reads the screen; it never clicks.</p>
            <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
              <Toggle checked={watch.autoScan} onChange={(v) => watch.setAutoScan(v)} label="Scan automatically after each upgrade (you can also press Scan to check the current fragment)" testId="assess-watch-autoscan" />
              <Toggle checked={watch.autoUpdate} onChange={(v) => watch.setAutoUpdate(v)} label="Update the piece here after each upgrade (Ctrl+Z undoes it)" testId="assess-watch-auto" />
              <Toggle checked={watch.compact} onChange={(v) => watch.setCompact(v)} label="Compact (one line)" testId="assess-watch-compact" />
              <Toggle checked={watch.showRollRanges} onChange={(v) => watch.setShowRollRanges(v)} label="Show next-roll ranges beside each line" testId="assess-watch-rollranges" />
              <span className="small muted">Ctrl+Shift+U hides or shows it; drag it to move it (it stays inside the game window).</span>
              <button type="button" className="btn sm" data-testid="assess-watch-reset-pos" title="Reset the in-game overlay position" onClick={resetOverlayPosition}>Reset overlay position</button>
              {watch.hotkeyFailed && <span className="small" style={{ color: 'var(--warning)' }}>Another program already uses Ctrl+Shift+U, so the hotkey is off.</span>}
              {watch.hidden && <span className="small muted">Hidden (Ctrl+Shift+U to show).</span>}
              <RollOptions />
            </div>
            </details>
            {watch.summary && watch.status === 'stopped' && (
              <div className="small" style={{ marginTop: 8 }} data-testid="assess-watch-summary">
                Last session: {watch.summary}
              </div>
            )}
            <div>
              {watch.updated > 0 && <span className="small muted">{watch.updated} upgrade{watch.updated === 1 ? '' : 's'} recorded.</span>}
            </div>
            {watch.message && (
              <div style={{ marginTop: 8 }}>
                <Callout kind={watch.status === 'running' ? 'info' : watch.status === 'stopped' ? 'warn' : 'info'}>
                  {watch.message}
                  {watch.status === 'running' && watch.last && (
                    <span className="small">
                      {' '}
                      Now: {watch.last.title}: {watch.last.line}
                    </span>
                  )}
                </Callout>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
