import { requireConsent } from '../helperConsent';
import { useCallback, useEffect, useState } from 'react';
import { useUi } from '../../state/ui';
import { useApp } from '../../state/store';
import { Callout, Modal } from './common';
import engineManifest from '../../../account-sync/engine-files/engine-manifest.json';
import '../styles/phase4.css';

interface SyncStatus {
  engine: boolean; oldEngine?: boolean; outdatedEngine?: boolean; trusted: boolean; consented?: boolean; thumbprint: string; running: boolean; routingPresent: boolean;
  capture?: { account: string | null; region: string; complete: boolean; pieces: number; characters: number; error: string | null };
  /** Profiles (2026-10-24): the profile whose sync made the capture; only that profile can preview it. */
  captureProfile?: string;
  /** How many dated copies of earlier syncs the snapshots folder holds (the newest 10 are kept). */
  snapshotCopies?: number;
  captureForThisProfile?: boolean;
}

/** Windows Defender blocks the sync engine (mitmproxy's mitmdump.exe) as "Trojan:Win64/WinDivert" (2026-10-24). */
const blockedByAntivirus = (e: string) => /virus|potentially unwanted/i.test(e);

/** Capture only produces a preview: the existing importer owns validation, backups and application. */
export function AccountSyncPanel(props: { onSnapshot(text: string, name: string, identity: { account: string; region: 'global' | 'asia' }): void }) {
  const api = window.czno?.accountSync;
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [disclosure, setDisclosure] = useState(false);
  const [accepted, setAccepted] = useState(false);
  // Region (5.0.135, the owner): never assumed. The player picks their server before Restart as administrator or Start sync; the choice is
  // saved with the profile's settings so it survives the administrator restart (it used to reset to Global there). A profile already
  // linked to a synced account starts on that account's region.
  const savedRegion = useApp(s => s.account.settings.syncRegion ?? s.account.settings.accountSyncIdentity?.region ?? '');
  const [region, setRegionState] = useState<'' | 'global' | 'asia'>(savedRegion);
  useEffect(() => { setRegionState(savedRegion); }, [savedRegion]);
  const setRegion = (r: string) => {
    if (r !== 'global' && r !== 'asia') return;
    setRegionState(r);
    useApp.getState().updateSettings({ syncRegion: r });
  };
  const confirm = useUi(s => s.confirm);
  // Starting sync needs administrator rights; before that nothing may change in Windows (the owner, 2026-11-20).
  // Unknown (older shell, tests) counts as allowed: the app itself refuses to start without them.
  const notAdmin = useApp(s => s.appInfo?.elevated === false);
  /** The removal answers `routing`: when the redirect stayed (not administrator) say so; the certificate is out either way. */
  const warnRouting = (r: unknown) => {
    const routing = (r as { routing?: string } | null)?.routing;
    if (routing && routing !== 'removed') useUi.getState().toast('The certificate was removed, but the game-server redirect is still in place because this copy is not running as administrator. Restart as administrator and press Stop / repair routing before opening the game.', 'warning', 'sync-routing');
  };
  const refresh = useCallback(async () => {
    if (!api) return;
    try { setStatus(await api.request('status') as SyncStatus); } catch (e) { setError(String(e)); }
  }, [api]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (!status?.running) return; const t = setInterval(() => { void refresh(); }, 2500); return () => clearInterval(t); }, [refresh, status?.running]);
  if (!api) return null;

  /**
   * Force end (2026-10-23): ends this app's own sync processes that are stuck or hidden (any copy of the
   * app; the sync lock is shared), removes the game-server redirect and this app's certificate.
   */
  const forceEnd = async () => {
    const ok = await confirm({
      title: 'Force end sync?',
      body: "This ends every sync process of Ghostly’s CZN Optimizer that is still running on this PC, including hidden ones left behind when the app closed mid-sync (also from other copies of the app, such as a test copy). Then it removes the game-server redirect (needs the app running as administrator) and this app's certificate.\n\nNo other program is touched. Use it when Start or Stop says another sync is active although none is.",
      confirmLabel: 'Force end',
      danger: true,
    });
    if (!ok) return;
    await act('Ending stuck sync processes…', async () => {
      const r = (await api.request('forceend')) as { ended: number; routing: string; certificateTrusted: boolean };
      const parts = [`${r.ended} sync process${r.ended === 1 ? '' : 'es'} ended.`, r.routing === 'removed' ? 'Game-server redirect removed (or none was set).' : r.routing, r.certificateTrusted ? "This app's certificate could not be removed: use Disclaimer & certificate removal." : "This app's certificate is not trusted."];
      useUi.getState().toast(parts.join(' '), r.routing === 'removed' && !r.certificateTrusted ? 'success' : 'warning');
    });
  };

  const act = async (name: string, work: () => Promise<void>) => {
    setBusy(name); setError('');
    // Also as a toast: the disclaimer dialog covers the panel where the error is written.
    try { await work(); } catch (e) { setError(String(e)); useUi.getState().toast(blockedByAntivirus(String(e)) ? 'Windows blocked the sync engine as a virus. See the explanation in Sync from game.' : String(e), 'error'); }
    finally { setBusy(''); await refresh(); }
  };
  const otherProfileCapture = !!status?.capture?.complete && status.captureForThisProfile === false;
  const doInstall = () => void act('Downloading and checking the component (about 26 MB)…', async () => { await api.request('install'); });
  const noRegion = region === '';
  // Routing left by an interrupted sync is repaired without a server choice (review 5.0.135): only Start sync, and the
  // administrator restart that leads to it, wait for the server.
  const restartNeedsRegion = noRegion && !status?.routingPresent;
  // The region is saved first, so the administrator copy opens with it chosen; a failed save stops the restart instead of losing it.
  const doRestartAdmin = () => void act('Restarting…', async () => {
    if (restartNeedsRegion) throw new Error('Choose your server (Global or Asia) first.');
    await useApp.getState().flush();
    if (useApp.getState().save.state === 'error') throw new Error('Your server choice could not be saved, so the app did not restart. Check the save message at the bottom of the window and try again.');
    const r = await window.czno!.scan.restartAsAdmin(); if (!r.ok) throw new Error(r.error);
  });
  const doStart = () => void (async () => {
    if (noRegion) { setError('Choose your server (Global or Asia) first.'); return; }
    if (await requireConsent('sync')) await act('Starting sync…', async () => { await api.request('start', { region }); });
  })();
  const doPreview = () => void act('Preparing preview…', async () => {
    const r = await api.request('snapshot') as { text: string; account: string; region: 'global' | 'asia' };
    const linked = useApp.getState().account.settings.accountSyncIdentity;
    if (linked && (linked.account !== r.account || linked.region !== r.region)) throw new Error('This profile belongs to a different game account. Add or open another profile (Profiles page) for it.');
    if (await confirm({ title: 'Preview this account?', body: `Account ${r.account} (${r.region}). Only import into this account’s inventory. Use another profile for a different game account. The next screen lets you review changes; nothing has been imported yet.`, confirmLabel: 'Preview import' })) props.onSnapshot(r.text, `Game sync (${r.region})`, { account: r.account, region: r.region });
  });
  // IE1/IE2: the five steps as a stepper, and one button that always offers the next step.
  const certOk = !!(status?.trusted || status?.consented);
  const captured = !!status?.capture?.complete && !status.capture.error;
  const stepsDone = [!!status?.engine, certOk, !!status?.running || captured, captured];
  const nextIdx = stepsDone.findIndex((d) => !d);
  const next: { label: string; run?: () => void; disabled?: boolean } = !status ? { label: 'Checking sync…', disabled: true }
    : !status.engine ? { label: status.oldEngine || status.outdatedEngine ? 'Update sync component' : 'Install sync component', run: doInstall }
    : status.running ? (captured ? { label: 'Stop & preview', run: doPreview, disabled: otherProfileCapture } : { label: 'Waiting for game data…', disabled: true })
    : captured && !otherProfileCapture ? { label: 'Preview captured account', run: doPreview }
    : !certOk ? { label: 'Set up certificate', run: () => setDisclosure(true) }
    : status.routingPresent ? (notAdmin ? { label: 'Restart as administrator', run: doRestartAdmin } : { label: 'Stop / repair routing first', run: () => void act('Stopping and restoring routing…', async () => { warnRouting(await api.request('stop')); }) })
    : noRegion ? { label: 'Choose your server first', disabled: true }
    : notAdmin ? { label: 'Restart as administrator', run: doRestartAdmin }
    : { label: 'Start sync', run: doStart };
  return <div className="card stack" style={{ marginBottom: 16 }} data-testid="account-sync">
    <div className="row wrap"><h2 style={{ margin: 0 }}>Sync from game</h2><button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setDisclosure(true)} data-testid="sync-disclaimer">Disclaimer &amp; certificate removal</button></div>
    <p className="small muted" style={{ margin: 0 }}>Import your characters, partners and fragments from the game. Start sync before launching the game, then stop when your account appears and review the preview. Your inventory changes only after you confirm the import below.</p>
    <ol className="stepper small" data-testid="sync-stepper">
      <li className={stepsDone[0] ? 'done' : nextIdx === 0 ? 'current' : ''} data-testid="sync-step-1" data-done={stepsDone[0] ? 'yes' : 'no'}><span className="step-mark">{stepsDone[0] ? '✓' : 1}</span><span>Press Install sync component the first time. Download and verification details are below.</span></li>
      <li className={stepsDone[1] ? 'done' : nextIdx === 1 ? 'current' : ''} data-testid="sync-step-2" data-done={stepsDone[1] ? 'yes' : 'no'}><span className="step-mark">{stepsDone[1] ? '✓' : 2}</span><span>Read the disclaimer and set up this app’s separate certificate.</span></li>
      <li className={stepsDone[2] ? 'done' : nextIdx === 2 ? 'current' : ''} data-testid="sync-step-3" data-done={stepsDone[2] ? 'yes' : 'no'}><span className="step-mark">{stepsDone[2] ? '✓' : 3}</span><span>Choose your server, restart the optimizer as administrator, then Start sync and launch the game.</span></li>
      <li className={stepsDone[3] ? 'done' : nextIdx === 3 ? 'current' : ''} data-testid="sync-step-4" data-done={stepsDone[3] ? 'yes' : 'no'}><span className="step-mark">{stepsDone[3] ? '✓' : 4}</span><span>Wait for inventory and characters, then Stop &amp; preview. Review and apply the import below.</span></li>
      <li><span className="step-mark">5</span><span>Each preview is also saved in the <b>CZN-Optimizer-Snapshots</b> folder next to the app, with the profile's name in the file name; <b>Choose file…</b> under Import opens there, to import an earlier sync again.</span></li>
    </ol>
    <div className="row wrap" style={{ gap: 8 }}>
      <label className="small" htmlFor="sync-region"><b>Your server</b></label>
      <select id="sync-region" className={`select sm${noRegion ? ' needs-choice' : ''}`} value={region} disabled={!!busy || status?.running} onChange={e => setRegion(e.target.value)} data-testid="sync-region">
        {noRegion && <option value="" disabled>Choose your server…</option>}
        <option value="global">Global</option>
        <option value="asia">Asia</option>
      </select>
      <span className="small muted">The server your game account plays on. Sync listens only to that server, so players on either server get their own data.</span>
    </div>
    <div className="row wrap"><button className="btn primary sync-next" disabled={!!busy || next.disabled || !next.run} onClick={() => next.run?.()} data-testid="sync-next">{next.label}</button><span className="small muted">The button always offers the next step. The single steps are under Advanced.</span></div>
    <details className="small" data-testid="sync-sources">
      <summary style={{ cursor: 'pointer' }}>Where the component comes from</summary>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <span>Only from two official servers, over HTTPS, and every file is checked against the SHA-256 checksum listed below before it is used (the list is built into this app). Nothing else is downloaded, and nothing is installed outside this app's <code>account-sync</code> folder.</span>
        <span>• <b>python.org</b>: the official Windows embeddable Python {engineManifest.version.split('Python ')[1]} (Python Software Foundation).</span>
        <span>• <b>files.pythonhosted.org</b> (PyPI, the official Python package index): mitmproxy {engineManifest.version.split(',')[0].replace('mitmproxy ', '')} and the {engineManifest.wheels.length - 1} packages it needs.</span>
        <span className="muted">Left out on purpose: mitmproxy-windows and pydivert, which contain the WinDivert driver that Windows Defender flags. This app's sync never uses it.</span>
        <details>
          <summary style={{ cursor: 'pointer' }}>All {engineManifest.wheels.length + 1} files with their checksums</summary>
          <table className="tbl small" style={{ marginTop: 6 }}>
            <thead>
              <tr>
                <th>File</th>
                <th>Version</th>
                <th>From</th>
                <th>SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {[{ name: 'Python (embeddable)', version: engineManifest.version.split('Python ')[1], url: engineManifest.python.url, sha256: engineManifest.python.sha256 }, ...engineManifest.wheels].map((w) => (
                <tr key={w.url}>
                  <td>{w.name}</td>
                  <td>{w.version}</td>
                  <td className="ellipsis" style={{ maxWidth: 160 }} title={w.url}>{new URL(w.url).host}</td>
                  <td className="mono tiny" style={{ wordBreak: 'break-all' }}>{w.sha256}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </details>
    {window.czno?.app?.openSnapshotsFolder && <div><button className="btn sm" onClick={() => void window.czno!.app.openSnapshotsFolder!()} title="Opens the CZN-Optimizer-Snapshots folder next to the app" data-testid="sync-open-snapshots">Open saved sync files</button>
      <span className="small muted" style={{ marginLeft: 8 }} data-testid="sync-snapshot-note">
        {typeof status?.snapshotCopies === 'number' ? `${status.snapshotCopies} ${status.snapshotCopies === 1 ? 'copy' : 'copies'} saved. ` : ''}The 10 latest game sync copies are kept here. Choose one under Import to preview it again. These files contain your game account ID. Keep them private.
      </span></div>}
    <details className="small" data-testid="sync-advanced">
      <summary style={{ cursor: 'pointer' }}>Advanced</summary>
      <div className="stack" style={{ marginTop: 8 }}>
    <div className="row wrap" style={{ gap: 8 }}>
      <button className="btn sm" disabled={!!busy || status?.engine || status?.running} onClick={doInstall} data-testid="sync-install">{status?.engine ? 'Component installed' : (status?.oldEngine || status?.outdatedEngine) ? 'Update sync component' : 'Install sync component'}</button>
      <span className="small">Certificate: {status?.trusted ? 'installed for this Windows user (removed when sync stops)' : status?.consented ? 'added only while sync runs' : 'not installed'}</span>
      {!status?.trusted && !status?.consented && <button className="btn sm" disabled={!!busy || !status?.engine} onClick={() => setDisclosure(true)}>Set up certificate</button>}
      <button className={`btn sm${notAdmin ? ' primary' : ''}`} disabled={!!busy || status?.running || restartNeedsRegion} title={restartNeedsRegion ? 'Choose your server first' : undefined} onClick={doRestartAdmin} data-testid="sync-restart-admin">Restart as administrator</button>
    </div>
    <div className="row wrap" style={{ gap: 8 }}>
      <button className="btn sm primary" disabled={!!busy || noRegion || !(status?.trusted || status?.consented) || status.running || status.routingPresent || notAdmin} title={noRegion ? 'Choose your server first' : undefined} onClick={doStart} data-testid="sync-start">Start sync</button>
      <button className="btn sm primary" disabled={!!busy || !status?.capture?.complete || !!status.capture.error || otherProfileCapture} onClick={doPreview} data-testid="sync-preview">{status?.running ? 'Stop & preview' : 'Preview captured account'}</button>
      <button className="btn sm" disabled={!!busy} onClick={() => void act('Stopping and restoring routing…', async () => { warnRouting(await api.request('stop')); })} data-testid="sync-stop">Stop / repair routing</button>
      <button className="btn sm" disabled={!!busy} onClick={() => void forceEnd()} title="Ends this app's own sync processes that are stuck or hidden (in any copy of the app), removes the game-server redirect and this app's certificate" data-testid="sync-force-end">Force end sync</button>
    </div>
      </div>
    </details>
    {notAdmin && !status?.running && <Callout kind="info"><span data-testid="sync-admin-hint">Starting sync needs administrator rights{restartNeedsRegion ? '; choose your server above first' : ''}. <button className="btn sm primary" disabled={!!busy || restartNeedsRegion} onClick={doRestartAdmin} data-testid="sync-admin-inline">Restart as administrator</button> Nothing is added to Windows until you press Start sync in the administrator copy.</span></Callout>}
    {status?.running && <Callout kind="info">Sync running. Launch the game now; do not run another capture tool or switch accounts. {status.capture ? `${status.capture.pieces} fragments, ${status.capture.characters} character/partner entries received.` : 'Waiting for account data…'}</Callout>}
    {!status?.running && status?.routingPresent && <Callout kind="warn">Routing from an interrupted sync is still present. Restart as administrator and press Stop / repair routing before opening the game.</Callout>}
    {status?.capture?.error && <Callout kind="warn">{status.capture.error}</Callout>}
    {otherProfileCapture && <Callout kind="info">The waiting capture was made in the profile "{status!.captureProfile}". Open that profile to import it, or start a new sync here.</Callout>}
    {!status?.engine && status?.oldEngine && <Callout kind="warn" title="Update the sync component">Windows Defender now blocks the old sync engine (mitmproxy's mitmdump.exe) as "Trojan:Win64/WinDivert", because it contains the WinDivert network driver, which malware also uses. This app's sync never used WinDivert. Press <b>Update sync component</b>: the new engine is the same mitmproxy, run by the official Python from python.org, without WinDivert.</Callout>}
    {!status?.engine && status?.outdatedEngine && <Callout kind="warn" title="Update the sync component">A security update for the sync component is available (newer mitmproxy and Python with fixes). Press <b>Update sync component</b>; your sync certificate and settings are kept.</Callout>}
    {blockedByAntivirus(error) && <Callout kind="bad" title="Windows Defender blocked the sync engine">Defender blocked the old sync engine (it contains the WinDivert driver). Press <b>Update sync component</b> to install the new engine without it.</Callout>}
    {busy && <p className="small">{busy}</p>}{error && <Callout kind="warn">{error}{/another account sync is active|still stopping/i.test(error) ? ' If no sync is really running (for example after the app was closed mid-sync), press Force end sync.' : ''}</Callout>}
    {disclosure && <Modal title="Sync from game: disclaimer and removal" onClose={() => setDisclosure(false)} size="wide" testId="sync-disclosure" footer={<button className="btn" onClick={() => setDisclosure(false)}>Close</button>}>
      <div className="stack small">
        <Callout kind="warn">Optional HTTPS interception changes Windows certificate trust and redirects the selected game server to a local proxy. STOVE’s Terms of Service prohibit programs not provided or authorized by Smilegate, so using it could get your game account restricted or permanently banned, and a game update may stop it working. Only enable it if you understand and accept this.</Callout>
        <p>The proxy listens only on this PC. Captured inventory and characters stay in your data folder. It does not send gameplay commands, ask for your password or upload your account. Private certificate keys must never be shared: do not upload the account-sync folder or a data-folder copy while its certificate is trusted. Ordinary exported JSON backups do not contain the certificate.</p>
        <p>This app creates and manages its own certificate. Certificates from other capture apps stay in place. Closing normally stops capture and restores this app’s routing. After a crash, use Stop / repair routing if the game cannot connect.</p>
        <label className="row"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} data-testid="sync-accept" />I understand the trust and routing changes and want to enable Sync from game.</label>
        <button className="btn primary" disabled={!accepted || !!busy || !status?.engine || status?.running} onClick={() => void (async () => (await requireConsent('sync')) && act('Setting up this app certificate…', async () => { await api.request('trust', { accepted: true }); }))()} data-testid="sync-trust">Accept and set up this app’s certificate</button>
        <h3 style={{ marginBottom: 0 }}>Safely remove the certificate</h3>
        <ol><li>Press Stop / repair routing and close the game. If routing repair needs permission, restart this app as administrator.</li><li>Press Remove this app’s certificate below. It removes only the exact certificate this app generated, verifies removal and deletes its known private certificate files.</li><li>To check manually: press Win+R, enter <b>certmgr.msc</b>, open <b>Trusted Root Certification Authorities → Certificates</b>, and compare the certificate’s Details → Thumbprint with the value below. Delete only that exact matching certificate.</li><li>If you previously imported that same certificate into Local Computer, also inspect <b>certlm.msc</b> as administrator and remove only the matching thumbprint there. Other capture apps may need their own certificates; do not delete certificates simply because they share the mitmproxy name.</li></ol>
        <p>App certificate thumbprint: <code data-testid="sync-thumbprint">{status?.thumbprint || 'No app certificate generated yet'}</code></p>
        <button className="btn danger" disabled={!!busy || status?.running} onClick={() => void act('Removing this app certificate…', async () => {
          if (await confirm({ title: 'Remove this app’s certificate?', body: 'Sync will be disabled. Only this app’s exact certificate is removed; other capture tools’ certificates remain.', confirmLabel: 'Remove certificate', danger: true })) {
            warnRouting(await api.request('remove')); setAccepted(false);
            useUi.getState().toast(status?.trusted ? "This app's certificate was removed and its private files deleted." : "Done: this app's certificate is not installed (nothing was trusted), and its private files are deleted.", 'success');
          }
        })} data-testid="sync-remove">Remove this app’s certificate</button>
        <p>License notices are stored with the optional sync component. Credits are in Game data → Sources.</p>
      </div>
    </Modal>}
  </div>;
}
