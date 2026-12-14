import {
  ArrowLeftRight,
  Boxes,
  ClipboardCheck,
  Calculator,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Coffee,
  Database,
  FileInput,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Network,
  Pin,
  PinOff,
  RefreshCw,
  ShieldAlert,
  ScanLine,
  ScrollText,
  Settings as SettingsIcon, GraduationCap, Save, Undo2, Redo2, ZoomIn, RotateCcw, History,
  UserRound,
  Users,
  Swords,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../state/store';
import { useScan } from '../state/scan';
import { useEquipScan } from '../state/equipScan';
import { useUi, type PageId } from '../state/ui';
import { Avatar, Callout, Modal } from './components/common';
import { fmtAgo, fmtDate, plural } from './format';
import { backupHoldsText } from './laneBBackupPreview';
import { TeamsPage } from './pages/TeamsPage';
import { CharacterPage } from './pages/CharacterPage';
import { CharactersPage } from './pages/CharactersPage';
import { ComparePage } from './pages/ComparePage';
import { DashboardPage } from './pages/DashboardPage';
import { DataPage } from './pages/DataPage';
import { ImportPage } from './pages/ImportPage';
import { InventoryPage } from './pages/InventoryPage';
import { AssessmentPage } from './pages/AssessmentPage';
import { RelicsPage } from './pages/RelicsPage';
import { overlayWasOn, useUpgradeWatch } from '../state/upgradeWatch';
import { OptimizerPage } from './pages/OptimizerPage';
import { PartnersPage } from './pages/PartnersPage';
import { ScanPage } from './pages/ScanPage';
import { SettingsPage } from './pages/SettingsPage';
import { openProfile, ProfilesPage, useProfiles } from './pages/ProfilesPage';
import { lastProfile } from './phase4/profileMeta';
import { choosePortrait, restorePortrait } from './components/PortraitPicker';
import { AdjustImageDialog } from './components/AdjustImageDialog';
import { readShowcaseArt } from './components/ShowcaseDialog';
import { setActiveProfileCharacterPicture } from '../state/profilesStore';
import { runSmokeTest } from './smoke';
import { stepZoom, takeZoomPending } from './zoom';
import { readPref, resetCurrentPage, writePref } from './pagePrefs';
import { matches, pageForEvent, registerPageKeys } from './keybinds';
import { openSettingsTab } from './settingsNav';
import { noteRecentCharacter, readRecentCharacters } from './recentChars';
import { AppBackground } from './components/Appearance';
import { ResumeGuidedEquip } from './components/GuidedEquip';
import { CrashGuard, CrashTestTrigger } from './components/CrashGuard';
import { armCrashTest, reportFailedAction } from './crash';
import { OptimizerClient } from '../domain/optimizer/client';
import { ChangelogModal } from './components/ChangelogModal';
import { CHANGELOG, compareVersions, displayVersion, entriesSince, startupEntries, useChangelog, writeSeenVersion } from './changelog';
import { checkForUpdatesNow, currentChannel, runLaunchUpdateCheck, updateLabel, updatesReachable, useUpdates } from './updates';
import { readTourDone, readTourPending, shouldAutoStartTour, useTour } from './tour';
import { FEEDBACK_URL, KOFI_URL, openLink } from './links';
import { TutorialTour } from './components/TutorialTour';
import { NudgeCard } from './components/NudgeCard';
import { startNudges } from './nudges';

interface NavDef {
  id: PageId;
  label: string;
  icon: ReactNode;
  group: string;
  key: string;
  /** R3+R4: still reachable by Alt+key, quick search and links, but shown as a tab of another page instead of a sidebar row. */
  hidden?: boolean;
}

const NAV: NavDef[] = [
  { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={17} />, group: 'Overview', key: '1' },
  { id: 'characters', label: 'Characters', icon: <Users size={17} />, group: 'Gear', key: '2' },
  { id: 'partners', label: 'Partners', icon: <HeartHandshake size={17} />, group: 'Gear', key: 'p' },
  { id: 'inventory', label: 'Inventory', icon: <Boxes size={17} />, group: 'Gear', key: '3' },
  { id: 'assessment', label: 'Fragment Analysis', icon: <ClipboardCheck size={17} />, group: 'Gear', key: 'a', hidden: true },
  { id: 'relics', label: 'Relics', icon: <Swords size={17} />, group: 'Gear', key: 'e' },
  { id: 'optimizer', label: 'Optimizer', icon: <Calculator size={17} />, group: 'Build', key: '4' },
  { id: 'compare', label: 'Compare builds', icon: <ArrowLeftRight size={17} />, group: 'Build', key: '5', hidden: true },
  { id: 'account', label: 'Teams', icon: <Network size={17} />, group: 'Build', key: '6' },
  { id: 'import', label: 'Import / Export', icon: <FileInput size={17} />, group: 'Data', key: '8' },
  { id: 'settings', label: 'Settings', icon: <SettingsIcon size={17} />, group: 'Data', key: '0' },
  // Calmer sidebar (5.0.135): pages most players rarely need sit in a "More" group, folded until opened (or while one of them is open).
  { id: 'scan', label: 'Game Reader', icon: <ScanLine size={17} />, group: 'More', key: 's' },
  { id: 'data', label: 'Game data', icon: <Database size={17} />, group: 'More', key: '9' },
  { id: 'profiles', label: 'Profiles', icon: <UserRound size={17} />, group: 'More', key: '7' },
];
const MORE_GROUP = 'More';
const MORE_OPEN_KEY = 'czno.nav.moreOpen';
registerPageKeys(NAV.map((n) => ({ id: n.id, label: n.label, key: n.key })));

function BrandMark() {
  // Six segments = six Memory Fragment slots.
  const segs = Array.from({ length: 6 }, (_, i) => {
    const a0 = ((i * 60 - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * 60 - 90) * Math.PI) / 180;
    const r = 14;
    const r2 = 6.5;
    const p = (a: number, rr: number) => `${16 + rr * Math.cos(a)},${16 + rr * Math.sin(a)}`;
    return <polygon key={i} points={`${p(a0 + 0.06, r2)} ${p(a0 + 0.06, r)} ${p(a1 - 0.06, r)} ${p(a1 - 0.06, r2)}`} fill={i % 2 ? 'var(--accent)' : 'var(--info)'} opacity={0.55 + i * 0.07} />;
  });
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden>
      {segs}
      <circle cx="16" cy="16" r="4.2" fill="var(--text)" />
    </svg>
  );
}

/** Sidebar, Alt+key and quick search: the Optimizer opens on its character picker, other pages as they were. */
function openPage(go: (page: PageId, opts?: { characterId?: string | null }) => void, id: PageId) {
  if (id === 'optimizer') go(id, { characterId: null });
  else go(id);
}

