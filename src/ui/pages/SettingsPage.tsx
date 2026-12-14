import { HELPERS, type HelperKey } from '../helperConsent';
import { ClipboardCopy, Coffee, FolderOpen, RotateCcw, Save, ScrollText, Trash2, Zap } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { BackupInfo } from '../../persistence/adapters';
import { emptyAccount } from '../../persistence/schema';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { AppearanceSettings } from '../components/Appearance';
import { Callout, InfoTip, NumberInput, OpenDocsButton, Seg, Toggle } from '../components/common';
import { KOFI_URL, OFFICIAL_URL, openLink } from '../links';
import { backupSafetyNote, fmtAgo, fmtDate } from '../format';
import { clearZoomPending, markZoomPending, nearestZoomIndex, ZOOM_STEPS } from '../zoom';
import { autoThreads } from '../../domain/optimizer/parallel';
import { CHANGELOG, compareVersions, displayVersion, isBetaVersion, shortVersion, useChangelog } from '../changelog';
import { useTour } from '../tour';
import { currentChannel, openReleasePage, updatesSupported, useUpdates } from '../updates';
import type { UpdateChannel } from '../../shared/czno-api';

import { useUpgradeWatch } from '../../state/upgradeWatch';
import { BACKUP_KIND, accountCounts, cpuBench, critExample, filterShortcuts, restorePreviewLines, threadAdvice } from '../phase4/settingsMeta';
import { fmtBytes } from '../phase4/importMeta';
import { KeybindEditor } from '../components/KeybindEditor';
import { PageSubtitle } from '../components/PageSubtitle';
import { isSettingsTab } from '../settingsNav';
import { useAdvanced } from '../advanced';
import '../styles/phase4.css';

type Tab = 'appearance' | 'calculation' | 'performance' | 'backups' | 'helpers' | 'shortcuts' | 'about';
const TABS: [Tab, string][] = [
  ['appearance', 'Appearance'],
  ['calculation', 'Calculation'],
  ['performance', 'Performance'],
  ['backups', 'Backups'],
  ['helpers', 'Helpers'],
  ['shortcuts', 'Shortcuts'],
  ['about', 'Data & about'],
];

/** About card: look for a newer version, read what changed, and install it only after a click. */
function UpdateCheck(props: { checkOnStart: boolean; onCheckOnStart(v: boolean): void; currentVersion: string; channel: UpdateChannel; onChannel(v: UpdateChannel): void }) {
  const { phase, info, later, message, errorKind, noRelease, check, install, setLater } = useUpdates();
  const busy = phase === 'checking' || phase === 'installing';
  const box = useRef<HTMLDivElement>(null);
  // After a check (from the sidebar or the version label too) bring the result into view.
  useEffect(() => {
    if (phase === 'update' || phase === 'none' || phase === 'error') box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [phase]);
  return (
    <div className="stack tight" data-testid="update-check" ref={box}>
      <div className="row wrap">
        <button className="btn sm" onClick={() => void check()} disabled={busy} data-testid="check-updates">
          {phase === 'checking' ? 'Checking...' : 'Check for updates'}
        </button>
        <span className="small muted" data-testid="update-status" aria-live="polite">
          {phase === 'checking' && 'Looking for a newer version...'}
          {phase === 'none' && (noRelease ? 'No stable release yet.' : `You're up to date (${displayVersion(props.currentVersion)}).`)}
          {phase === 'off' && 'Update checks are off in this test build.'}
          {phase === 'installing' && 'Installing the update. The app restarts when it is done.'}
          {phase === 'update' && later && info && (isBetaVersion(info.version) ? `${displayVersion(info.version)} is available.` : `Version ${shortVersion(info.version)} is available.`)}
          {phase === 'error' && message}
        </span>
        {phase === 'update' && later && <button className="btn sm" onClick={() => setLater(false)} data-testid="update-show">Show</button>}
        {phase === 'error' && <button className="btn sm" onClick={openReleasePage} data-testid="update-open-page-error">Open release page</button>}
        {phase === 'error' && errorKind === 'folder' && <span className="tiny faint">Tip: keep the app in a folder you can write to, such as Documents.</span>}
      </div>
      {phase === 'update' && info && !later && (
        <div className="card stack tight" data-testid="update-card">
          <b data-testid="update-version">{isBetaVersion(info.version) ? `${displayVersion(info.version)} is available` : `Version ${shortVersion(info.version)} is available${info.date ? ` (${info.date})` : ''}`}</b>
          {info.notes.length > 0 && (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }} data-testid="update-notes">
              {info.notes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          )}
          <div className="row wrap">
            <button className="btn sm primary" onClick={() => void install()} data-testid="update-install">Update and restart</button>
            <button className="btn sm" onClick={() => setLater(true)} data-testid="update-later">Later</button>
            <button className="btn sm" onClick={openReleasePage} data-testid="update-open-page">Open release page</button>
          </div>
          <span className="tiny faint">Your data stays where it is. The app closes and opens again as the new version.</span>
        </div>
      )}
      <label className="row wrap small">
        <span>Update channel</span>
        <select className="select sm" style={{ flex: 'none' }} value={props.channel} onChange={(e) => props.onChannel(e.target.value === 'beta' ? 'beta' : 'stable')} disabled={busy} data-testid="update-channel">
          <option value="stable">Stable (recommended)</option>
          <option value="beta">Beta</option>
        </select>
      </label>
      {props.channel === 'stable' && isBetaVersion(props.currentVersion) && (
        <span className="tiny faint" data-testid="update-channel-note">You'll stay on this beta until a newer stable version is out.</span>
      )}
      <Toggle checked={props.checkOnStart} onChange={props.onCheckOnStart} label="Check for updates when the app starts" testId="update-on-start" />
      <span className="tiny faint">At most once a day. It never installs anything without your click.</span>
    </div>
  );
}

