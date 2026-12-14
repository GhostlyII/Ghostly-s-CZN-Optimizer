import { SectionTabs } from '../components/SectionTabs';
import { requireConsent } from '../helperConsent';
import { CheckSquare, Image as ImageIcon, Pause, Play, RotateCcw, ShieldAlert, Square } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { planScan, type ImportSummary } from '../../domain/io/importer';
import { equipmentChanges, planEquipment, type SlotOutcome } from '../../domain/ocr/equipPlan';
import { SLOT_IDS } from '../../domain/types';
import { useEquipScan } from '../../state/equipScan';
import { useScan, type ScannedPiece } from '../../state/scan';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { Avatar, Callout, InfoTip, Marquee, Modal, Seg, SetBadge, SlotBadge } from '../components/common';
import { ADMIN_TIP, RestartAdminButton, useNeedsAdmin } from '../components/AdminGate';
import { FragmentEditor } from '../components/FragmentEditor';
import { PageSubtitle } from '../components/PageSubtitle';
import { fmtStat, plural } from '../format';
import { HelpersHub, ReaderSafety, ScanProgress, tabLabel } from '../phase4/ReaderExtras';
import { saveScanMode, savedScanMode } from '../phase4/readerMeta';


function pieceState(p: ScannedPiece): { text: string; cls: string } {
  if (p.savedManually) return { text: 'saved', cls: 'info' };
  if (!p.draft) return { text: 'unreadable', cls: 'bad' };
  if (p.problems.length) return { text: 'check', cls: 'warn' };
  if (p.corrections.length) return { text: 'corrected', cls: 'info' };
  return { text: 'ok', cls: 'ok' };
}