/** the owner's feedback form (2026-11-28). The desktop app opens it in the browser; forms.gle is on the desktop link allowlist. */
export { FEEDBACK_URL };
function openFeedback() {
  openLink(FEEDBACK_URL);
}

/** R3+R4: Inventory | Assessment and Optimizer | Compare builds are tabs of one page each; the page ids, links and Alt keys are unchanged. */
const TAB_GROUPS: { id: string; tabs: { page: PageId; label: string }[] }[] = [
  { id: 'inventory', tabs: [{ page: 'inventory', label: 'Inventory' }, { page: 'assessment', label: 'Fragment Analysis' }] },
  { id: 'optimizer', tabs: [{ page: 'optimizer', label: 'Optimizer' }, { page: 'compare', label: 'Compare builds' }] },
];
export function tabGroupOf(page: PageId) {
  return TAB_GROUPS.find((g) => g.tabs.some((t) => t.page === page));
}

function PageTabs() {
  const page = useUi((s) => s.page);
  const go = useUi((s) => s.go);
  const hasCompare = useUi((s) => !!s.compare);
  const watching = useUpgradeWatch((w) => w.status === 'running' || w.status === 'waiting-window');
  const group = tabGroupOf(page);
  if (!group) return null;
  // Compare builds is a tab only while there is something to compare (or it is the open page).
  const tabs = group.tabs.filter((t) => t.page !== 'compare' || hasCompare || page === 'compare');
  if (tabs.length < 2) return null;
  return (
    <nav className="section-nav" aria-label={group.id === 'inventory' ? 'Inventory pages' : 'Build pages'} data-testid={`tabs-${group.id}`}>
      {tabs.map((t) => (
        <button key={t.page} type="button" aria-current={page === t.page ? 'page' : undefined} className={page === t.page ? 'on' : ''} data-testid={`tab-${t.page}`} onClick={() => go(t.page)}>
          {t.label}
          {t.page === 'assessment' && watching && <span className="nav-live-dot" title="Keep upgrading? is watching the game" data-testid="tab-watch-dot" />}
        </button>
      ))}
    </nav>
  );
}

function Page() {
  const page = useUi((s) => s.page);
  return <PageBody page={page} />;
}

function PageBody({ page }: { page: PageId }) {
  switch (page) {
    case 'dashboard':
      return <DashboardPage />;
    case 'characters':
      return <CharactersPage />;
    case 'character':
      return <CharacterPage />;
    case 'inventory':
      return <InventoryPage navigation={<PageTabs />} />;
    case 'assessment':
      return <AssessmentPage navigation={<PageTabs />} />;
    case 'relics':
      return <RelicsPage />;
    case 'partners':
      return <PartnersPage />;
    case 'optimizer':
      return <OptimizerPage navigation={<PageTabs />} />;
    case 'account':
      return <TeamsPage />;
    case 'compare':
      return <ComparePage navigation={<PageTabs />} />;
    case 'import':
      return <ImportPage />;
    case 'scan':
      return <ScanPage />;
    case 'data':
      return <DataPage />;
    case 'settings':
      return <SettingsPage />;
    case 'profiles':
      return <ProfilesPage />;
  }
}

/**
 * The version in the corner. Betas show "Beta 1.0.0 (2026-12-03 15:30)" (the name is in Settings > About, to keep the
 * bar short); releases show "Release 1.0 - Dahlia". Where updates work it is a plain-looking button that checks for updates.
 */
function VersionLabel() {
  useApp((s) => s.appInfo);
  useUpdates((s) => s.phase);
  const text = displayVersion(__APP_VERSION__, /-beta\./.test(__APP_VERSION__) ? '' : __RELEASE_NAME__);
  if (!updatesReachable()) return <span data-testid="version-label" title={__APP_VERSION__}>{text}</span>;
  return (
    <button className="version-link" onClick={checkForUpdatesNow} title="Check for updates" data-testid="version-label">
      {text}
    </button>
  );
}

/** The sidebar entry: runs a check and opens Settings > About. A dot and "Update X available" appear once a newer version is known. */
function UpdateNavItem() {
  const phase = useUpdates((s) => s.phase);
  const info = useUpdates((s) => s.info);
  useApp((s) => s.appInfo);
  if (!updatesReachable()) return null;
  const known = phase === 'update' && info;
  const label = known ? updateLabel(info.version) : phase === 'checking' ? 'Checking...' : 'Check for updates';
  return (
    <button className={`nav-item has-dot ${known ? 'update-known' : ''}`} onClick={checkForUpdatesNow} title={known ? label : 'Check for updates'} data-testid="nav-check-updates">
      <RefreshCw size={17} />
      <span>{label}</span>
      {known && <i className="update-dot" data-testid="update-dot" aria-hidden />}
    </button>
  );
}

function StatusBar() {
  const save = useApp((s) => s.save);
  const count = useApp((s) => s.account.inventory.length);
  const gd = useApp((s) => s.gd);
  const adapter = useApp((s) => s.adapter);
  const blocked = useApp((s) => s.persistenceBlocked);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 15000);
    return () => clearInterval(t);
  }, []);
  const openBackups = () => openSettingsTab('backups');
  // Every autosave shows a spinner and 'Saving…' for at least about 0.6 s, so a fast save is still visible (the owner, 2026-11-27).
  const working = save.state === 'pending' || save.state === 'saving';
  const [hold, setHold] = useState(false);
  const busySince = useRef(0);
  useEffect(() => {
    if (working) { if (!busySince.current) busySince.current = Date.now(); setHold(true); return; }
    if (!busySince.current) return;
    const left = Math.max(0, 600 - (Date.now() - busySince.current));
    const t = setTimeout(() => { busySince.current = 0; setHold(false); }, left);
    return () => clearTimeout(t);
  }, [working, save.at]);
  const busy = working || hold;
  const dot = blocked || save.state === 'error' ? 'bad' : busy ? 'busy' : 'ok';
  const text = blocked
    ? 'Not saving (load error)'
    : save.state === 'error'
      ? `Save failed: ${save.error}`
      : busy
        ? 'Saving…'
        : save.at
          ? `Saved ${fmtAgo(save.at)}`
          : 'Nothing to save yet';
  return (
    <footer className="statusbar" data-testid="statusbar">
      <span
        title={`${adapter ? `Storage: ${adapter.location || adapter.kind}. ` : ''}Click to open Settings > Backups`}
        data-testid="save-status"
        role="button"
        tabIndex={0}
        style={{ cursor: 'pointer' }}
        onClick={openBackups}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') openBackups();
        }}
      >
        {busy && !blocked && save.state !== 'error' ? <span className="save-spinner" aria-hidden data-testid="save-spinner" /> : <span className={`status-dot ${dot}`} />}
        {text}
      </span>
      <span>{plural(count, 'fragment')}</span>
      <ProfileName />
      <span className="spacer" />
      <span title={gd.meta.gameState}>
        Game version {gd.meta.dataVersion}
        {gd.override.active ? ' + override' : ''}
      </span>
      <VersionLabel />
    </footer>
  );
}