export function SettingsPage() {
  const gd = useApp((s) => s.gd);
  const settings = useApp((s) => s.account.settings);
  const advanced = useAdvanced();
  const updateSettings = useApp((s) => s.updateSettings);
  const createBackup = useApp((s) => s.createBackup);
  const listBackups = useApp((s) => s.listBackups);
  const restoreFromJson = useApp((s) => s.restoreFromJson);
  const adapter = useApp((s) => s.adapter);
  const appInfo = useApp((s) => s.appInfo);
  const save = useApp((s) => s.save);
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [label, setLabel] = useState('');
  const refresh = () => void listBackups().then(setBackups);
  useEffect(refresh, [listBackups]);
  const account = useApp((s) => s.account);
  // The Game Reader's Helpers hub opens Settings on Helpers once (GR12).
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const once = sessionStorage.getItem('czno.settingsTabOnce');
      sessionStorage.removeItem('czno.settingsTabOnce');
      if (isSettingsTab(once)) return once;
    } catch {
      /* first tab */
    }
    return 'appearance';
  });
  const jumpRef = useRef<(id: Tab) => void>(() => {});
  // Quick search / the footer can switch the tab of an already-open Settings page.
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent).detail; if (isSettingsTab(t)) { try { sessionStorage.removeItem('czno.settingsTabOnce'); } catch { /* ignore */ } setTab(t); window.setTimeout(() => jumpRef.current(t), 0); } };
    window.addEventListener('czno:settings-tab', on);
    return () => window.removeEventListener('czno:settings-tab', on);
  }, []);
  // One scrolling page (the owner, 2026-11-27): the tabs jump to a section and follow the scroll; no wrap-around.
  const pageRef = useRef<HTMLDivElement>(null);
  const [showTop, setShowTop] = useState(false);
  const jumping = useRef(false);
  const jumpTimer = useRef<number | undefined>(undefined);
  const lastJump = useRef<Tab | null>(null);
  const jumpEnd = useRef<(() => void) | null>(null);
  const jumpTo = (id: Tab) => {
    setTab(id);
    lastJump.current = id;
    const el = document.getElementById(`settings-sec-${id}`);
    if (!el) return;
    const heading = el.querySelector<HTMLElement>('h2');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    jumping.current = true;
    const bar = pageRef.current?.querySelector('[data-testid="settings-tabs"]') as HTMLElement | null;
    const scroller = el.closest('.main') as HTMLElement | null;
    if (scroller && scroller.scrollTo) {
      const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - (bar?.offsetHeight ?? 0) - 8;
      scroller.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    } else el.scrollIntoView?.();
    // The guard ends when the (smooth) scroll really ends ('scrollend'), so a long jump never marks a section it passes;
    // a timer is the fallback where 'scrollend' is missing or no scroll happens. A later jump cancels the earlier one's end.
    window.clearTimeout(jumpTimer.current);
    jumpEnd.current?.();
    const end = () => {
      window.clearTimeout(jumpTimer.current);
      scroller?.removeEventListener('scrollend', end);
      jumpEnd.current = null;
      jumping.current = false;
      setTab(id);
    };
    jumpEnd.current = () => scroller?.removeEventListener('scrollend', end);
    scroller?.addEventListener('scrollend', end, { once: true });
    jumpTimer.current = window.setTimeout(end, 'onscrollend' in window ? 2000 : 900);
  };
  jumpRef.current = jumpTo;
  // Opened on a section from elsewhere (footer, Quick search, Helpers hub): scroll to it.
  useEffect(() => { if (tab !== 'appearance') window.setTimeout(() => jumpRef.current(tab), 50); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = pageRef.current;
    const scroller = el?.closest('.main') as HTMLElement | null;
    if (!el || !scroller) return;
    const onScroll = () => {
      setShowTop(scroller.scrollTop > 400);
      if (jumping.current) return;
      const bar = el.querySelector('[data-testid="settings-tabs"]') as HTMLElement | null;
      const line = scroller.getBoundingClientRect().top + (bar?.offsetHeight ?? 0) + 24;
      let cur: Tab | null = null;
      el.querySelectorAll<HTMLElement>('.settings-sec').forEach((sec: HTMLElement) => { if (sec.getBoundingClientRect().top <= line) cur = sec.dataset.sec as Tab; });
      // At the bottom a short last section cannot reach the line: then the section just jumped to (if it is in view) or the
      // last section is the current one, so clicking Data & about keeps Data & about marked.
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      if (atBottom) {
        const secs = [...el.querySelectorAll<HTMLElement>('.settings-sec')];
        const jumped = lastJump.current ? secs.find((s) => s.dataset.sec === lastJump.current) : undefined;
        const view = scroller.getBoundingClientRect();
        if (jumped && jumped.getBoundingClientRect().top < view.bottom) cur = lastJump.current;
        else cur = (secs[secs.length - 1]?.dataset.sec as Tab | undefined) ?? cur;
      }
      if (cur) setTab(cur);
    };
    // The reader scrolling by hand ends the "just jumped" memory (a smooth jump can outlast the guard timer).
    const userScroll = () => { lastJump.current = null; };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('wheel', userScroll, { passive: true });
    scroller.addEventListener('touchstart', userScroll, { passive: true });
    scroller.addEventListener('keydown', userScroll);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('wheel', userScroll);
      scroller.removeEventListener('touchstart', userScroll);
      scroller.removeEventListener('keydown', userScroll);
    };
  }, []);
  // R7: the slider applies on release only; a typed percent asks "Keep this zoom?" and reverts after 15 s.
  const [sliderIdx, setSliderIdx] = useState<number | null>(null);
  const [zoomBox, setZoomBox] = useState(String(Math.round(settings.zoom * 100)));
  useEffect(() => setZoomBox(String(Math.round(settings.zoom * 100))), [settings.zoom]);
  const commitSlider = () => {
    if (sliderIdx === null) return;
    const z = ZOOM_STEPS[sliderIdx];
    setSliderIdx(null);
    if (z !== undefined && Math.abs(z - settings.zoom) > 1e-6) updateSettings({ zoom: z });
  };
  const applyTypedZoom = () => {
    const pct = Math.round(Number(zoomBox));
    if (!Number.isFinite(pct) || pct < 50 || pct > 300) {
      toast('Type a zoom between 50 and 300 %.', 'error');
      return;
    }
    const before = settings.zoom;
    const next = pct / 100;
    if (Math.abs(next - before) < 1e-6) return;
    markZoomPending(before);
    updateSettings({ zoom: next });
    void confirm({ title: 'Keep this zoom?', body: `Zoom is now ${pct}%. It goes back to ${Math.round(before * 100)}% in {s} seconds unless you keep it.`, confirmLabel: 'Keep zoom', timeoutMs: 15000 }).then((keep) => {
      clearZoomPending();
      if (!keep) updateSettings({ zoom: before });
    });
  };
  const [shortcutQ, setShortcutQ] = useState('');
  const [bench, setBench] = useState<{ millionOps: number; ms: number } | null>(null);
  const watch = useUpgradeWatch();
  const dataBytes = useMemo(() => new Blob([JSON.stringify(account)]).size, [account]);
  const newest = CHANGELOG.filter((e) => compareVersions(e.version, __APP_VERSION__) <= 0)[0];

  return (
    <div className="page" data-testid="page-settings" ref={pageRef}>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <PageSubtitle short="Your data is saved automatically after every change." more="Backups give you extra copies you can return to." />
        </div>
      </div>
      <nav className="section-nav settings-section-nav" aria-label="Settings sections" data-testid="settings-tabs">
        {TABS.map(([id, label]) => (
          <a key={id} href={`#settings-sec-${id}`} aria-current={tab === id ? 'location' : undefined} className={tab === id ? 'on' : ''} onClick={(event) => { event.preventDefault(); jumpTo(id); }} data-testid={`settings-tab-${id}`}>
            {label}
          </a>
        ))}
      </nav>
      <section id="settings-sec-appearance" className="settings-sec" data-sec="appearance" data-testid="settings-sec-appearance">
        <div className="grid cols-2">
          <div className="stack">
          <div className="card stack">
            <h2 style={{ margin: 0 }}>Appearance</h2>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="small" style={{ width: 110 }}>Theme</span>
              <Seg size="sm" value={settings.theme} onChange={(v) => updateSettings({ theme: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'eye-saver', label: 'Eye-saver' }, { value: 'high-contrast', label: 'High contrast' }]} testId="theme-seg" />
            </div>
            {/* 5.0.135: one switch for the expert-only lines (see ui/advanced.ts). */}
            <div className="stack tight">
              <Toggle checked={advanced} onChange={(v) => updateSettings({ showAdvancedDetails: v })} label="Show extra stats and search details" testId="settings-advanced" />
              <span className="tiny faint">Adds detailed stat columns, search counts and Inventory view options. Off keeps the pages calmer; nothing is removed.</span>
            </div>
            <div className="stack tight">
              <Toggle checked={settings.showCommunitySources === true} onChange={(v) => updateSettings({ showCommunitySources: v })} label="Show Community Sources" testId="settings-community-sources" />
              <span className="tiny faint">Adds a list of community sites (builds, teams, tier lists) with credits to Game data &gt; Sources. Off by default; the app never loads those sites itself, a link opens in your browser only when you click it.</span>
            </div>
            <AppearanceSettings />
            <div className="stack tight" data-testid="appearance-preview">
              <span className="small muted">Preview (updates as you change the settings above)</span>
              <div className="row wrap" style={{ gap: 8, padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface-2)' }}>
                <button className="btn primary sm" type="button" tabIndex={-1}>Primary button</button>
                <button className="btn sm" type="button" tabIndex={-1}>Button</button>
                <span className="badge ok">badge</span>
                <span className="chip on">chip</span>
                {settings.appearance.background === 'character' && settings.appearance.backgroundCharacter && gd.assets.characters[settings.appearance.backgroundCharacter]?.full && (
                  <img src={`game/${gd.assets.characters[settings.appearance.backgroundCharacter]!.full}`} alt="Background character" height={48} style={{ borderRadius: 6 }} data-testid="background-thumb" />
                )}
                <span className="tiny faint">Theme: {settings.theme === 'high-contrast' ? 'High contrast' : settings.theme === 'eye-saver' ? 'Eye-saver' : 'Dark'}, background: {settings.appearance.background}</span>
              </div>
            </div>
            {window.czno && (
              <div className="row">
                <span className="small" style={{ width: 210 }}>Zoom (Ctrl+= / Ctrl+- / Ctrl+0)</span>
                <select className="select sm" style={{ minWidth: 84, flex: "none" }} value={settings.zoom} onChange={(e) => updateSettings({ zoom: Number(e.target.value) })} data-testid="zoom-select">
                  {[...new Set([...ZOOM_STEPS, settings.zoom])]
                    .sort((a, b) => a - b)
                    .map((z) => (
                      <option key={z} value={z}>
                        {Math.round(z * 100)}%
                      </option>
                    ))}
                </select>
                <input
                  type="range"
                  min={0}
                  max={ZOOM_STEPS.length - 1}
                  step={1}
                  value={sliderIdx ?? nearestZoomIndex(settings.zoom)}
                  onChange={(e) => setSliderIdx(Number(e.target.value))}
                  onPointerUp={commitSlider}
                  onKeyUp={commitSlider}
                  onBlur={commitSlider}
                  aria-label="Zoom slider"
                  style={{ width: 160 }}
                  data-testid="zoom-slider"
                />
                <input
                  className="input sm"
                  type="number"
                  min={50}
                  max={300}
                  step={5}
                  value={zoomBox}
                  onChange={(e) => setZoomBox(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') applyTypedZoom();
                  }}
                  aria-label="Zoom percent"
                  style={{ width: 70 }}
                  data-testid="zoom-box"
                />
                <span className="small muted">%</span>
                <button className="btn sm" onClick={applyTypedZoom} data-testid="zoom-apply">
                  Apply
                </button>
              </div>
            )}
            {window.czno?.app.resetWindowSize && (
              <div className="row">
                <span className="small" style={{ width: 210 }}>Window size</span>
                <button
                  className="btn sm"
                  data-testid="reset-window-size"
                  onClick={() =>
                    void window.czno!.app.resetWindowSize!().then(
                      () => toast('Window set to 1760×990.', 'success'),
                      (err) => toast(String(err), 'error'),
                    )
                  }
                >
                  <RotateCcw size={13} /> Reset window size
                </button>
                <InfoTip>Puts the window back to 1760×990 (smaller if your screen is), centered on the screen it is on.</InfoTip>
              </div>
            )}
          </div>
          </div>
        </div>
      </section>
      <section id="settings-sec-calculation" className="settings-sec" data-sec="calculation" data-testid="settings-sec-calculation">
        <div className="grid cols-2">
          <div className="stack">
          {/* 5.0.135: the math switches are folded under Advanced; the defaults follow the game and most players never change them. */}
          <details className="card stack" data-testid="settings-calc-advanced">
            <summary style={{ cursor: 'pointer' }}>
              <h2 style={{ margin: 0, display: 'inline' }}>Advanced: calculation model</h2>
              <div className="small muted" style={{ marginTop: 4 }}>The defaults follow the game. Leave these as they are unless you know the game works differently.</div>
            </summary>
            <div className="field">
              <label>
                Crit damage{' '}
                <InfoTip>Default assumption: a crit multiplies damage by the Crit DMG shown on the character screen (125% base = ×1.25). The alternative treats the shown value as a bonus added to 100% (125% = ×2.25). This changes how Crit DMG is valued against ATK and Crit Chance.</InfoTip>
              </label>
              <div className="tiny faint" data-testid="crit-example">Example: {critExample().multiplier}; with the other option {critExample().bonus.replace(/^.*→ /, '')}.</div>
              <Seg
                size="sm"
                value={settings.critModel === 'default' ? gd.formulas.damage.critModel : settings.critModel}
                onChange={(v) => updateSettings({ critModel: v === gd.formulas.damage.critModel ? 'default' : v })}
                options={[
                  { value: 'displayedIsTotalMultiplier', label: `Shown value = multiplier${gd.formulas.damage.critModel === 'displayedIsTotalMultiplier' ? ' (default)' : ''}` },
                  { value: 'bonusAddedToOne', label: `Bonus on top of 100%${gd.formulas.damage.critModel === 'bonusAddedToOne' ? ' (default)' : ''}` },
                ]}
              />
            </div>
            <div className="field">
              <label>
                Duplicate 2-piece sets <InfoTip>{gd.formulas.setBonusStacking.note}</InfoTip>
              </label>
              <div className="tiny faint" data-testid="stack-example">Example: wearing 4 pieces of one 2-piece set gives its bonus once with "Count once", or twice with "Stack".</div>
              <Seg
                size="sm"
                value={settings.setBonusStacking === 'default' ? gd.formulas.setBonusStacking.mode : settings.setBonusStacking}
                onChange={(v) => updateSettings({ setBonusStacking: v === gd.formulas.setBonusStacking.mode ? 'default' : v })}
                options={[
                  { value: 'once', label: `Count once${gd.formulas.setBonusStacking.mode === 'once' ? ' (default)' : ''}` },
                  { value: 'perThreshold', label: `Stack (4 pieces = 2 bonuses)${gd.formulas.setBonusStacking.mode === 'perThreshold' ? ' (default)' : ''}` },
                ]}
              />
            </div>
          </details>
          <div className="card stack">
            <h2 style={{ margin: 0 }}>Behavior</h2>
            <Toggle checked={settings.confirmDestructive} onChange={(v) => updateSettings({ confirmDestructive: v })} label="Ask before deleting fragments" />
            <div className="row">
              <span className="small" style={{ width: 210 }}>Optimizer: default number of results</span>
              <NumberInput size="sm" width={70} min={1} max={200} value={settings.defaultTopN} onChange={(v) => updateSettings({ defaultTopN: Math.max(1, Math.min(200, Math.round(v ?? 50))) })} />
            </div>
            <div className="row">
              <span className="small" style={{ width: 210 }}>Optimizer: default time limit (s)</span>
              <NumberInput size="sm" width={70} min={1} max={3600} value={settings.defaultTimeLimitSec} onChange={(v) => updateSettings({ defaultTimeLimitSec: Math.max(1, Math.min(3600, Math.round(v ?? 30))) })} />
            </div>
          </div>
          </div>
        </div>
      </section>
      <section id="settings-sec-performance" className="settings-sec" data-sec="performance" data-testid="settings-sec-performance">
        <div className="grid cols-2">
          <div className="stack">
          <div className="card stack" data-testid="performance-card">
            <h2 style={{ margin: 0 }}>Performance</h2>
            <div className="kv small">
              <span>CPU</span>
              <span>
                {appInfo?.cpuModel ?? 'unknown'} · {navigator.hardwareConcurrency || '?'} threads
              </span>
              {appInfo?.totalMemGB ? (
                <>
                  <span>Memory</span>
                  <span>{appInfo.totalMemGB} GB</span>
                </>
              ) : null}
            </div>
            <div className="row">
              <span className="small" style={{ width: 210 }}>Optimizer threads</span>
              <select className="select sm" value={settings.optimizerThreads} onChange={(e) => updateSettings({ optimizerThreads: Number(e.target.value) })} data-testid="threads-select">
                <option value={0}>Automatic ({autoThreads(navigator.hardwareConcurrency)})</option>
                {Array.from({ length: Math.max(1, Math.min(16, navigator.hardwareConcurrency || 1)) }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="row">
              <span className="small" style={{ width: 210 }}>Default optimizer goal</span>
              <select className="select sm" value={settings.defaultGoal} onChange={(e) => updateSettings({ defaultGoal: e.target.value as 'weighted' | 'profile' })} data-testid="goal-select">
                <option value="weighted">Weighted stats (recommended)</option>
                <option value="profile">Follow the build type</option>
              </select>
            </div>
            <p className="small muted" style={{ margin: 0 }} data-testid="thread-advice">{threadAdvice(navigator.hardwareConcurrency || 1, settings.optimizerThreads)}</p>
            <div className="row wrap">
              <button className="btn sm" data-testid="test-speed" onClick={() => setBench(cpuBench())}><Zap size={13} /> Test speed</button>
              {bench && <span className="small" data-testid="bench-result">About {bench.millionOps} million simple steps per second on one thread ({bench.ms} ms test). Only for comparing settings on this PC; it changes nothing.</span>}
            </div>
            <p className="tiny faint" style={{ margin: 0 }}>
              Weighted stats uses this character's damage or recommended stat priorities and leaves main stats open. "Follow the build type" uses the chosen build type's goal and recommended main stats. Applies to new searches and to "Reset". Saved searches keep matching custom settings. Using a recommendation on the character page updates that character’s Optimizer defaults; browsing a recommendation only previews it.
            </p>
            <p className="tiny faint" style={{ margin: 0 }}>
              Large searches are split into exact shares that run on several CPU threads at once; completed exact searches return the same top scores as a single-thread search. Time-limited searches can explore different combinations. The graphics card is not used: this kind of search (branch and bound with pruning) does not run well on a GPU. Hardware details are read on this PC only and never sent anywhere.
            </p>
          </div>
          </div>
        </div>
      </section>
      <section id="settings-sec-backups" className="settings-sec" data-sec="backups" data-testid="settings-sec-backups">
        <div className="grid cols-2">
          <div className="stack">
          <div className="card stack">
            <div className="card-head">
              <h2>Backups</h2>
              <div className="actions">
                {window.czno && (
                  <button className="btn sm" onClick={() => void window.czno!.backups.openFolder()}>
                    <FolderOpen size={13} /> Open folder
                  </button>
                )}
              </div>
            </div>
            <div className="row">
              <input className="input grow" placeholder="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
              <button
                className="btn primary"
                data-testid="create-backup"
                onClick={async () => {
                  try {
                    await createBackup(label);
                    setLabel('');
                    refresh();
                    toast('Backup created.', 'success');
                  } catch (err) {
                    toast((err as Error).message, 'error');
                  }
                }}
              >
                <Save size={14} /> Create backup
              </button>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Last manual backup: {fmtAgo(settings.lastManualBackupAt)}. The app also keeps one automatic copy a day when your data changed since the newest backup (the last 7), and a safety copy before big changes: imports, restores and Reset all builds (the last 10 of each). Your manual backups are never deleted by the app. For an off-PC copy use Import / Export → Full backup.
            </p>
            <p className="small" style={{ margin: 0 }} data-testid="backup-safety-note">
              {backupSafetyNote(backups)}
            </p>
            <div className="backup-table-wrap" style={{ maxHeight: 340, overflow: 'auto', overflowX: 'auto' }}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Type</th>
                    <th className="num">Size</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {backups.map((b) => (
                    <tr key={b.id}>
                      <td className="nowrap">{fmtDate(b.createdAt)}</td>
                      <td>
                        <div className="backup-description"><span className={`badge ${BACKUP_KIND[b.kind]?.cls ?? ''}`} title={BACKUP_KIND[b.kind]?.hint} data-testid="backup-kind">{BACKUP_KIND[b.kind]?.text ?? b.kind}</span><span className="small muted">{b.label}</span></div>
                      </td>
                      <td className="num small nowrap">{(b.bytes / 1024).toFixed(0)} KB</td>
                      <td className="right nowrap">
                        <button
                          className="btn sm"
                          onClick={async () => {
                            if (!adapter) return;
                            // ST4: read the backup first (nothing changes), so the confirmation can say what will change.
                            const r = await adapter.readBackup(b.id);
                            if (!r.ok) return toast(r.error, 'error');
                            const cur = accountCounts(JSON.stringify(useApp.getState().account));
                            const there = accountCounts(r.json);
                            const preview = cur && there ? `\n\nThis will change:\n${restorePreviewLines(cur, there).map((l) => `• ${l}`).join('\n')}` : '';
                            if (!(await confirm({ title: 'Restore this backup?', body: `Your current data will be replaced by the backup from ${fmtDate(b.createdAt)}. A safety copy of the current data is made first.${preview}`, confirmLabel: 'Restore', danger: true }))) return;
                            const res = await restoreFromJson(r.json, b.id);
                            if (res.ok) {
                              toast('Backup restored.', 'success');
                              refresh();
                            } else toast(res.error, 'error');
                          }}
                        >
                          <RotateCcw size={12} /> Restore
                        </button>
                        <button
                          className="btn ghost sm icon"
                          title="Delete backup"
                          onClick={async () => {
                            if (!adapter) return;
                            if (await confirm({ title: 'Delete this backup?', body: 'This cannot be undone.', confirmLabel: 'Delete', danger: true })) {
                              await adapter.deleteBackup(b.id);
                              refresh();
                            }
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {backups.length === 0 && (
                    <tr>
                      <td colSpan={4} className="muted small">
                        No backups yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          </div>
        </div>
      </section>
      <section id="settings-sec-helpers" className="settings-sec" data-sec="helpers" data-testid="settings-sec-helpers">
        <div className="grid cols-2">
          <div className="stack">
          <div className="card stack" data-testid="helper-consents">
            <h2 style={{ margin: 0 }}>In-game helper consents</h2>
            <span className="tiny muted">Each helper asks once before its first use. Withdraw a consent to be asked again. Withdrawing here changes nothing in the game.</span>
            <div className="table-scroll">
              <table className="tbl small" data-testid="consent-table">
                <thead>
                  <tr><th>Helper</th><th>Risk</th><th>What it does</th><th>Consent</th><th /></tr>
                </thead>
                <tbody>
                  {(Object.keys(HELPERS) as HelperKey[]).map((k) => (
                    <tr key={k} data-testid={`consent-row-${k}`}>
                      <td>{HELPERS[k].name}</td>
                      <td className="nowrap">{HELPERS[k].risk}</td>
                      <td className="small muted">It {HELPERS[k].does} {HELPERS[k].never}</td>
                      <td className="nowrap small">{settings.helperConsents?.[k] ? `given ${new Date(settings.helperConsents[k]!).toLocaleDateString()}` : 'not given'}</td>
                      <td>
                        {settings.helperConsents?.[k] && (
                          <button
                            className="btn sm"
                            onClick={() => {
                              const next = { ...settings.helperConsents };
                              delete next[k];
                              updateSettings({ helperConsents: next });
                            }}
                            data-testid={`withdraw-consent-${k}`}
                          >
                            Withdraw
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card stack" data-testid="automation-card">
            <h2 style={{ margin: 0 }}>Automation</h2>
            <div className="kv small">
              <span>Keep upgrading: scan by itself</span>
              <span data-testid="auto-scan-state">{watch.autoScan ? 'on' : 'off'}</span>
              <span>Keep upgrading: update the app's piece</span>
              <span>{watch.autoUpdate ? 'on' : 'off'}</span>
              <span>Overlay style</span>
              <span>{watch.compact ? 'one line' : 'full'}</span>
              <span>Helpers with consent</span>
              <span data-testid="consent-count">{(Object.keys(HELPERS) as HelperKey[]).filter((k) => settings.helperConsents?.[k]).length} of {Object.keys(HELPERS).length}</span>
            </div>
            <p className="tiny muted" style={{ margin: 0 }}>These are switched in the Keep upgrading overlay itself; they are shown here so you can see them in one place. Nothing here starts a helper.</p>
            <div className="row">
              <button
                className="btn sm"
                data-testid="reset-overlay-position"
                onClick={() => {
                  try { localStorage.removeItem('czno.upgradeWatch.offset'); } catch { /* nothing stored */ }
                  toast('The overlay goes back to the game window\'s top left corner the next time it is shown.', 'success');
                }}
              >
                <RotateCcw size={13} /> Reset overlay position
              </button>
            </div>
          </div>
          </div>
        </div>
      </section>
      <section id="settings-sec-shortcuts" className="settings-sec" data-sec="shortcuts" data-testid="settings-sec-shortcuts">
        <div className="grid cols-2">
          <div className="stack">
          <div className="card stack" data-testid="shortcuts-card">
            <h2 style={{ margin: 0 }}>Keyboard shortcuts</h2>
            <input className="input kbd-search" placeholder="Search shortcuts…" value={shortcutQ} onChange={(e) => setShortcutQ(e.target.value)} data-testid="shortcut-search" aria-label="Search shortcuts" />
            <KeybindEditor query={shortcutQ} />
          </div>
          </div>
        </div>
      </section>
      <section id="settings-sec-about" className="settings-sec" data-sec="about" data-testid="settings-sec-about">
        <div className="grid cols-2">
          <div className="stack">
          <div className="card stack">
            <h2 style={{ margin: 0 }}>Where your data is</h2>
            <div className="kv small">
              <span>Data folder</span>
              <span className="mono" style={{ wordBreak: 'break-all' }}>{displayDataPath(appInfo?.dataDir ?? adapter?.location ?? 'browser storage')}</span>
              <span>This profile's data</span>
              <span data-testid="data-size">about {fmtBytes(dataBytes)} (counted from what the app holds; the folder's total size and free disk space need the desktop shell and are not shown)</span>
              <span>Save status</span>
              <span>
                {save.state} {save.at ? `(${fmtDate(save.at)})` : ''} {save.error ?? ''}
              </span>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Your data is kept in the CZN-Optimizer-Data folder next to the app’s exe: move or copy both together. If that folder can’t be created there (for example in Program Files), the app uses your AppData folder instead and says so at start-up.
            </p>
            {window.czno && (
              <span className="row wrap" style={{ gap: 8 }}>
                <button className="btn sm" onClick={() => void window.czno!.app.openDataFolder()}>
                  <FolderOpen size={13} /> Open data folder
                </button>
                <button className="btn sm" onClick={() => void window.czno!.app.openLogsFolder()} title="Opens the logs folder: errors and stopped scans (with a picture of what the scan saw), kept on this PC for 30 days. The newest file is the last one in the list." data-testid="open-logs">
                  <FolderOpen size={13} /> Open latest error log
                </button>
                {window.czno.app.openCrashReports && (
                  <button className="btn sm" onClick={() => void window.czno!.app.openCrashReports!()} title="Crash reports (crash-date_time.log) in the CZN-Optimizer-Crash-Reports folder beside the app: what failed, where, the steps just before it and how to recreate it. No inventory or builds. The newest 30 are kept." data-testid="open-crash-reports">
                    <FolderOpen size={13} /> Open crash reports
                  </button>
                )}
                {window.czno?.app.diagnostics && (
                  <button
                    className="btn sm"
                    onClick={async () => {
                      try {
                        const text = await window.czno!.app.diagnostics!();
                        await navigator.clipboard.writeText(text);
                        toast('Diagnostic info copied. Paste it into your bug report.', 'success');
                      } catch (err) {
                        toast((err as Error).message, 'error');
                      }
                    }}
                    title="Copies the app version, how it runs (portable, administrator), Windows and WebView2 versions, and the latest error-log lines. Your account, inventory and characters are not included; your Windows user folder is hidden."
                    data-testid="copy-diagnostics"
                  >
                    <ClipboardCopy size={13} /> Copy diagnostic info (no personal data)
                  </button>
                )}
              </span>
            )}
          </div>
          <div className="card stack">
            <h2 style={{ margin: 0 }}>About</h2>
            <div className="kv small">
              <span>Version</span>
              <span data-testid="about-version">{displayVersion(__APP_VERSION__, __RELEASE_NAME__)}</span>
              <span>Game data version</span>
              <span>
                {gd.meta.dataVersion} {gd.override.active ? '(custom game data active)' : ''}
              </span>
              {appInfo && (
                <>
                  <span>{appInfo.runtime === 'tauri' ? 'Runtime' : 'Electron'}</span>
                  <span>
                    {appInfo.runtime === 'tauri' ? 'Tauri / WebView2' : appInfo.electron} · {appInfo.platform}
                    {appInfo.portable ? ' · portable' : ''}
                  </span>
                </>
              )}
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Unofficial fan-made tool, not affiliated with or endorsed by Smilegate or the Chaos Zero Nightmare team. Builds come from the game's own recommendations, weighed by the app's math; teams draw on community guides such as Prydwen and Sproot's Nightmare. Everything runs on your PC. The app only looks online for a newer version of itself (you can turn that off below); nothing about you is sent.
            </p>
            {updatesSupported() ? (
              <UpdateCheck
                checkOnStart={settings.checkForUpdates !== false}
                onCheckOnStart={(v) => updateSettings({ checkForUpdates: v })}
                currentVersion={__APP_VERSION__}
                channel={currentChannel()}
                onChannel={(v) => { updateSettings({ updateChannel: v }); useUpdates.setState({ phase: 'idle', info: null, later: false, message: '', noRelease: false }); }}
              />
            ) : (
              <div className="row wrap" data-testid="update-check">
                <span className="small muted">The Changelog lists what each version changed.{newest ? ` Newest entry in this copy: ${newest.version}${newest.date ? ` (${newest.date})` : ''}.` : ''}</span>
              </div>
            )}
            <div className="row wrap">
              <button className="btn sm" onClick={() => useChangelog.getState().show()} data-testid="settings-changelog">
                <ScrollText size={13} /> Changelog <span className="badge info" data-testid="whats-new-badge">{shortVersion(__APP_VERSION__).replace(/\.0$/, '')}</span>
              </button>
              <OpenDocsButton label="Open documentation (user guide, limitations...)" />
              <button className="btn sm" onClick={() => useTour.getState().start()} data-testid="settings-restart-tour">
                Restart Tutorial
              </button>
            </div>
            <Callout kind="info" title="Free software">
              <span data-testid="free-notice">
                Ghostly’s CZN Optimizer is free, and it stays free. <b>If you paid for it, you were scammed</b>: do not pay, and please report the seller. The only official source is the app’s GitHub page. Donations on Ko-fi are optional, are a thank-you rather than a purchase, and unlock nothing.
              </span>
              <span className="row wrap" style={{ marginTop: 8, gap: 8 }}>
                <button className="btn sm" onClick={() => openLink(OFFICIAL_URL)} data-testid="open-official">
                  Official page (GitHub)
                </button>
                <button className="btn sm" onClick={() => openLink(KOFI_URL)} data-testid="settings-kofi">
                  <Coffee size={13} /> Support on Ko-fi
                </button>
              </span>
            </Callout>
          </div>
          </div>
          <div className="stack">
          <details className="card stack danger-zone" data-testid="danger-zone">
            <summary style={{ cursor: 'pointer' }}><b>Danger zone</b> <span className="small muted">(Reset and erase)</span></summary>
            <h2 style={{ margin: '8px 0 0' }}>Reset</h2>
            <Callout kind="warn">Clears this profile’s imported inventory, partners, character settings, saved builds and custom build types. Also resets shared app settings and game-data changes for all profiles; their inventories and builds stay. A successful backup is required first. To keep imported data and clear only assignments and saved builds, use Reset all builds on Characters or Optimizer.</Callout>
            <button
              className="btn danger"
              style={{ alignSelf: 'flex-start' }}
              onClick={async () => {
                if (!(await confirm({ title: 'Erase all data?', body: 'A backup named "before reset" is made first. This profile is cleared. Shared app settings and game-data changes reset for all profiles; other profiles keep their inventories and builds.', confirmLabel: 'Erase everything', danger: true, typeToConfirm: 'ERASE' }))) return;
                try {
                  const backup = await createBackup('before reset');
                  if (!backup) throw new Error('No backup storage is available.');
                  const res = await restoreFromJson(JSON.stringify(emptyAccount()), 'empty');
                  if (res.ok) toast('This profile was cleared. To undo, restore the "before reset" backup in Settings > Backups.', 'success', undefined, { label: 'Open Backups', run: () => { setTab('backups'); refresh(); } });
                  else toast(res.error, 'error');
                } catch (error) {
                  toast(`Reset stopped: ${error instanceof Error ? error.message : String(error)}`, 'error');
                }
              }}
            >
              Erase all data
            </button>
          </details>
          </div>
        </div>
      </section>
      {showTop && (
        <button className="btn sm settings-top" onClick={() => (pageRef.current?.closest('.main') as HTMLElement | null)?.scrollTo?.({ top: 0, behavior: 'smooth' })} data-testid="settings-top">
          Back to top
        </button>
      )}
    </div>
  );
}

function displayDataPath(value: string): string {
  const prefix = String.fromCharCode(92, 92, 63, 92);
  if (!value.startsWith(prefix)) return value;
  const plain = value.slice(prefix.length);
  return plain.toUpperCase().startsWith('UNC\\') ? String.fromCharCode(92, 92) + plain.slice(4) : plain;
}