export function ScanPage() {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const applyImportPlan = useApp((s) => s.applyImportPlan);
  const toast = useUi((s) => s.toast);
  const confirm = useUi((s) => s.confirm);
  const scan = useScan();
  const [filter, setFilter] = useState<'all' | 'check'>('all');
  const [picture, setPicture] = useState<ScannedPiece | null>(null);
  const [editing, setEditing] = useState<ScannedPiece | null>(null);
  const [identical, setIdentical] = useState<'skip' | 'add'>('skip');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const desktop = !!window.czno;
  const needsAdmin = useNeedsAdmin();
  /** "Click › for me" sends clicks, so it is greyed out without administrator; "Read as I click" stays available. */
  const autoNoAdmin = needsAdmin && scan.mode === 'auto';
  const busy = scan.status === 'running' || scan.status === 'waiting-window';
  const equipBusy = useEquipScan((s) => s.status === 'running' || s.status === 'waiting-window');
  const equipRead = useEquipScan((s) => s.characters.length);
  // GR1: two tabs; it opens on the Checker when only the Checker has results (or is running).
  const [tab, setTab] = useState<'storage' | 'check'>(() => ((equipRead > 0 || equipBusy) && !scan.pieces.length ? 'check' : 'storage'));
  // GR3: the last chosen mode comes back (this PC only). "Click › for me" still asks for consent at Start.
  useEffect(() => {
    const m = savedScanMode();
    if (m && m !== scan.mode && scan.status === 'idle' && !scan.pieces.length) scan.setMode(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // GR2: time since Start (wall clock, pauses included), ticking once a second while running.
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (busy && startedAt === null) setStartedAt(Date.now());
    if (scan.status === 'idle' && !scan.pieces.length && startedAt !== null) setStartedAt(null);
  }, [busy, scan.status, scan.pieces.length, startedAt]);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const needCheck = scan.pieces.filter((p) => !p.savedManually && (!p.draft || p.problems.length > 0));
  const plan = useMemo(() => {
    const included = scan.pieces.filter((p) => p.draft && !p.excluded && !p.savedManually);
    return included.length ? planScan(gd, account, included.map((p) => p.draft!), 'Game Reader') : null;
  }, [gd, account, scan.pieces]);
  const shown = filter === 'check' ? needCheck : scan.pieces;
  // The Check column only appears when a shown piece has a problem or a correction.
  const anyNotes = shown.some((p) => p.problems.length > 0 || p.corrections.length > 0);


  const chooseMode = async (mode: 'watch' | 'auto') => {
    // First use of each helper asks for consent once (ui/helperConsent.ts).
    if (mode === 'auto' && !(await requireConsent('readerAuto'))) return;
    scan.setMode(mode);
    saveScanMode(mode);
  };

  const startOver = async () => {
    if (scan.pieces.length && !(await confirm({ title: 'Start the scan over?', body: `The ${plural(scan.pieces.length, 'piece')} read so far (not imported yet) will be discarded. Your inventory is not touched.`, confirmLabel: 'Start over', danger: true }))) return;
    scan.restart();
    setSummary(null);
  };

  const doImport = async () => {
    if (!plan) return;
    try {
      const s = await applyImportPlan(plan, { mode: 'merge', identical, importEquipment: false });
      setSummary(s);
      toast(`Imported from the scan: ${s.added} added, ${s.skipped} skipped.`, 'success');
      scan.clear();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const restartAsAdmin = async () => {
    const ok = await confirm({
      title: 'Restart as administrator?',
      body: 'Windows only lets an app click into a game that runs as administrator if the app does too. Ghostly’s CZN Optimizer saves your data, closes, and Windows asks for permission to start it again as administrator. Your scan progress is kept.',
      confirmLabel: 'Restart',
    });
    if (!ok) return;
    await useApp.getState().flush();
    const res = await window.czno?.scan.restartAsAdmin();
    if (res && !res.ok) toast(res.error, 'error');
  };

  return (
    <div className="page" data-testid="page-scan">
      <div className="page-head">
        <div>
          <h1>Game Reader</h1>
          <PageSubtitle short="Reads your Memory Fragments from what the game shows on screen." more="Also reads who wears them, the way a screenshot would. It works offline: no internet connection, and it never touches the game's files, memory or network traffic. Nothing changes in Ghostly’s CZN Optimizer until you review the list and import it." />
        </div>
      </div>

      <SectionTabs<typeof tab> label="Game Reader tasks"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'storage', label: tabLabel('Storage scan', scan.status === 'finished' || scan.pieces.length > 0), title: 'Read every Memory Fragment in Storage' },
            { value: 'check', label: tabLabel('Checker', equipRead > 0), title: "Read each character's level, Affinity, partner and worn pieces" },
          ]}
          testId="reader-tabs"
      >

        {!desktop && <Callout kind="warn">The Game Reader needs the desktop app.</Callout>}

        <HelpersHub />
        <ReaderSafety />
        {tab === 'storage' && (<>
        <div className="section-head" data-testid="storage-scan-head">
          <h2 style={{ margin: '4px 0 2px' }}>Memory Fragment Storage scan</h2>
          <p className="small muted" style={{ margin: '0 0 10px' }}>
            Reads every Memory Fragment in <b>Storage</b>, one pop-up at a time, and adds them to your inventory. Storage does not show who wears a piece; the <b>Checker</b> tab reads that.
          </p>
        </div>

        <div className="grid cols-2">
          <div className="card stack">
            <h2 style={{ margin: 0 }}>1. Open the first fragment</h2>
            <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
              <li>Run the game in <b>Windowed or borderless</b> (16:9, e.g. 1600x900 or 1920x1080).</li>
              <li>Open <b>Storage → Memory Fragments</b> and click the fragment to start from, so its pop-up is open.</li>
              <li>Press <b>Start</b> here, then switch to the game (Alt+Tab or its taskbar button) within a minute.</li>
            </ol>
            <div className="row wrap">
              <span className="small" style={{ width: 70 }}>Mode</span>
              <Seg
                size="sm"
                value={scan.mode}
                onChange={(m) => void chooseMode(m)}
                options={[
                  { value: 'watch', label: 'Read as I click', title: 'You press › in the game; each new fragment is read. No input is sent to the game.' },
                  { value: 'auto', label: 'Click › for me', title: 'The app presses › for you and stops at the last fragment.' },
                ]}
                testId="scan-mode"
              />
              <InfoTip>
                <b>Read as I click</b>: press › in the game and wait for the count to go up. Going back with ‹ does not add pieces twice. Press Pause here when done.
                <br />
                <b>Click › for me</b>: the app clicks › about once a second and stops by itself at the last fragment. Touching the mouse or keyboard, or switching away from the game, pauses it.
              </InfoTip>
            </div>
            <div className={`small ${scan.mode === 'auto' ? 'warn-text' : 'muted'}`} data-testid="scan-mode-risk">
              {scan.mode === 'auto'
                ? 'Sends clicks on › to the game window, so keep your hands off the mouse and keyboard while it runs. Remembered on this PC.'
                : 'Sends no input to the game: you press › yourself. Remembered on this PC.'}
            </div>
          </div>

          <div className="card stack" data-testid="scan-status">
            <h2 style={{ margin: 0 }}>2. Scan</h2>
            <div className="row wrap">
              {busy ? (
                <button className="btn" onClick={() => scan.pause('Paused.')} data-testid="scan-pause">
                  <Pause size={14} /> Pause
                </button>
              ) : (
                <button className="btn primary" disabled={!desktop || scan.status === 'finished' || equipBusy || autoNoAdmin} title={autoNoAdmin ? ADMIN_TIP : undefined} onClick={() => void (async () => (await requireConsent(scan.mode === 'auto' ? 'readerAuto' : 'reader')) && scan.start(gd))()} data-testid="scan-start">
                  <Play size={14} /> {scan.pieces.length && scan.status !== 'finished' ? 'Resume' : 'Start'}
                </button>
              )}
              <button className="btn" disabled={busy || (!scan.pieces.length && scan.status === 'idle')} onClick={() => void startOver()} data-testid="scan-restart">
                <RotateCcw size={14} /> Start over
              </button>
            </div>
            <div className="small">
              <b>{plural(scan.pieces.length, 'piece')} read</b>
              {needCheck.length > 0 && <span className="warn-text"> · {needCheck.length} to check</span>}
              {scan.lastReadMs !== null && <span className="faint"> · last read {scan.lastReadMs} ms</span>}
              {scan.window?.title && <span className="faint"> · window: {scan.window.title}</span>}
            </div>
            {scan.message && <div className={`small ${scan.status === 'paused' ? 'warn-text' : 'muted'}`}>{scan.message}</div>}
            <ScanProgress pieces={scan.pieces} running={busy} elapsedMs={startedAt === null ? null : Date.now() - startedAt} mode={scan.mode} inventoryCount={account.inventory.length} done={scan.status === 'finished' || scan.status === 'paused'} client={scan.window?.client} />
            {autoNoAdmin && (
              <div className="row wrap small warn-text" style={{ gap: 8 }} data-testid="scan-admin-hint">
                “Click › for me” needs administrator. <RestartAdminButton testId="scan-restart-admin" />
              </div>
            )}
            {scan.elevationBlocked && !autoNoAdmin && (
              <Callout kind="warn" title="The game runs as administrator">
                Windows blocks clicks from normal apps into it. Use "Read as I click", or restart Ghostly’s CZN Optimizer as administrator (only needed for "Click › for me").
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn sm" onClick={() => void restartAsAdmin()}>
                    <ShieldAlert size={13} /> Restart as administrator
                  </button>
                </div>
              </Callout>
            )}
          </div>
        </div>

        {summary && (
          <div style={{ marginTop: 16 }}>
            <Callout kind="ok" title="Import finished">
              {summary.added} added, {summary.skipped} skipped. A safety copy of your data was saved before importing (Settings → Backups).
            </Callout>
          </div>
        )}

        {scan.pieces.length > 0 && (
          <div className="card" style={{ marginTop: 16 }} data-testid="scan-review">
            <div className="card-head">
              <h2>3. Review and import</h2>
              <span style={{ flex: 1 }} />
              <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>
                All {scan.pieces.length}
              </button>
              <button className={`chip ${filter === 'check' ? 'on' : ''}`} onClick={() => setFilter('check')}>
                To check {needCheck.length}
              </button>
            </div>
            <p className="small muted" style={{ marginTop: 0 }}>
              The app checks whether each number is a possible roll. Pieces marked <span className="badge warn">check</span> are left out until you tick them or fix them in the editor; <span className="badge info">corrected</span> means a misread digit was repaired
              because only one value fits.
            </p>
            <div className="scroll-table" data-testid="scan-review-list">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Import</th>
                    <th>Status</th>
                    <th>Slot</th>
                    <th>Set</th>
                    <th>Main</th>
                    <th>Sub-stats</th>
                    {anyNotes && (
                      <th>
                        Check <InfoTip>Why a piece needs checking, or which misread digit was repaired. Empty when everything read cleanly.</InfoTip>
                      </th>
                    )}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(-1000).map((p) => {
                    const st = pieceState(p);
                    const d = p.draft;
                    return (
                      <tr key={p.n} data-testid="scan-row">
                        <td className="faint">{p.n}</td>
                        <td>
                          <button className="btn ghost sm icon" disabled={!d || p.savedManually} onClick={() => scan.toggleExcluded(p.n)} title={p.excluded ? 'Not imported (click to include)' : 'Imported (click to leave out)'}>
                            {!p.excluded && d ? <CheckSquare size={16} /> : <Square size={16} />}
                          </button>
                        </td>
                        <td>
                          <span className={`badge ${st.cls}`}>{st.text}</span>
                        </td>
                        <td>{d && <SlotBadge slot={d.slot} showName={false} />}</td>
                        <td>{d && <SetBadge setId={d.setId} />}</td>
                        <td className="nowrap">{d && `${gd.statById[d.mainStat.stat]?.label} ${fmtStat(gd, d.mainStat.stat, d.mainStat.value)} +${d.level}`}</td>
                        <td className="small muted">{d?.substats.map((s) => `${gd.statById[s.stat]?.label} ${fmtStat(gd, s.stat, s.value)}${s.rolls && s.rolls > 1 ? ` +${s.rolls - 1}` : ''}`).join(' · ')}</td>
                        {anyNotes && (
                        <td className="small">
                          {p.problems.map((x) => (
                            <div key={x} className="warn-text">
                              {x}
                            </div>
                          ))}
                          {p.corrections.map((x) => (
                            <div key={x} className="faint">
                              {x}
                            </div>
                          ))}
                        </td>
                        )}
                        <td className="nowrap">
                          {p.snapshot && (
                            <button className="btn ghost sm icon" onClick={() => setPicture(p)} title="Show what was on screen">
                              <ImageIcon size={15} />
                            </button>
                          )}
                          {!p.savedManually && (p.problems.length > 0 || !d) && (
                            <button className="btn sm" onClick={() => setEditing(p)}>
                              Fix…
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="stack" style={{ marginTop: 12 }}>
              {plan && (
                <div className="small">
                  {plural(plan.counts.new, 'new piece')}, {plural(plan.counts.identical, 'piece')} with the same stats as one you already have
                  {plan.counts.invalid ? `, ${plan.counts.invalid} invalid` : ''}.
                </div>
              )}
              {plan && plan.counts.identical > 0 && (
                <div className="row wrap">
                  <span className="small" style={{ width: 120 }}>Same stats</span>
                  <Seg
                    size="sm"
                    value={identical}
                    onChange={setIdentical}
                    options={[
                      { value: 'skip', label: 'Skip (already imported)' },
                      { value: 'add', label: 'Add as separate pieces' },
                    ]}
                  />
                </div>
              )}
              <div className="row">
                <button className="btn primary" disabled={busy || !plan || plan.counts.new + (identical === 'add' ? plan.counts.identical : 0) === 0} onClick={() => void doImport()} data-testid="scan-import">
                  Import {plan ? plural(plan.counts.new + (identical === 'add' ? plan.counts.identical : 0), 'piece') : ''}
                </button>
                <span className="small faint">Scanned pieces are added as unequipped. A safety copy of your data is saved first.</span>
              </div>
            </div>
          </div>
        )}

        </>)}

        {tab === 'check' && <EquipmentPass ensureAck={() => requireConsent('checker')} />}

      </SectionTabs>
      {picture?.snapshot && (
        <Modal title={`Piece #${picture.n} as it was on screen`} size="wide" onClose={() => setPicture(null)}>
          <img src={picture.snapshot} alt={`Fragment pop-up #${picture.n}`} style={{ width: '100%', borderRadius: 8 }} />
        </Modal>
      )}
      {editing && (
        <FragmentEditor
          draft={{ ...(editing.draft ?? {}), uncertain: editing.problems }}
          onClose={() => setEditing(null)}
          onSaved={() => {
            scan.markSavedManually(editing.n);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

const OUTCOME: Record<SlotOutcome['kind'], { text: string; cls: string }> = {
  match: { text: 'equip', cls: 'ok' },
  new: { text: 'new piece', cls: 'info' },
  empty: { text: 'empty', cls: '' },
  unreadable: { text: 'check', cls: 'warn' },
};

function EquipmentPass(props: { ensureAck(): Promise<boolean> }) {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const applyEquipmentScan = useApp((s) => s.applyEquipmentScan);
  const toast = useUi((s) => s.toast);
  const confirm = useUi((s) => s.confirm);
  const pass = useEquipScan();
  const passNoAdmin = useNeedsAdmin();
  const storageBusy = useScan((s) => s.status === 'running' || s.status === 'waiting-window');
  const busy = pass.status === 'running' || pass.status === 'waiting-window';
  const plans = useMemo(() => planEquipment(gd, inventory, pass.characters), [gd, inventory, pass.characters]);
  const charStates = useApp((s) => s.account.characters);
  // Affinity read in game that differs from what the app has for that character.
  const affinityNew = useMemo(() => {
    const m = new Map<string, { atk: number; def: number; hp: number }>();
    for (const c of pass.characters) {
      if (!c.affinity || !gd.characterById[c.characterId]) continue;
      const cur = charStates[c.characterId]?.affection ?? { atk: 0, def: 0, hp: 0 };
      if (cur.atk !== c.affinity.atk || cur.def !== c.affinity.def || cur.hp !== c.affinity.hp) m.set(c.characterId, c.affinity);
    }
    return m;
  }, [gd, pass.characters, charStates]);
  // Partner read in game that differs from the app (who, or that copy's level, Promotion or Ego).
  const appPartners = useApp((s) => s.account.partners);
  const partnerNew = useMemo(() => {
    const m = new Map<string, NonNullable<(typeof pass.characters)[number]['partner']> | null>();
    for (const c of pass.characters) {
      if (c.partner === undefined || !gd.characterById[c.characterId]) continue;
      const cur = appPartners.find((p) => p.id === charStates[c.characterId]?.partnerInstanceId) ?? null;
      if (c.partner === null) {
        if (cur) m.set(c.characterId, null);
        continue;
      }
      const differs = !cur || cur.partnerId !== c.partner.partnerId || (c.partner.level !== null && cur.level !== c.partner.level) || (c.partner.promotion !== null && cur.ascend !== c.partner.promotion) || (c.partner.ego !== null && cur.limitBreak !== c.partner.ego);
      if (differs) m.set(c.characterId, c.partner);
    }
    return m;
  }, [gd, pass.characters, charStates, appPartners]);
  // Ego Manifestation level read in game (gold stars) that differs from the app.
  const egoNew = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of pass.characters) {
      if (c.ego === undefined || c.ego === null || !gd.characterById[c.characterId]) continue;
      if ((charStates[c.characterId]?.ego ?? 0) !== c.ego) m.set(c.characterId, c.ego);
    }
    return m;
  }, [gd, pass.characters, charStates]);
  const changeCount = (p: (typeof plans)[number]) => p.changes + (affinityNew.has(p.characterId) ? 1 : 0) + (partnerNew.has(p.characterId) ? 1 : 0) + (egoNew.has(p.characterId) ? 1 : 0);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const selected = chosen ?? new Set(plans.filter((p) => (p.complete && p.changes > 0) || affinityNew.has(p.characterId) || partnerNew.has(p.characterId) || egoNew.has(p.characterId)).map((p) => p.characterId));
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };

  const start = async () => {
    if (!(await props.ensureAck())) return;
    setChosen(null);
    await pass.start(gd);
  };

  const apply = async () => {
    const { added, assignments } = equipmentChanges(plans, selected);
    const affinity = Object.fromEntries([...affinityNew].filter(([cid]) => selected.has(cid)));
    const partners = Object.fromEntries([...partnerNew].filter(([cid]) => selected.has(cid)));
    const egos = Object.fromEntries([...egoNew].filter(([cid]) => selected.has(cid)));
    const ids = new Set([...Object.keys(assignments), ...Object.keys(affinity), ...Object.keys(partners), ...Object.keys(egos)]);
    const n = ids.size;
    if (!n) return;
    const nAff = Object.keys(affinity).length;
    const ok = await confirm({
      title: 'Update these characters in Ghostly’s CZN Optimizer?',
      body: `This changes Ghostly’s CZN Optimizer only, not the game. ${plural(n, 'character')} will wear exactly what the game showed${added.length ? `, and ${plural(added.length, 'piece')} that ${added.length === 1 ? 'is' : 'are'} not in your inventory yet will be added` : ''}. Pieces worn by someone else in the app move to the character who wears them in game. Slots that could not be read are left as they are.${nAff ? ` ${plural(nAff, 'character')} also get${nAff === 1 ? 's' : ''} the Affinity bonus the game showed.` : ''}${Object.keys(partners).length ? ` ${plural(Object.keys(partners).length, 'character')} get${Object.keys(partners).length === 1 ? 's' : ''} the partner the game showed (level, Promotion and Ego Manifestation as read).` : ''}${Object.keys(egos).length ? ` ${plural(Object.keys(egos).length, 'character')} get${Object.keys(egos).length === 1 ? 's' : ''} the Ego Manifestation level the game showed (counted from the gold stars).` : ''}\n\nA backup is made first. Ctrl+Z undoes the equipment change; the Affinity values can be edited on each character page.`,
      confirmLabel: 'Update characters',
    });
    if (!ok) return;
    const levels = Object.fromEntries(pass.characters.filter((c) => c.level && ids.has(c.characterId)).map((c) => [c.characterId, c.level!]));
    await applyEquipmentScan(added, assignments, levels, affinity, partners, egos);
    toast(`Updated ${plural(n, 'character')} in Ghostly’s CZN Optimizer.`, 'success');
    setChosen(new Set());
  };

  const restartAsAdmin = async () => {
    await useApp.getState().flush();
    const res = await window.czno?.scan.restartAsAdmin();
    if (res && !res.ok) toast(res.error, 'error');
  };

  // GR5: what the app has in each slot now, to show beside what the game showed.
  const wornNow = useMemo(() => {
    const m = new Map<string, (typeof inventory)[number]>();
    for (const f of inventory) if (f.equippedBy) m.set(`${f.equippedBy}|${f.slot}`, f);
    return m;
  }, [inventory]);
  const nowText = (cid: string, slot: string) => {
    const f = wornNow.get(`${cid}|${slot}`);
    return f ? `${gd.setById[f.setId]?.name ?? f.setId} +${f.level}` : 'nothing';
  };
  const validIds = plans.filter((p) => changeCount(p) > 0 && (p.complete || p.changes === 0)).map((p) => p.characterId);
  const selectedCount = [...selected].filter((id) => { const p = plans.find((x) => x.characterId === id); return p && changeCount(p) > 0; }).length;
  const pieceSet = (o: SlotOutcome): { setId: string; level: number } | null => {
    if (o.kind === 'match') {
      const f = inventory.find((x) => x.id === o.fragmentId);
      return f ? { setId: f.setId, level: f.level } : null;
    }
    if (o.kind === 'new') return { setId: o.fragment.setId, level: o.fragment.level };
    return null;
  };

  const pieceText = (o: SlotOutcome) => {
    if (o.kind === 'match') {
      const f = inventory.find((x) => x.id === o.fragmentId);
      return f ? `${gd.setById[f.setId]?.name ?? f.setId} +${f.level}${o.already ? ' (already)' : o.movedFrom ? ` (from ${gd.characterById[o.movedFrom]?.name ?? o.movedFrom})` : ''}` : '';
    }
    if (o.kind === 'new') return `${gd.setById[o.fragment.setId]?.name ?? o.fragment.setId} +${o.fragment.level}`;
    if (o.kind === 'empty') return o.unequips ? 'unequip' : '';
    return o.problems[0] ?? '';
  };

  return (
    <div className="card" style={{ marginTop: 16 }} data-testid="equip-pass">
      <div className="card-head">
        <h2>Checker</h2>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Checks each character's <b>level</b>, <b>Affinity</b>, <b>partner</b> and <b>equipped Memory Fragments</b>, so the app matches the game and the optimizer knows which pieces are in use. In the game, open <b>Combatants</b>, click the <b>first character</b>, then press Start and switch to the game. The app clicks
        through the characters by itself (the Stats, Partners and Memory Fragments tabs, filled slots, back, next portrait) and stops at the end of the list. Run it after the storage scan, or on its own: worn pieces that are not in your inventory are added. <b>Only Legendary pieces are read</b>; a Rare or lower piece is listed as skipped, so add it by hand.
      </p>
      <div className="row wrap">
        {busy ? (
          <button className="btn" onClick={() => pass.pause('Paused.')} data-testid="equip-pause">
            <Pause size={14} /> Pause
          </button>
        ) : (
          <button className="btn primary" disabled={!window.czno || storageBusy || passNoAdmin} title={passNoAdmin ? ADMIN_TIP : undefined} onClick={() => void start()} data-testid="equip-start">
            <Play size={14} /> {pass.characters.length && pass.status === 'paused' ? 'Resume' : 'Start'}
          </button>
        )}
        <button className="btn" disabled={busy || !pass.characters.length} onClick={() => pass.clear()}>
          <RotateCcw size={14} /> Start over
        </button>
        <span className="small">
          <b>{plural(pass.characters.length, 'character')} read</b>
        </span>
      </div>
      {pass.message && pass.mode === 'pass' && <div className={`small ${pass.status === 'paused' ? 'warn-text' : 'muted'}`} style={{ marginTop: 6 }}>{pass.message}</div>}
      {pass.failShot && pass.status === 'paused' && (
        <details style={{ marginTop: 6 }} data-testid="equip-failshot">
          <summary className="small" style={{ cursor: 'pointer' }}>
            What the scan saw when it stopped
          </summary>
          <img src={pass.failShot} alt="Game screen when the scan stopped" style={{ width: '100%', maxWidth: 900, borderRadius: 8, marginTop: 6 }} />
        </details>
      )}
      {passNoAdmin && (
        <div className="row wrap small warn-text" style={{ gap: 8, marginTop: 6 }} data-testid="equip-admin-hint">
          Reading characters clicks into the game, which needs administrator. <RestartAdminButton testId="equip-restart-admin-btn" />
        </div>
      )}
      {pass.elevationBlocked && !passNoAdmin && (
        <div style={{ marginTop: 8 }}>
          <Callout kind="warn" title="The game runs as administrator">
            Windows blocks clicks from normal apps into it.
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn sm" onClick={() => void restartAsAdmin()}>
                <ShieldAlert size={13} /> Restart as administrator
              </button>
            </div>
          </Callout>
        </div>
      )}
      {plans.length > 0 && (
        <>
          <div className="scroll-table" style={{ marginTop: 10 }} data-testid="equip-review">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Apply</th>
                  <th>Character</th>
                  <th>Level</th>
                  <th>
                    Affinity <InfoTip>The Affinity level on the Stats tab's heart and its ATK / DEF / HP bonus from the game's table. Orange: differs from the app; updating the character uses the game's numbers.</InfoTip>
                  </th>
                  <th>
                    Ego <InfoTip>The character's Ego Manifestation level, counted from the gold stars on the game's Ego Manifestation tab. Orange: differs from the app; updating the character uses the game's level. A dash means it could not be read.</InfoTip>
                  </th>
                  <th>
                    Partner <InfoTip>From the Partners tab: name, level, Promotion and Ego Manifestation (the passive's Lv minus 1). Orange: differs from the app; updating equips that partner with these values.</InfoTip>
                  </th>
                  {SLOT_IDS.map((s) => (
                    <th key={s}>
                      <SlotBadge slot={s} showName={false} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => {
                  const c = pass.characters.find((x) => x.characterId === p.characterId)!;
                  const def = gd.characterById[p.characterId];
                  return (
                    <tr key={p.characterId} data-testid="equip-row">
                      <td>
                        <button className="btn ghost sm icon" disabled={changeCount(p) === 0} onClick={() => toggle(p.characterId)} title={changeCount(p) === 0 ? 'Already matches the app' : undefined}>
                          {selected.has(p.characterId) && changeCount(p) > 0 ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </td>
                      <td className="nowrap">
                        <span className="row" style={{ gap: 6 }}>
                          {def && <Avatar character={def} size={22} />}
                          {def?.name ?? c.name}
                        </span>
                      </td>
                      <td className="small nowrap muted">
                        {c.level ? `Lv. ${c.level}` : '?'}
                      </td>
                      <td className="small nowrap" data-testid="affinity-cell">
                        {c.affinity ? (
                          <span className={affinityNew.has(p.characterId) ? 'warn-text' : 'muted'} title={affinityNew.has(p.characterId) ? `The app has ATK +${charStates[p.characterId]?.affection?.atk ?? 0} / DEF +${charStates[p.characterId]?.affection?.def ?? 0} / HP +${charStates[p.characterId]?.affection?.hp ?? 0}; updating uses the game's values.` : 'Same as in the app'}>
                            +{c.affinity.atk} / +{c.affinity.def} / +{c.affinity.hp}
                          </span>
                        ) : (
                          <span className="faint">-</span>
                        )}
                      </td>
                      <td className="small nowrap" data-testid="ego-cell">
                        {c.ego === undefined || c.ego === null ? (
                          <span className="faint">-</span>
                        ) : (
                          <span className={egoNew.has(p.characterId) ? 'warn-text' : 'muted'} title={egoNew.has(p.characterId) ? `The app has E${charStates[p.characterId]?.ego ?? 0}; updating uses the game's level.` : 'Same as in the app'}>
                            E{c.ego}
                          </span>
                        )}
                      </td>
                      <td className="small nowrap" data-testid="partner-cell">
                        {c.partner === undefined ? (
                          <span className="faint">-</span>
                        ) : (
                          <span className={partnerNew.has(p.characterId) ? 'warn-text' : 'muted'} title={partnerNew.has(p.characterId) ? 'Differs from the app; updating uses what the game showed.' : 'Same as in the app'}>
                            {c.partner === null ? 'none' : `${gd.partnerById[c.partner.partnerId]?.name ?? c.partner.partnerId} Lv ${c.partner.level ?? '?'} · P${c.partner.promotion ?? '?'} · E${c.partner.ego ?? '?'}`}
                          </span>
                        )}
                      </td>
                      {SLOT_IDS.map((s) => {
                        const o = p.slots[s];
                        const st = OUTCOME[o.kind];
                        const kept = o.kind === 'match' && o.already;
                        return (
                          <td key={s} className="small" title={kept ? pieceText(o) : `In the app now: ${nowText(p.characterId, s)}. In the game: ${o.kind === 'empty' ? 'nothing' : pieceText(o)}.`} data-testid="equip-slot-cell">
                            {(o.kind !== 'empty' || o.unequips) && <span className={`badge ${kept ? '' : st.cls}`}>{kept ? 'kept' : o.kind === 'empty' ? 'unequip' : st.text}</span>}
                            {(() => {
                              const ps = pieceSet(o);
                              if (ps) return (
                                <div className="row equip-cell-set" style={{ gap: 4 }}>
                                  <SetBadge setId={ps.setId} showName={false} />
                                  <span className="muted">+{ps.level}</span>
                                  {o.kind === 'match' && o.movedFrom && !o.already && <span className="faint">from {gd.characterById[o.movedFrom]?.name ?? o.movedFrom}</span>}
                                </div>
                              );
                              return o.kind === 'unreadable' ? <div style={{ maxWidth: 150 }}><Marquee className="muted">{pieceText(o)}</Marquee></div> : null;
                            })()}
                            {!kept && (o.kind === 'match' || o.kind === 'new' || (o.kind === 'empty' && o.unequips)) && <div className="tiny faint" data-testid="equip-was">was: {nowText(p.characterId, s)}</div>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn primary" disabled={busy || selectedCount === 0} onClick={() => void apply()} data-testid="equip-apply">
              Update {plural(selectedCount, 'character')}
            </button>
            <button className="btn sm" disabled={busy || !validIds.length} onClick={() => setChosen(new Set(validIds))} data-testid="equip-select-valid" title="Tick every character whose slots all read cleanly and that differs from the app">
              Select all valid ({validIds.length})
            </button>
            {selectedCount === 0 && (
              <span className="small warn-text" data-testid="equip-why-disabled">
                {busy ? 'Update waits until the Checker stops.' : validIds.length ? '0 selected: tick a character or press Select all valid.' : 'Nothing to update: every character read matches the app.'}
              </span>
            )}
            <span className="small faint">Characters with a slot marked "check" are not ticked; ticking one applies its readable slots and leaves the rest as they are.</span>
          </div>
        </>
      )}
    </div>
  );
}