function ConfirmHost() {
  const req = useUi((s) => s.confirmReq);
  const [typed, setTyped] = useState('');
  useEffect(() => setTyped(''), [req]);
  // A timed confirm ("Keep this zoom?") counts down live: {s} in the body is the seconds left.
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!req?.timeoutMs) return;
    const end = Date.now() + req.timeoutMs;
    setLeft(Math.ceil(req.timeoutMs / 1000));
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 250);
    return () => clearInterval(t);
  }, [req]);
  if (!req) return null;
  const locked = !!req.typeToConfirm && typed !== req.typeToConfirm;
  return (
    <Modal
      title={req.title}
      size="narrow"
      onClose={() => req.resolve(false)}
      footer={
        <>
          {req.swap && <span style={{ flex: 1 }} />}
          {[
            <button key="cancel" className="btn" onClick={() => req.resolve(false)} autoFocus={req.danger} data-testid="confirm-cancel">
              Cancel
            </button>,
            <button key="ok" className={`btn ${req.danger ? 'danger' : 'primary'}`} onClick={() => req.resolve(true)} autoFocus={!req.danger} disabled={locked} data-testid="confirm-ok">
              {req.confirmLabel}
            </button>,
          ][req.swap ? 'reverse' : 'slice']()}
        </>
      }
    >
      <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{req.timeoutMs ? req.body.replace('{s}', String(left)) : req.body}</p>
      {req.typeToConfirm && (
        <label className="stack tight" style={{ marginTop: 12 }}>
          <span className="small muted">
            Type <b>{req.typeToConfirm}</b> to continue
          </span>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} data-testid="confirm-type" />
        </label>
      )}
    </Modal>
  );
}

function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)} role="status">
          <span>{t.text}</span>
          {t.action && (
            <button
              className="btn sm toast-action"
              data-testid="toast-action"
              onClick={(e) => {
                e.stopPropagation();
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function CommandPalette(props: { onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const [profiles] = useProfiles();
  const items = useMemo(() => {
    const pages = NAV.map((n) => ({ key: `p-${n.id}`, label: n.label, hint: 'Page', run: () => openPage(go, n.id), char: null as null | (typeof gd.characters)[number], icon: n.icon as ReactNode }));
    const chars = gd.characters.map((c) => ({ key: `c-${c.id}`, label: c.name, hint: 'Character', run: () => go('character', { characterId: c.id }), char: c }));
    const optim = gd.characters.map((c) => ({ key: `o-${c.id}`, label: `Optimize ${c.name}`, hint: 'Optimizer', run: () => go('optimizer', { characterId: c.id }), char: c }));
    // Test builds only: checks the crash guard and the crash report beside the app.
    const tools = __DEV_BUILD__ ? [{ key: 'crash-test', label: 'Test the crash guard (test builds)', hint: 'Test', run: () => armCrashTest(), char: null as null | (typeof gd.characters)[number] }] : [];
    // Phase 4 PR5: switch profile from here; the one used before this one comes first.
    const last = lastProfile();
    const profileItems = (profiles?.profiles ?? [])
      .filter((p) => p.id !== profiles?.active)
      .sort((a, b) => Number(b.id === last) - Number(a.id === last))
      .map((p) => ({ key: `pr-${p.id}`, label: `Switch to profile: ${p.name}`, hint: p.id === last ? 'Last profile' : 'Profile', run: () => { void openProfile(p.id).then((r) => { if (!r.ok) useUi.getState().toast(r.error, 'error'); }); }, char: null as null | (typeof gd.characters)[number], icon: <UserRound size={16} /> as ReactNode }));
    // Q14: settings tabs and a few actions, and the characters opened last (shown first while nothing is typed).
    const none = null as null | (typeof gd.characters)[number];
    const settingsItems = (['appearance', 'calculation', 'performance', 'backups', 'helpers', 'shortcuts', 'about'] as const).map((t) => ({ key: `s-${t}`, label: `Settings: ${t === 'about' ? 'Data & about' : t[0].toUpperCase() + t.slice(1)}`, hint: 'Settings', run: () => openSettingsTab(t), char: none, icon: <SettingsIcon size={16} /> as ReactNode }));
    const actions = [
      { key: 'a-reset', label: 'Reset this page (filters and tabs)', hint: 'Action', run: () => resetCurrentPage(), char: none, icon: <RotateCcw size={16} /> },
      { key: 'a-save', label: 'Save now', hint: 'Action', run: () => { void useApp.getState().flush(); }, char: none, icon: <Save size={16} /> },
      { key: 'a-undo', label: 'Undo last inventory or equipment change', hint: 'Action', run: () => { useApp.getState().undo(); }, char: none, icon: <Undo2 size={16} /> },
      { key: 'a-redo', label: 'Redo', hint: 'Action', run: () => { useApp.getState().redo(); }, char: none, icon: <Redo2 size={16} /> },
      { key: 'a-zoom', label: 'Reset zoom to 100%', hint: 'Action', run: () => useApp.getState().updateSettings({ zoom: 1 }), char: none, icon: <ZoomIn size={16} /> },
      { key: 'a-changes', label: 'What changed in each version', hint: 'Action', run: () => useChangelog.getState().show(), char: none, icon: <History size={16} /> },
      { key: 'a-tour', label: 'Restart Tutorial', hint: 'Action', run: () => useTour.getState().start(), char: none, icon: <GraduationCap size={16} /> },
    ];
    const recent = readRecentCharacters().map((id) => gd.characters.find((c) => c.id === id)).filter((c): c is (typeof gd.characters)[number] => !!c).map((c) => ({ key: `r-${c.id}`, label: c.name, hint: 'Recent', run: () => go('character', { characterId: c.id }), char: c }));
    const all = [...pages, ...settingsItems, ...actions, ...profileItems, ...chars, ...optim, ...tools];
    const k = q.trim().toLowerCase();
    // Empty search: Restart Tutorial is always first, above recent characters (the owner 2026-12-13).
    const tour = actions.find((a) => a.key === 'a-tour')!;
    return (k ? all.filter((x) => x.label.toLowerCase().includes(k)) : [tour, ...recent, ...all.filter((x) => x !== tour)]).slice(0, 40);
  }, [q, gd, go, profiles]);
  const run = (idx: number) => {
    items[idx]?.run();
    props.onClose();
  };
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal palette" role="dialog" aria-label="Command palette">
        <input
          autoFocus
          placeholder="Go to a page or character…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setI(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setI((x) => Math.min(items.length - 1, x + 1));
            else if (e.key === 'ArrowUp') setI((x) => Math.max(0, x - 1));
            // preventDefault: the tour's autofocused button would otherwise take this same Enter as a click (Step 2 on open).
            else if (e.key === 'Enter') { e.preventDefault(); run(i); }
            else if (e.key === 'Escape') { e.preventDefault(); props.onClose(); }
          }}
        />
        <div className="palette-list">
          {items.map((it, idx) => (
            <div key={it.key} className={`palette-item ${idx === i ? 'on' : ''}`} onMouseEnter={() => setI(idx)} onClick={() => run(idx)}>
              {it.char ? <Avatar character={it.char} size={22} /> : (it as { icon?: ReactNode }).icon ? <span className="palette-icon">{(it as { icon?: ReactNode }).icon}</span> : <span style={{ width: 22 }} />}
              <span className="grow">{it.label}</span>
              <span className="faint small">{it.hint}</span>
            </div>
          ))}
          {items.length === 0 && <div className="muted small" style={{ padding: 10 }}>No matches.</div>}
        </div>
      </div>
    </div>
  );
}

function StartupErrorScreen() {
  const message = useApp(s => s.startupError);
  const adapter = useApp(s => s.adapter);
  return <div className="page" style={{ maxWidth: 820 }} data-testid="startup-error">
    <h1>The app could not finish starting</h1>
    <p>Your data has not been reset. Close any older copy of the optimizer, then retry or reopen the app.</p>
    <Callout kind="bad" title="Startup error">{message}</Callout>
    <div className="row wrap" style={{ marginTop: 16 }}>
      <button className="btn primary" onClick={() => void useApp.getState().init(adapter ?? undefined)}>Retry loading</button>
      {window.czno && <>
        <button className="btn" onClick={() => void window.czno?.app.openLogsFolder()}>Open logs folder</button>
        <button className="btn" onClick={() => void (window.czno?.app.requestClose?.() ?? Promise.resolve(window.czno?.app.closeReady()))}>Close app</button>
      </>}
    </div>
  </div>;
}

export function LoadErrorScreen() {
  const loadError = useApp((s) => s.loadError);
  const listBackups = useApp((s) => s.listBackups);
  const restore = useApp((s) => s.restoreFromJson);
  const startFresh = useApp((s) => s.startFresh);
  const adapter = useApp((s) => s.adapter);
  const confirm = useUi((s) => s.confirm);
  const [backups, setBackups] = useState<Awaited<ReturnType<typeof listBackups>>>([]);
  const [msg, setMsg] = useState<string | null>(null);
  /** Q37: what each backup holds, read on request (nothing changes). */
  const [holds, setHolds] = useState<Record<string, string>>({});
  useEffect(() => {
    void listBackups().then(setBackups).catch(error => setMsg(String(error)));
  }, [listBackups]);
  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <div className="page-head">
        <div>
          <h1>Your saved data could not be opened</h1>
          <p>Nothing has been changed or overwritten. Choose how to continue.</p>
        </div>
      </div>
      <Callout kind="bad" title="Error">
        <span style={{ whiteSpace: 'pre-line' }}>{loadError}</span>
      </Callout>
      {msg && (
        <div style={{ marginTop: 12 }}>
          <Callout kind="bad" title="Nothing was changed">
            {msg}
          </Callout>
        </div>
      )}
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Restore a backup</h2>
        {backups.length === 0 && <p className="muted">No backups were found.</p>}
        <div className="stack tight">
          {backups.slice(0, 15).map((b) => (
            <div key={b.id} className="row between">
              <span>
                {fmtDate(b.createdAt)} <span className="muted small">({b.kind}{b.label ? `: ${b.label}` : ''})</span>
                {holds[b.id] && <span className="small muted" style={{ display: 'block' }} data-testid="load-error-backup-holds">{holds[b.id]}</span>}
              </span>
              <span className="row" style={{ gap: 6 }}>
                <button
                  className="btn sm"
                  data-testid="load-error-backup-preview"
                  onClick={async () => {
                    if (!adapter) return;
                    const r = await adapter.readBackup(b.id);
                    if (!r.ok) return setHolds((h) => ({ ...h, [b.id]: `Could not read this backup: ${r.error}` }));
                    setHolds((h) => ({ ...h, [b.id]: backupHoldsText(r.json) ?? 'This file does not look like saved account data.' }));
                  }}
                >
                  What is in it?
                </button>
                <button
                  className="btn sm"
                  onClick={async () => {
                    if (!adapter) return;
                    const r = await adapter.readBackup(b.id);
                    if (!r.ok) return setMsg(r.error);
                    const res = await restore(r.json, b.id);
                    if (!res.ok) setMsg(res.error);
                  }}
                >
                  Restore
                </button>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Other options</h2>
        <div className="row wrap">
          {window.czno && (
            <>
              <button className="btn" onClick={() => void window.czno?.app.openDataFolder()} data-testid="load-error-data-folder">
                Open data folder
              </button>
              <button className="btn" onClick={() => void window.czno?.app.openLogsFolder()} data-testid="load-error-logs-folder">
                Open logs folder
              </button>
              {window.czno.app.openCrashReports && (
                <button className="btn" onClick={() => void window.czno?.app.openCrashReports?.()} data-testid="load-error-crash-folder">
                  Open crash reports folder
                </button>
              )}
            </>
          )}
          <button
            className="btn danger"
            onClick={async () => {
              if (!(await confirm({ title: 'Start with empty data?', body: 'A copy of the unreadable file is kept in the data folder as account.unreadable-<date>.json, and the app starts with an empty inventory.', confirmLabel: 'Start fresh', danger: true }))) return;
              const res = await startFresh();
              if (!res.ok) setMsg(res.error);
            }}
          >
            Start with empty data
          </button>
        </div>
      </div>
    </div>
  );
}

const DISCLAIMER_KEY = 'czno.disclaimer.v1';
export const DISCLAIMER_TEXT =
  'Ghostly’s CZN Optimizer is an unofficial fan project, not affiliated with or endorsed by Smilegate or the makers of Chaos Zero Nightmare. Game names, characters, art and data belong to their owners.\n\n' +
  'It is provided as is, without warranty: use it at your own risk.\n\n' +
  'The optional in-game helpers (Game Reader (including its Checker tab), Equip for me, Storage marking, Sync from game) click in the game or read its account messages on your PC. STOVE’s Terms of Service prohibit programs not provided or authorized by Smilegate, so using them could get your game account restricted or permanently banned. Everything else works without them.\n\n' +
  'Your data stays on this PC: the app has no tracking and uploads nothing. It only goes online to check GitHub for a newer version (you can turn this off in Settings) and when you ask it to download the optional sync component. The full text is in DISCLAIMER.md and PRIVACY.md.';
function readDisclaimerAck(): boolean {
  try {
    return localStorage.getItem(DISCLAIMER_KEY) === '1';
  } catch {
    return false;
  }
}
function writeDisclaimerAck(): void {
  try {
    localStorage.setItem(DISCLAIMER_KEY, '1');
  } catch {
    /* asked again next start */
  }
}


/** Q16: right-click a character portrait anywhere to open their Build, the Optimizer or Teams. */
function CharacterContextMenu() {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const adjusting = useUi((s) => s.adjustPictureFor);
  const setAdjusting = useUi((s) => s.setAdjustPictureFor);
  const gd = useApp((s) => s.gd);
  const portraits = useApp((s) => s.portraits);
  const theme = useApp((s) => s.account.settings.theme);
  const go = useUi((s) => s.go);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onCtx = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('[data-char-id]') as HTMLElement | null;
      const id = el?.dataset.charId;
      if (!id) return;
      e.preventDefault();
      openerRef.current = el;
      setMenu({ id, x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - 250) });
    };
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      const m = menuRef.current;
      if (!m) return;
      if (e.key === 'Escape') {
        setMenu(null);
        openerRef.current?.focus?.();
        return;
      }
      // Arrow keys move between commands; Tab stays inside the menu.
      const items = Array.from(m.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'));
      if (!items.length) return;
      const at = items.indexOf(document.activeElement as HTMLElement);
      let next: number | null = null;
      if (e.key === 'ArrowDown') next = (at + 1) % items.length;
      else if (e.key === 'ArrowUp') next = at <= 0 ? items.length - 1 : at - 1;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      else if (e.key === 'Tab') next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at + 1) % items.length;
      if (next === null) return;
      e.preventDefault();
      items[next].focus();
    };
    window.addEventListener('contextmenu', onCtx);
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('contextmenu', onCtx);
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
    };
  }, []);
  // On open, focus moves to the first command.
  useEffect(() => {
    if (menu) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [menu?.id, menu?.x, menu?.y]); // eslint-disable-line react-hooks/exhaustive-deps
  const adjustDialog = adjusting ? <AdjustImageDialog characterId={adjusting} theme={theme === 'dark' ? 'dark' : 'light'} onClose={() => setAdjusting(null)} /> : null;
  if (!menu) return adjustDialog;
  const name = gd.characters.find((c) => c.id === menu.id)?.name ?? menu.id;
  const item = (label: string, run: () => void, testId: string, disabledTitle?: string) => (
    <button role="menuitem" className="ctx-item" data-testid={testId} disabled={!!disabledTitle} title={disabledTitle} onClick={() => { setMenu(null); run(); }}>{label}</button>
  );
  // Picture commands need the desktop app (your own pictures and profiles are stored there).
  const desktop = !!window.czno;
  const hasCustom = desktop && !!portraits[menu.id];
  const classArt = readShowcaseArt() === 'class';
  const restore = async () => {
    await restorePortrait(menu.id);
  };
  const useAsProfile = async () => {
    const error = await setActiveProfileCharacterPicture(menu.id);
    useUi.getState().toast(error ?? `${name} is now your profile picture.`, error ? 'error' : 'success');
  };
  return (
    <>
      <div ref={menuRef} className="ctx-menu" role="menu" aria-label={`${name} shortcuts`} style={{ left: menu.x, top: menu.y }} data-testid="char-menu">
        <div className="ctx-title">{name}</div>
        {item('Open Build', () => go('character', { characterId: menu.id }), 'char-menu-build')}
        {item('Open in Optimizer', () => go('optimizer', { characterId: menu.id }), 'char-menu-optimizer')}
        {item('Open in Teams', () => go('account', { teamsFor: menu.id }), 'char-menu-teams')}
        {desktop && item('Change Picture', () => void choosePortrait(menu.id), 'char-menu-picture-change')}
        {desktop && !!window.czno?.profiles && item('Use as Profile Picture', () => void useAsProfile(), 'char-menu-profile-picture')}
        {hasCustom && item('Adjust Picture', () => setAdjusting(menu.id), 'char-menu-picture-adjust', classArt ? undefined : 'Switch to Class art to adjust the picture')}
        {hasCustom && item('Restore Default Picture', () => void restore(), 'char-menu-picture-restore')}
      </div>
      {adjustDialog}
    </>
  );
}

/** Q13: while a file is dragged over the window, show a "drop here" cover. A drop away from the Import page opens it and loads the file there. */
function DropOverlay() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    // Only a file dragged in from outside the window counts, and only the Import / Export page takes it (the owner, 2026-11-27: dragging a relic or
    // picture inside the app was read as an import and could leave the cover stuck). Anything that starts inside the app is internal.
    let internal = false;
    let depth = 0;
    let lastSeen = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onImportPage = () => useUi.getState().page === 'import';
    const clear = () => { depth = 0; setOver(false); };
    const start = () => { internal = true; clear(); };
    const end = () => { internal = false; clear(); };
    const dialogOpen = () => !!document.querySelector('.overlay, [role="dialog"]');
    // A drag with Files that is not one of our own drags (no app drag type) is an outside file: a stuck `internal` from a lost dragend is reset.
    const outside = (e: DragEvent) => hasFiles(e) && !Array.from(e.dataTransfer?.types ?? []).some((t) => t.startsWith('text/x-czno'));
    const enter = (e: DragEvent) => {
      if (internal && outside(e) && !e.dataTransfer?.types.includes('text/uri-list')) internal = false;
      if (internal || !hasFiles(e)) return;
      lastSeen = Date.now();
      if (onImportPage() && !dialogOpen()) { depth++; setOver(true); }
    };
    const leave = (e: DragEvent) => { if (internal || !hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) setOver(false); };
    const overFn = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      // Never let the browser open a dropped file as a page, whatever state the drag tracking is in; outside Import the drop is simply refused.
      e.preventDefault();
      if (internal) return;
      lastSeen = Date.now();
      if (e.dataTransfer) e.dataTransfer.dropEffect = onImportPage() && !dialogOpen() ? 'copy' : 'none';
    };
    const drop = (e: DragEvent) => {
      clear();
      const wasInternal = internal;
      internal = false;
      if (wasInternal || !hasFiles(e)) return;
      const handled = e.defaultPrevented; // a drop target on the page (Import box, Teams slots) already took it
      e.preventDefault();
      if (handled || !onImportPage()) return;
      // A pop-up (editor, dialog) is open: do not leave it; just ignore the drop.
      if (document.querySelector('.overlay, [role="dialog"]')) return;
      const f = e.dataTransfer?.files?.[0];
      if (!f) return;
      useUi.getState().setPendingDropFile(f);
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') end(); };
    // Safety net: if drag events stop arriving (the cursor left the window, a drop was swallowed) the cover goes away by itself.
    const timer = window.setInterval(() => { if (Date.now() - lastSeen > 1200) clear(); }, 400);
    window.addEventListener('dragstart', start);
    window.addEventListener('dragend', end);
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', overFn);
    window.addEventListener('drop', drop);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', end);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('dragstart', start);
      window.removeEventListener('dragend', end);
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', overFn);
      window.removeEventListener('drop', drop);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', end);
    };
  }, []);
  if (!over) return null;
  return (
    <div className="drop-overlay" data-testid="drop-overlay" aria-hidden="true">
      <div className="drop-overlay-box">Drop the file here to import it</div>
    </div>
  );
}

export function App() {
  const status = useApp((s) => s.status);
  const startupError = useApp((s) => s.startupError);
  const init = useApp((s) => s.init);
  const flush = useApp((s) => s.flush);
  const theme = useApp((s) => s.account.settings.theme);
  const zoom = useApp((s) => s.account.settings.zoom);
  const readyForZoomFix = useApp((s) => s.status === 'ready');
  // R7: a typed zoom that was never confirmed (the app closed during the 15 s) goes back at the next start.
  useEffect(() => {
    if (!readyForZoomFix) return;
    const back = takeZoomPending();
    if (back !== null) useApp.getState().updateSettings({ zoom: back });
  }, [readyForZoomFix]);
  const openCharacterId = useUi((s) => (s.page === 'character' ? s.characterId : null));
  useEffect(() => { if (openCharacterId) noteRecentCharacter(openCharacterId); }, [openCharacterId]);
  const recovered = useApp((s) => s.recoveredFrom);
  const loadNotices = useApp((s) => s.loadNotices);
  const gdError = useApp((s) => s.gdOverrideError);
  const page = useUi((s) => s.page);
  const characterId = useUi((s) => s.characterId);
  const go = useUi((s) => s.go);
  const toast = useUi((s) => s.toast);
  const elevated = useApp((s) => !!s.appInfo?.elevated);
  const cleanSlate = useApp((s) => !!s.appInfo?.cleanSlate);
  // Q21: the collapsed sidebar is remembered on this PC.
  const [collapsed, setCollapsed] = useState<boolean>(() => readPref<boolean>('czno.sidebarCollapsed', false, (v): v is boolean => typeof v === 'boolean'));
  const [moreOpen, setMoreOpen] = useState<boolean>(() => readPref<boolean>(MORE_OPEN_KEY, false, (v): v is boolean => typeof v === 'boolean'));
  // At 900 px or less the sidebar shows icons only (app.css) without being "collapsed": the More pages then always show too.
  const [narrow, setNarrow] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px)').matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 900px)');
    const on = () => setNarrow(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const setMore = (open: boolean) => {
    writePref(MORE_OPEN_KEY, open);
    setMoreOpen(open);
  };
  useEffect(() => writePref('czno.sidebarCollapsed', collapsed), [collapsed]);
  const [palette, setPalette] = useState(false);
  const [closing, setClosing] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Only initialise once per app run (a remount must never swap the storage or reload data).
    const ready = useApp.getState().status === 'loading' ? init() : Promise.resolve();
    void ready.then(async () => {
      const smoke = new URLSearchParams(window.location.search).get('smoke') === '1';
      // Someone who acknowledged the disclaimer before is updating, not starting for the first time.
      const existingUser = readDisclaimerAck();
      let changelogShown = false;
      // First start of the desktop app: the disclaimer (also in DISCLAIMER.md), until it is acknowledged.
      if (window.czno && !existingUser) {
        const ok = await useUi.getState().confirm({ title: 'Before you start', body: DISCLAIMER_TEXT, confirmLabel: 'I understand' });
        if (ok) writeDisclaimerAck();
      }
      // 5.0.135: "Show advanced details" is stamped once per profile. People who used the app before keep today's full view (on);
      // new players start with the calmer view (off). See ui/advanced.ts.
      if (useApp.getState().status === 'ready' && useApp.getState().account.settings.showAdvancedDetails === undefined) {
        useApp.getState().updateSettings({ showAdvancedDetails: existingUser || useApp.getState().account.inventory.length > 0 });
      }
      // First start of a new version: what changed since the version this copy last ran (once).
      if (window.czno && !smoke && useApp.getState().status === 'ready') {
        const channel = currentChannel();
        let entries = startupEntries(__APP_VERSION__, existingUser, channel);
        // Started by an update: always show what is new, even if this copy has no record of the old version.
        const updated = await Promise.resolve(window.czno.app?.info?.()).then((i) => !!i?.updated, () => false);
        if (updated && !entries.length) entries = entriesSince(null, __APP_VERSION__, CHANGELOG, channel);
        writeSeenVersion(__APP_VERSION__);
        if (entries.length) useChangelog.getState().show(entries);
        changelogShown = entries.length > 0;
      }
      // 5.0.134 first-run tutorial: only on a fresh start (new install, no fragments yet, never finished or skipped). Release 1.0 (the owner): mandatory, no Skip.
      if (useApp.getState().status === 'ready' && shouldAutoStartTour({ desktop: !!window.czno, web: __WEB_BUILD__, smoke, existingUser, done: readTourDone(), pending: readTourPending(), fragments: useApp.getState().account.inventory.length })) {
        useTour.getState().start({ mandatory: true });
      }
      // 5.0.135: counts the launch for the welcome-back and Ko-fi cards (desktop app and browser build only, like the tutorial).
      if (useApp.getState().status === 'ready') {
        startNudges({ counting: (!!window.czno || __WEB_BUILD__) && !smoke, newUser: !existingUser && useApp.getState().account.inventory.length === 0, changelogShown });
      }
      // Release builds: one quiet update check a day (toggle in Settings > About). Never installs anything.
      if (window.czno && !smoke && useApp.getState().status === 'ready') void runLaunchUpdateCheck();
      if (smoke && window.czno) {
        const report = await runSmokeTest();
        window.czno.app.smokeReport({ ...report, version: __APP_VERSION__, userAgent: navigator.userAgent });
      }
    });
  }, [init]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // New pages open at the top; Back / Forward return to where the page was scrolled. Applied after the
  // page has rendered (twice, for pages whose lists fill in a frame later).
  const scrollTarget = useUi((st) => st.scrollTarget);
  useEffect(() => {
    const apply = () => {
      const main = document.getElementById('main');
      if (main) main.scrollTop = scrollTarget.top;
    };
    apply();
    const r1 = requestAnimationFrame(() => {
      apply();
      requestAnimationFrame(apply);
    });
    return () => cancelAnimationFrame(r1);
  }, [scrollTarget]);

  useEffect(() => {
    window.czno?.app.setZoom(zoom);
  }, [zoom]);

  const alwaysOnTop = useApp((s) => s.account.settings.alwaysOnTop);
  // Only on a real change, but the first value is always applied: a page reload (profile switch, "Reload the app") keeps the window's old state.
  const appliedOnTop = useRef<boolean | null>(null);
  useEffect(() => {
    if (appliedOnTop.current === alwaysOnTop) return;
    appliedOnTop.current = alwaysOnTop;
    void window.czno?.app.setAlwaysOnTop(alwaysOnTop);
  }, [alwaysOnTop]);

  useEffect(() => {
    if (recovered) toast("We couldn't open your latest save, so we loaded the previous save. Check whether your recent changes are there.", 'warning');
  }, [recovered, toast]);

  useEffect(() => {
    for (const n of loadNotices) toast(n, 'info');
  }, [loadNotices, toast]);

  useEffect(() => {
    document.querySelector('.nav')?.scrollTo({ top: 0 });
  }, [page]);

  // Flush pending saves before the window closes.
  useEffect(() => {
    if (!window.czno) {
      const onUnload = () => void flush();
      window.addEventListener('beforeunload', onUnload);
      return () => window.removeEventListener('beforeunload', onUnload);
    }
    const onError = (event: Event) => {
      setClosing(false);
      toast(`The app stayed open: ${(event as CustomEvent<string>).detail}`, 'error');
    };
    window.addEventListener('czno:close-error', onError);
    const unsubscribe = window.czno.app.onBeforeClose(async () => {
      setClosing(true);
      const stopWatch = useUpgradeWatch.getState().stop('Closing app.', true);
      useScan.getState().pause('Closing app.');
      useEquipScan.getState().pause('Closing app.');
      await Promise.all([flush(), stopWatch]);
      const state = useApp.getState();
      if (state.save.state === 'error' && !state.persistenceBlocked) throw new Error(state.save.error || 'Changes could not be saved.');
    });
    return () => { unsubscribe(); window.removeEventListener('czno:close-error', onError); };
  }, [flush, toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (closing) { e.preventDefault(); return; }
      if (e.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"], .drawer, .palette') && !matches(e, 'save')) return;
      const target = e.target as HTMLElement;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (matches(e, 'palette')) {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (matches(e, 'save')) {
        e.preventDefault();
        void flush().then(() => { const save = useApp.getState().save; toast(save.state === 'error' ? save.error || 'Changes could not be saved.' : 'Saved. (Changes are also saved automatically.)', save.state === 'error' ? 'error' : 'success'); });
        return;
      }
      const zoomKey = (['zoomIn', 'zoomOut', 'zoomReset'] as const).find((id) => matches(e, id));
      if (zoomKey && window.czno) {
        e.preventDefault();
        const current = useApp.getState().account.settings.zoom;
        const next = zoomKey === 'zoomReset' ? 1 : stepZoom(current, zoomKey === 'zoomOut' ? -1 : 1);
        if (next !== current) useApp.getState().updateSettings({ zoom: next });
        toast(`Zoom ${Math.round(next * 100)}%`, 'info', 'zoom');
        return;
      }
      if (typing) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        const label = useApp.getState().past.at(-1)?.label;
        useApp.getState().undo();
        if (label) toast(`Undid: ${label}`);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        const label = useApp.getState().future.at(-1)?.label;
        useApp.getState().redo();
        if (label) toast(`Redid: ${label}`);
        return;
      }
      if (matches(e, 'back') || matches(e, 'forward')) {
        e.preventDefault();
        if (matches(e, 'back')) useUi.getState().back();
        else useUi.getState().forward();
        return;
      }
      const pageId = pageForEvent(e);
      const nav = pageId ? NAV.find((n) => n.id === pageId) : undefined;
      if (nav) {
        e.preventDefault();
        openPage(go, nav.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closing, flush, go, toast]);

  // Ctrl + mouse wheel zooms like Ctrl + / Ctrl -: one step at a time, so a fast wheel or a touchpad
  // pinch doesn't race through every step.
  useEffect(() => {
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      if (closing) { if (e.ctrlKey || e.metaKey) e.preventDefault(); return; }
      if (!(e.ctrlKey || e.metaKey) || !window.czno || e.deltaY === 0) return;
      e.preventDefault();
      const now = Date.now();
      if (now - last < 80) return;
      last = now;
      const current = useApp.getState().account.settings.zoom;
      const next = stepZoom(current, e.deltaY < 0 ? 1 : -1);
      if (next === current) return;
      useApp.getState().updateSettings({ zoom: next });
      toast(`Zoom ${Math.round(next * 100)}%`, 'info', 'zoom');
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [closing, toast]);

  // Unexpected errors in this window go to the local error log (data folder/logs), and a failed action or
  // optimizer worker also writes a dated crash report (the owner, 2026-11-20), so it is not lost silently.
  useEffect(() => {
    if (!window.czno) return;
    const log = (message: string, details?: string) => void window.czno?.app.log({ kind: 'renderer', message, details }).catch(() => undefined);
    const onError = (e: ErrorEvent) => {
      log(e.message, e.error instanceof Error ? e.error.stack : `${e.filename}:${e.lineno}`);
      void reportFailedAction(e.error ?? e.message);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      log(e.reason instanceof Error ? e.reason.message : String(e.reason), e.reason instanceof Error ? e.reason.stack : undefined);
      void reportFailedAction(e.reason);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    OptimizerClient.onFailure = (message) => void reportFailedAction(new Error(message));
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      OptimizerClient.onFailure = null;
    };
  }, []);

  // Mouse Back / Forward buttons (buttons 3 and 4) go to the previous / next page visited.
  useEffect(() => {
    const swallow = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) e.preventDefault();
    };
    const onUp = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      if (e.button === 3) useUi.getState().back();
      else useUi.getState().forward();
    };
    window.addEventListener('mousedown', swallow);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousedown', swallow);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  // Hooks above the early return below (5.0.61-5.0.65 had these after it and crashed on start).
  const watching = useUpgradeWatch((w) => w.status === 'running' || w.status === 'waiting-window');
  // "Keep upgrading?" starts again with the app when it was on last time (round 2 R4); it waits for the game.
  const appReady = useApp((st) => st.status === 'ready');
  useEffect(() => {
    if (appReady && overlayWasOn() && window.czno?.scan && useApp.getState().account.settings.helperConsents?.reader) void useUpgradeWatch.getState().start(useApp.getState().gd, { auto: true });
  }, [appReady]);

  if (status === 'loading') {
    // The start-up splash (index.html + public/boot.js) is still on top and shows the progress.
    window.__boot?.to(70, 'Loading your data…');
    return null;
  }
  window.__boot?.done(status === 'load-error' ? 'The app needs your attention' : undefined);

  const groups = [...new Set(NAV.filter((n) => !n.hidden).map((n) => n.group))];
  const activeNav = page === 'character' ? 'characters' : page === 'assessment' ? 'inventory' : page === 'compare' ? 'optimizer' : page;
  return (
    <>
      <AppBackground />
      <div className={`app ${collapsed ? 'collapsed' : ''}`}>
      <aside className="sidebar" inert={closing}>
        <div className="brand">
          <BrandMark />
          <div className="brand-text">
            <b>Ghostly’s</b>
            <span>CZN Optimizer</span>
          </div>
        </div>
        <nav className="nav" aria-label="Main">
          {groups.map((g) => {
            const items = NAV.filter((n) => n.group === g && !n.hidden);
            const isMore = g === MORE_GROUP;
            // The More group shows its pages when opened, while one of them is the open page, or when the sidebar is collapsed (icons only).
            const heldOpen = items.some((n) => n.id === activeNav);
            const showItems = !isMore || moreOpen || collapsed || narrow || heldOpen;
            return (
            <div key={g}>
              {isMore ? (
                <button
                  className="nav-group nav-more"
                  onClick={() => setMore(!moreOpen)}
                  aria-expanded={showItems}
                  title={heldOpen && !moreOpen ? 'Shown while one of these pages is open' : moreOpen ? 'Hide the less used pages' : 'Show Game Reader, Game data and Profiles'}
                  data-testid="nav-more"
                >
                  {showItems ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {g}
                </button>
              ) : (
                <div className="nav-group">{g}</div>
              )}
              {showItems && items.map((n) => (
                <button key={n.id} className={`nav-item ${activeNav === n.id ? 'active' : ''}`} onClick={() => openPage(go, n.id)} title={`${n.label} (Alt+${n.key})`} data-testid={`nav-${n.id}`}>
                  {n.icon}
                  <span>{n.label}</span>
                  {n.id === 'inventory' && watching && <span className="nav-live-dot" title="Keep upgrading? is watching the game" data-testid="nav-watch-dot" />}
                  <span className="kbd">Alt+{n.key}</span>
                </button>
              ))}
            </div>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          {elevated && (
            <div
              className="nav-item admin-badge"
              title="This copy is running as administrator. That is only needed when the game itself runs as administrator (for Game Reader clicks, the Checker and Equip for me). Otherwise, close it and start it normally."
              data-testid="admin-badge"
            >
              <ShieldAlert size={17} />
              <span>Administrator</span>
            </div>
          )}
          {window.czno && (
            <button
              className={`nav-item ${alwaysOnTop ? 'active' : ''}`}
              onClick={() => useApp.getState().updateSettings({ alwaysOnTop: !alwaysOnTop })}
              title={alwaysOnTop ? 'Always on top is on: the app stays above the game. Click to turn off.' : 'Keep the app above other windows, including the game, while you equip pieces.'}
              data-testid="pin-on-top"
            >
              {alwaysOnTop ? <PinOff size={17} /> : <Pin size={17} />}
              <span>{alwaysOnTop ? 'Unpin from top' : 'Always on top'}</span>
            </button>
          )}
          <button className="nav-item" onClick={() => useChangelog.getState().show()} title="What changed in each version" data-testid="open-changelog">
            <ScrollText size={17} />
            <span>Changelog</span>
          </button>
          <UpdateNavItem />
          <button className="nav-item" onClick={openFeedback} title="Send feedback or report a problem (opens a Google Form in your browser)" data-testid="open-feedback">
            <MessageSquare size={17} />
            <span>Feedback</span>
          </button>
          <button className="nav-item" onClick={() => openLink(KOFI_URL)} title="Optional: say thanks on Ko-fi. The app is free and this unlocks nothing (opens in your browser)" data-testid="open-kofi">
            <Coffee size={17} />
            <span>Support on Ko-fi</span>
          </button>
          <button className="nav-item" onClick={() => setPalette(true)} title="Quick search (Ctrl+K)">
            <span className="kbd" style={{ marginLeft: 0 }}>Ctrl K</span>
            <span>Quick search</span>
          </button>
          {window.czno?.app.requestClose && <button className="nav-item" onClick={() => void window.czno?.app.requestClose?.()} title="Save changes, stop helpers and exit" data-testid="app-exit">
            <LogOut size={17} /><span>Exit</span>
          </button>}
          <button className="nav-item" onClick={() => setCollapsed((c) => !c)} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <ChevronsRight size={17} /> : <ChevronsLeft size={17} />}
            <span>Collapse</span>
          </button>
        </div>
      </aside>
      <main className="main" id="main" inert={closing}>
        {status === 'load-error' ? (
          startupError ? <StartupErrorScreen /> : <LoadErrorScreen />
        ) : (
          <>
            {gdError && (
              <div style={{ padding: '12px 28px 0' }}>
                <Callout kind="warn">{gdError}</Callout>
              </div>
            )}
            {cleanSlate && (
              <div className="card" role="status" data-testid="clean-slate-banner" style={{ margin: '8px 16px', borderColor: 'var(--warning)' }}>
                <b>Clean-slate test mode:</b> your real data is untouched. This copy uses an empty throwaway folder that is cleared every time you start it this way. To leave, close the app and start it normally (without holding Ctrl+Alt). Windows-level state (certificates, helper setup) and this app's remembered display choices (hidden notes, zoom, view settings) are not reset.
              </div>
            )}
            <CrashGuard area="page" resetKey={`${page}|${characterId ?? ''}`} onHome={() => go('dashboard')}>
              <Page />
              {__DEV_BUILD__ && <CrashTestTrigger />}
            </CrashGuard>
          </>
        )}
      </main>
      <StatusBar />
      <DropOverlay />
      <CharacterContextMenu />
      <ResumeGuidedEquip />
      <ConfirmHost />
      <ChangelogModal />
      <TutorialTour />
      <NudgeCard />
      {closing && <Modal title="Closing app..." size="narrow" dismissible={false} onClose={() => {}}><p role="status">Saving your changes and stopping helpers. The app will close when cleanup finishes.</p></Modal>}
      <Toasts />
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      </div>
    </>
  );
}

/** The open profile's name in the status bar (only when there is more than one); click for Profiles. */
export function ProfileName() {
  const [list] = useProfiles();
  const go = useUi((s) => s.go);
  const open = list?.profiles.find((p) => p.id === list.active);
  if (!list || list.profiles.length < 2 || !open) return null;
  return (
    <button className="btn ghost sm statusbar-profile" onClick={() => go('profiles')} title="Open profile (click to switch)" data-testid="statusbar-profile">
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' }} data-testid="statusbar-profile-colour" /> {open.name}
    </button>
  );
}
