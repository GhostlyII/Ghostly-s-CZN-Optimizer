import { ClipboardCopy, Download, FileJson, FileSpreadsheet, MoreHorizontal, ScanText, Undo2, Upload } from 'lucide-react';
import { nudgeGoodMoment } from '../nudges';
import { useEffect, useMemo, useRef, useState } from 'react';
import { IMPORT_CSV_EXAMPLE as CSV_EXAMPLE, IMPORT_JSON_EXAMPLE as JSON_EXAMPLE } from '../../domain/io/examples';
import { buildExport, exportFileName, inventoryToCsv, type ExportKind } from '../../domain/io/exportFormat';
import { hasImportChanges, IMPORT_MAX_BYTES, importTooBigMessage as tooBig, planImport, previewForMode, previewPartnerCount, type ImportOptions, type ImportPlan, type ImportSummary } from '../../domain/io/importer';
import { parseFragmentText, type OcrDraft } from '../../domain/io/ocrText';
import { planShareImport } from '../../domain/io/shareImport';
import { lastSyncChanges, rememberSyncChanges, summarizeSyncChanges, type SyncChanges } from '../../domain/io/syncSummary';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { Callout, InfoTip, MoreMenu, Seg, SetBadge, SlotBadge, Toggle } from '../components/common';
import { PageSubtitle } from '../components/PageSubtitle';
import { FragmentEditor } from '../components/FragmentEditor';
import { AccountSyncPanel } from '../components/AccountSync';
import { SyncReminder } from '../components/SyncReminder';
import { fmtAgo, fmtDate, fmtStat, plural } from '../format';
import { backupNudge, fmtBytes, importChange, importRegion, importSource, SOURCE_TEXT, type ImportSource } from '../phase4/importMeta';
import { forgetLastImport, rememberLastImport, undoableImport } from '../phase4/undoImport';
import '../styles/phase4.css';
import '../styles/miscBeta2.css';

const STATUS_LABEL: Record<ImportPlan['items'][number]['status'], { text: string; cls: string }> = {
  new: { text: 'new', cls: 'ok' },
  update: { text: 'update', cls: 'info' },
  unchanged: { text: 'already have', cls: '' },
  identical: { text: 'same stats as one you have', cls: 'warn' },
  invalid: { text: 'invalid', cls: 'bad' },
};

async function saveText(name: string, text: string): Promise<boolean> {
  if (window.czno) return !(await window.czno.files.saveText(name, text)).canceled;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

/**
 * Plain names for import formats (the owner, 2026-10-24: "why does it say hub-czn?"). Sync from game delivers the
 * game's account data in the same layout hub-czn exports, so both share the internal name "hub-czn".
 */
const FORMAT_LABEL: Record<string, string> = {
  'hub-czn': 'account data',
  'screen-scan': 'Game Reader',
  'czno-backup': 'full backup',
  'czno-inventory': 'inventory file',
  'czno-profiles': 'build types & character settings',
  'czno-loadouts': 'saved builds file',
  'account-file': 'data file',
  'simple-json': 'JSON list',
  csv: 'CSV',
};
function formatLabel(format: string, fileName: string): string {
  if (format === 'hub-czn' && fileName.startsWith('Game sync')) return 'Sync from game';
  return FORMAT_LABEL[format] ?? format;
}

export function ImportPage() {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const applyImportPlan = useApp((s) => s.applyImportPlan);
  const toast = useUi((s) => s.toast);
  const confirm = useUi((s) => s.confirm);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [syncIdentity, setSyncIdentity] = useState<{ account: string; region: 'global' | 'asia' }>();
  const [error, setError] = useState<string | null>(null);
  const [opts, setOpts] = useState<ImportOptions>({ mode: 'merge', identical: 'skip', importEquipment: true });
  const [summary, setSummary] = useState<ImportSummary | null>(() => undoableImport(useApp.getState().account)?.summary ?? null);
  /** New and upgraded pieces of the last account sync: memory only, never saved (Q35). */
  const [syncChanges, setSyncChanges] = useState<SyncChanges | null>(lastSyncChanges);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [ocrText, setOcrText] = useState('');
  const [ocrDraft, setOcrDraft] = useState<OcrDraft | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [lastImport, setLastImport] = useState<string | null>(() => undoableImport(useApp.getState().account)?.fileName ?? null);
  const [exportedAt, setExportedAt] = useState<Record<string, string>>({});
  const [historyFilter, setHistoryFilter] = useState<'all' | ImportSource>('all');
  const lastBackupAt = useApp((s) => s.account.settings.lastManualBackupAt);
  const restoreFromJson = useApp((s) => s.restoreFromJson);
  const adapter = useApp((s) => s.adapter);
  // IE4: size of the files an export would write (computed from the same data the export uses).
  const exportSizes = useMemo(() => {
    const size = (kind: ExportKind) => new Blob([JSON.stringify(buildExport(kind, account, gd), null, 2)]).size;
    return { backup: size('backup'), inventory: size('inventory') };
  }, [account, gd]);

  const doExport = async (kind: ExportKind) => {
    const text = JSON.stringify(buildExport(kind, account, gd), null, 2);
    if (await saveText(exportFileName(kind), text)) {
      toast(kind === 'share' ? 'Exported a file for a friend (no account data in it).' : `Exported ${kind}.`, 'success');
      setExportedAt((m) => ({ ...m, [kind]: new Date().toISOString() }));
      if (kind === 'backup') useApp.getState().updateSettings({ lastManualBackupAt: new Date().toISOString() });
    }
  };

  const copyExport = async (kind: ExportKind) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(buildExport(kind, account, gd), null, 2));
      toast(`Copied the ${kind === 'backup' ? 'full backup' : 'inventory'} to the clipboard.`, 'success');
    } catch (err) {
      toast(`Could not copy: ${(err as Error).message}`, 'error');
    }
  };

  const loadFile = async (f: File) => {
    if (f.size > IMPORT_MAX_BYTES) { setPlan(null); setSummary(null); setError(tooBig(f.name)); }
    else loadText(await f.text(), f.name);
  };

  const pendingDrop = useUi((s) => s.pendingDropFile);
  useEffect(() => {
    if (!pendingDrop) return;
    useUi.getState().setPendingDropFile(null);
    void loadFile(pendingDrop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDrop]);

  /** IE8: undo = restore the safety copy the import made first, through the normal restore path (which saves a copy of the current data too). */
  const undoImport = async () => {
    if (!adapter || !lastImport) return;
    const list = await adapter.listBackups();
    const b = list.filter((x) => (x.kind === 'pre-import' || x.kind === 'pre-restore') && x.label === `before importing ${lastImport}`).sort((a, c) => c.createdAt.localeCompare(a.createdAt))[0];
    if (!b) return toast('The safety copy of this import was not found. Use Settings → Backups.', 'error');
    if (!(await confirm({ title: 'Undo this import?', body: `Your data goes back to the safety copy made before the import (${fmtDate(b.createdAt)}). A safety copy of the current data is saved first.`, confirmLabel: 'Undo import', danger: true }))) return;
    const r = await adapter.readBackup(b.id);
    if (!r.ok) return toast(r.error, 'error');
    const res = await restoreFromJson(r.json, b.id);
    if (res.ok) { setSummary(null); setLastImport(null); forgetLastImport(); toast('Import undone.', 'success'); } else toast(res.error, 'error');
  };

  const loadText = (text: string, name: string, identity?: { account: string; region: 'global' | 'asia' }) => {
    setSyncIdentity(identity);
    setSummary(null);
    setError(null);
    if (text.length > IMPORT_MAX_BYTES) {
      setPlan(null);
      setError(tooBig(name));
      return;
    }
    const res = /"kind"\s*:\s*"share"/.test(text.slice(0, 600)) ? planShareImport(gd, account, text, name) : planImport(gd, account, text, name);
    if (!res.ok) {
      setPlan(null);
      setError(res.error);
      return;
    }
    setPlan(res.plan);
    setOpts({ mode: res.plan.fullAccount ? 'restore-backup' : 'merge', identical: 'skip', importEquipment: res.plan.format !== 'csv' && res.plan.format !== 'simple-json' ? true : false });
  };

  const choose = async () => {
    if (window.czno) {
      const r = await window.czno.files.openText('snapshots');
      if (r.canceled) return;
      if (r.error || r.text === undefined) return setError(r.error ?? 'Could not read the file.');
      loadText(r.text, r.name ?? 'file');
    } else fileRef.current?.click();
  };

  const apply = async () => {
    if (!plan) return;
    if (opts.mode !== 'merge') {
      const ok = await confirm({
        title: opts.mode === 'restore-backup' ? 'Restore this backup?' : 'Replace your whole inventory?',
        body:
          opts.mode === 'restore-backup'
            ? 'All current data (inventory, characters, saved builds, settings) will be replaced by the backup. A safety copy of your current data is saved first.'
            : 'Your current fragments will be replaced by the ones in this file. A safety copy is saved first.',
        confirmLabel: opts.mode === 'restore-backup' ? 'Restore' : 'Replace',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      const changes = plan.format === 'hub-czn' && opts.mode === 'merge' ? summarizeSyncChanges(plan, account.inventory, (st) => gd.statById[st]?.label ?? st) : null;
      const s = await applyImportPlan(plan, opts);
      if (changes) {
        rememberSyncChanges(changes);
        setSyncChanges(changes);
      }
      if (syncIdentity) useApp.getState().updateSettings({ accountSyncIdentity: syncIdentity });
      setSummary(s);
      setLastImport(plan.fileName);
      rememberLastImport(plan.fileName, s, useApp.getState().account);
      setPlan(null);
      toast(`Import done: ${s.added} added, ${s.updated} updated, ${s.skipped} skipped.`, 'success');
      nudgeGoodMoment();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const view = useMemo(() => (plan ? previewForMode(plan, opts.mode) : null), [plan, opts.mode]);
  const items = useMemo(() => (view ? view.items.filter((i) => statusFilter === 'all' || i.status === statusFilter) : []), [view, statusFilter]);
  // Undo is offered only while nothing the safety copy covers has changed since the import.
  const undoAvailable = !!lastImport && !!undoableImport(account);

  return (
    <div className="page" data-testid="page-import">
      <div className="page-head">
        <div>
          <h1>Import / Export</h1>
          <PageSubtitle short="Sync your account or move data as files." more="Nothing is changed until you confirm an import, and a safety copy is saved first." />
        </div>
      </div>
      <SyncReminder />
      <AccountSyncPanel onSnapshot={loadText} />
      {syncChanges && (
        <div className="card stack" style={{ marginTop: 12 }} data-testid="sync-changes">
          <div className="card-head">
            <h2>What the last sync changed</h2>
            <button className="btn ghost sm" onClick={() => { rememberSyncChanges(null); setSyncChanges(null); }} data-testid="sync-changes-hide">
              Hide
            </button>
          </div>
          <p className="small muted" style={{ margin: 0 }} data-testid="sync-changes-summary">
            {syncChanges.source}, {fmtAgo(syncChanges.at)}: {plural(syncChanges.added.length, 'new piece')}, {plural(syncChanges.upgraded.length, 'upgraded piece')}. This list is kept in memory only: it is not saved and is gone when the app closes.
          </p>
          {syncChanges.added.length + syncChanges.upgraded.length > 0 && (
            <div style={{ maxHeight: 300, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>What</th>
                    <th>Slot</th>
                    <th>Set</th>
                    <th>Main</th>
                    <th>Change</th>
                  </tr>
                </thead>
                <tbody>
                  {[...syncChanges.upgraded.map((u) => ({ kind: 'upgraded', f: u.after, text: u.changes.join(', ') || 'changed' })), ...syncChanges.added.map((f) => ({ kind: 'new', f, text: `new, level ${f.level}` }))].slice(0, 200).map((r, i) => (
                    <tr key={`${r.kind}-${r.f.id}-${i}`} data-testid={`sync-change-${r.kind}`}>
                      <td><span className={`badge ${r.kind === 'new' ? 'ok' : 'info'}`}>{r.kind}</span></td>
                      <td><SlotBadge slot={r.f.slot} showName={false} /></td>
                      <td><SetBadge setId={r.f.setId} /></td>
                      <td className="nowrap">{`${gd.statById[r.f.mainStat.stat]?.label} ${fmtStat(gd, r.f.mainStat.stat, r.f.mainStat.value)} +${r.f.level}`}</td>
                      <td className="small">{r.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      <div className="grid cols-2">
        <div className="card stack" style={{ order: 2 }}>
          <h2 style={{ margin: 0 }}>
            <Upload size={15} style={{ verticalAlign: -2 }} /> Export
          </h2>
          {/* 5.0.135 -> 5.0.136 comfy round 2: Full backup and its copy stay visible; every other export is in "Other exports". */}
          <div className="row wrap">
            <button className="btn primary" onClick={() => void doExport('backup')} data-testid="export-backup">
              <FileJson size={14} /> Full backup (.json)
            </button>
            <InfoTip>A full backup contains this profile's fragments, characters, partners, saved builds, custom build types and settings, including shared settings. Other profiles, pictures and sync files need a separate data-folder backup.</InfoTip>
            <button className="btn" onClick={() => void copyExport('backup')} data-testid="export-copy-backup"><ClipboardCopy size={13} /> Copy full backup</button>
            <MoreMenu
              label={<><MoreHorizontal size={13} /> Other exports</>}
              testId="export-more"
              className="btn"
            >
              <button role="menuitem" className="menu-item" onClick={() => void doExport('inventory')}>
                <b><FileJson size={14} /> Inventory (.json)</b>
                <span className="small muted">Your fragments only</span>
              </button>
              <button
                role="menuitem"
                className="menu-item"
                onClick={async () => {
                  if (await saveText(exportFileName('inventory', 'csv'), inventoryToCsv(gd, account.inventory))) toast('Exported CSV.', 'success');
                }}
              >
                <b><FileSpreadsheet size={14} /> Inventory (.csv)</b>
                <span className="small muted">Your fragments only; opens in Excel or Google Sheets</span>
              </button>
              <button role="menuitem" className="menu-item" onClick={() => void doExport('profiles')}>
                <b>Build types & character settings</b>
              </button>
              <button role="menuitem" className="menu-item" onClick={() => void doExport('loadouts')}>
                <b>Saved builds</b>
              </button>
              <button role="menuitem" className="menu-item" onClick={() => void doExport('share')} title="Pieces, saved builds and build types without anything that identifies your account" data-testid="export-share">
                <b>Export for a friend</b>
                <span className="small muted">No game ID, account or settings; safe to send</span>
              </button>
              <button role="menuitem" className="menu-item" onClick={() => void copyExport('inventory')} data-testid="export-copy-inventory">
                <b><ClipboardCopy size={13} /> Copy inventory</b>
                <span className="small muted">Your fragments only</span>
              </button>
            </MoreMenu>
            <InfoTip><b>Export for a friend</b> is a file you can send: your pieces, saved builds and custom build types, with no game ID, Sync account, import history, partners, character progress, notes, settings or who wears what. The names of your custom build types and saved builds are included, but their notes are not. Your friend imports it on this page like any other file.</InfoTip>
          </div>
          <div className="row wrap small" data-testid="export-info" style={{ gap: 12 }}>
            <span>Full backup ≈ <b data-testid="export-size-backup">{fmtBytes(exportSizes.backup)}</b> · last saved {exportedAt.backup ? fmtAgo(exportedAt.backup) : fmtAgo(lastBackupAt)}</span>
            <span>Inventory ≈ <b>{fmtBytes(exportSizes.inventory)}</b>{exportedAt.inventory ? ` · last saved ${fmtAgo(exportedAt.inventory)}` : ''}</span>
          </div>
          {backupNudge(lastBackupAt) && <Callout kind="warn"><span data-testid="backup-nudge">{backupNudge(lastBackupAt)}</span></Callout>}
        </div>
        <div className="card stack" style={{ order: 1 }}>
          <h2 style={{ margin: 0 }}>
            <Download size={15} style={{ verticalAlign: -2 }} /> Import
          </h2>
          <div
            className={`dropzone${dragOver ? ' over' : ''}`}
            data-testid="import-dropzone"
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) void loadFile(f); }}
          >
            <div className="small muted" style={{ marginBottom: 6 }}>Choose or drop a backup or inventory file (.json or .csv). You will see a preview of the changes before anything is applied.</div>
            <button className="btn primary" onClick={() => void choose()} data-testid="import-choose">
              Choose file…
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              style={{ display: 'none' }}
              data-testid="import-file-input"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) await loadFile(f);
                e.target.value = '';
              }}
            />
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Accepts: Ghostly’s CZN Optimizer exports and backups, the data file (account.json), a simple JSON list of fragments, or CSV with the same columns as the CSV export. Nothing changes until you press Apply in the preview.
          </p>
          <details className="help small" data-testid="import-format-help">
            <summary>File formats and examples</summary>
            <div className="stack" style={{ marginTop: 8, gap: 8 }}>
              <span>
                <b>JSON list</b> - one object per fragment. Names are matched loosely: slot as I-VI, 1-6 or Shock/Suppression/Denial/Ideal/Desire/Imagination; set and character by name; stats such as ATK, ATK%, Crit Chance, Crit DMG, Extra DMG,
                Passion DMG. Optional: equippedBy, reservedFor, locked, favorite, tags, notes, id.
              </span>
              <pre className="code">{JSON_EXAMPLE}</pre>
              <span>
                <b>CSV</b> - a header row with these columns (only slot, set, rarity, level, main_stat and main_value are required). Exporting your inventory as CSV gives a ready-made template.
              </span>
              <pre className="code">{CSV_EXAMPLE}</pre>
              <span>Values are taken exactly as written; rows with unknown names or missing numbers are listed as invalid in the preview and are not imported.</span>
            </div>
          </details>
          {error && <Callout kind="bad">{error}</Callout>}
          {summary && (
            <Callout kind="ok" title="Import finished">
              {summary.added} added, {summary.updated} updated, {summary.skipped} skipped, {summary.invalid} invalid
              {summary.profiles ? `, ${summary.profiles} build types` : ''}
              {summary.loadouts ? `, ${summary.loadouts} saved builds` : ''}.{summary.messages.map((m) => ` ${m}`)}
              {undoAvailable && adapter && (
                <div style={{ marginTop: 6 }}><button className="btn sm" onClick={() => void undoImport()} data-testid="import-undo"><Undo2 size={13} /> Undo import</button></div>
              )}
            </Callout>
          )}
        </div>
      </div>

      {plan && (
        <div className="card" style={{ marginTop: 16 }} data-testid="import-preview">
          <div className="card-head">
            <h2>Preview: {plan.fileName}</h2>
            <span className="badge">{formatLabel(plan.format, plan.fileName)}</span>
            {plan.migratedFrom !== null && plan.migratedFrom !== undefined && <span className="badge warn" title={`Save format v${plan.migratedFrom}. The app updated the copy shown in this preview. Your profile changes only when you import, replace or restore.`}>Older save format loaded for preview</span>}
          </div>
          {plan.messages.map((m) => (
            <p key={m} className="small muted">
              {m}
            </p>
          ))}
          <div className="small" data-testid="import-counts">
            <b>{plural(view!.counts.total, 'piece')}</b> in the file: {view!.counts.new} new, {view!.counts.update} to update, {view!.counts.unchanged} already have, {view!.counts.identical} same stats, {view!.counts.invalid} invalid
            {' · '}{plural(Object.keys(plan.characters ?? {}).length, 'character')} with settings{' · '}{plural(previewPartnerCount(plan, opts.mode), 'partner')}.
          </div>
          {!!Object.keys(plan.characters ?? {}).length && <p className="small muted">Character settings: {Object.keys(plan.characters!).length}. These can be imported even when no fragments change.</p>}
          {!!plan.partners?.length && <p className="small muted">Partner cards: {plan.partners.length}. Roster, progression and partner changes are included in this preview.</p>}
          <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
            {(['all', 'new', 'update', 'unchanged', 'identical', 'invalid'] as const).map((s) => (
              <button key={s} className={`chip ${statusFilter === s ? 'on' : ''}`} onClick={() => setStatusFilter(s)}>
                {s === 'all' ? `All ${view!.counts.total}` : `${STATUS_LABEL[s].text} ${view!.counts[s]}`}
              </button>
            ))}
            {plan.customProfiles?.length ? <span className="badge">{plural(plan.customProfiles.length, 'profile')}</span> : null}
            {plan.loadouts?.length ? <span className="badge">{plural(plan.loadouts.length, 'loadout')}</span> : null}
          </div>
          {plan.partners && plan.partners.length > 0 && (
            <div className="stack tight" style={{ marginBottom: 10 }} data-testid="import-partners">
              <b className="small">
                Partners: {plan.partners.filter((p) => p.status === 'new').length} new, {plan.partners.filter((p) => p.status === 'update').length} updated, {plan.partners.filter((p) => p.status === 'unchanged').length} unchanged
                {plan.partnerAssignments ? ` · ${Object.keys(plan.partnerAssignments).length} equipped-partner assignment(s)` : ''}
              </b>
              <div className="row wrap" style={{ gap: 6 }}>
                {plan.partners.map((p) => (
                  <span key={p.incoming.id} className={`chip static ${p.status === 'unchanged' ? 'faint' : ''}`}>
                    {gd.partnerById[p.incoming.partnerId]?.name} Lv {p.incoming.level} E{p.incoming.limitBreak}
                    <span className="tiny faint"> {p.status}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {plan.items.length > 0 && (
            <div style={{ maxHeight: 360, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Status</th>
                    <th>Slot</th>
                    <th>Set</th>
                    <th>Main</th>
                    <th>Sub-stats</th>
                    <th>Problems</th>
                  </tr>
                </thead>
                <tbody>
                  {items.slice(0, 500).map((it) => (
                    <tr key={it.index}>
                      <td className="faint">{it.index + 1}</td>
                      <td>
                        <span className={`badge ${STATUS_LABEL[it.status].cls}`}>{STATUS_LABEL[it.status].text}</span>
                      </td>
                      <td>{it.status !== 'invalid' && <SlotBadge slot={it.incoming.slot} showName={false} />}</td>
                      <td>{it.status !== 'invalid' && <SetBadge setId={it.incoming.setId} />}</td>
                      <td className="nowrap">{it.status !== 'invalid' && `${gd.statById[it.incoming.mainStat.stat]?.label} ${fmtStat(gd, it.incoming.mainStat.stat, it.incoming.mainStat.value)} +${it.incoming.level}`}</td>
                      <td className="small muted">{it.status !== 'invalid' && it.incoming.substats.map((s) => `${gd.statById[s.stat]?.label} ${fmtStat(gd, s.stat, s.value)}`).join(' · ')}</td>
                      <td className="small">
                        {it.errors.map((e) => (
                          <div key={e} className="neg">
                            {e}
                          </div>
                        ))}
                        {it.warnings.map((w) => (
                          <div key={w} className="warn-text">
                            {w}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {items.length > 500 && <p className="small muted" style={{ padding: 8 }}>Showing the first 500 rows.</p>}
            </div>
          )}
          <div className="stack" style={{ marginTop: 12 }}>
            <div className="row wrap">
              <span className="small" style={{ width: 120 }}>What to do</span>
              <Seg
                size="sm"
                value={opts.mode}
                onChange={(m) => setOpts({ ...opts, mode: m })}
                options={[
                  ...(plan.fullAccount ? [{ value: 'restore-backup' as const, label: 'Restore everything from this backup' }] : []),
                  { value: 'merge' as const, label: 'Add / update fragments' },
                  ...(plan.items.length ? [{ value: 'replace-inventory' as const, label: 'Replace my inventory' }] : []),
                ]}
              />
            </div>
            {opts.mode === 'merge' && view!.counts.identical > 0 && (
              <div className="row wrap">
                <span className="small" style={{ width: 120 }}>Same stats</span>
                <Seg size="sm" value={opts.identical} onChange={(v) => setOpts({ ...opts, identical: v })} options={[{ value: 'skip', label: 'Skip (recommended for re-imports)' }, { value: 'add', label: 'Add as separate pieces' }]} />
              </div>
            )}
            {opts.mode !== 'restore-backup' && <Toggle checked={opts.importEquipment} onChange={(v) => setOpts({ ...opts, importEquipment: v })} label='Apply "equipped by" from the file (may unequip pieces already in those slots)' />}
            {view!.counts.invalid > 0 && <Callout kind="warn">{plural(view!.counts.invalid, 'row')} cannot be imported and will be skipped. Fix them in the file and import again if you need them.</Callout>}
            <div className="row">
              <button className="btn" onClick={() => setPlan(null)}>
                Cancel
              </button>
              <button className="btn primary" onClick={() => void apply()} data-testid="import-apply" disabled={!hasImportChanges(plan, opts)}>
                {opts.mode === 'restore-backup' ? 'Restore backup' : opts.mode === 'replace-inventory' ? 'Replace inventory' : 'Import'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid cols-2 import-lower-row" style={{ marginTop: 16 }}>
        <details className="card stack" style={{ alignSelf: 'start' }} data-testid="ocr-advanced">
          <summary style={{ cursor: 'pointer' }}>
            <b>Advanced:</b> <ScanText size={15} style={{ verticalAlign: -2 }} /> From a screenshot (experimental)
          </summary>
          <p className="small muted" style={{ margin: 0 }}>
            This form accepts copied text rather than image files. For live screen reading, use Game Reader. In Windows 11, open your screenshot with the Snipping Tool, click "Text actions" → "Copy all text", and paste it here. Check every value in the editor before saving.
          </p>
          <textarea className="input" style={{ width: '100%', boxSizing: 'border-box' }} rows={6} placeholder={'Ideal\nConqueror\'s Aspect\n+5\nCritical Chance 27%\nCritical Damage 6.4%\nATK 13\n…'} value={ocrText} onChange={(e) => setOcrText(e.target.value)} data-testid="ocr-text" />
          <div className="row">
            <button className="btn" disabled={!ocrText.trim()} onClick={() => setOcrDraft(parseFragmentText(gd, ocrText))} data-testid="ocr-parse">
              Read text and review
            </button>
          </div>
        </details>
        <div className="card import-history-card" data-testid="import-history-card">
          <h2>Import history</h2>
          {account.importHistory.length === 0 ? (
            <p className="muted small">No imports yet.</p>
          ) : (
            <>
              <div className="row wrap" style={{ gap: 6, marginBottom: 8 }} data-testid="history-filter">
                {(['all', 'sync', 'file', 'reader'] as const).map((f) => (
                  <button key={f} className={`chip ${historyFilter === f ? 'on' : ''}`} onClick={() => setHistoryFilter(f)}>
                    {f === 'all' ? 'All' : SOURCE_TEXT[f]}
                  </button>
                ))}
              </div>
              <div className="table-scroll import-history-scroll" data-testid="import-history-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Source</th>
                      <th>File</th>
                      <th className="num">Change</th>
                      <th className="num">Added</th>
                      <th className="num">Updated</th>
                      <th className="num">Skipped</th>
                      <th className="num">Invalid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {account.importHistory.filter((h) => historyFilter === 'all' || importSource(h) === historyFilter).slice(0, 100).map((h) => (
                      <tr key={h.id} data-testid="history-row">
                        <td className="nowrap" title={fmtDate(h.at)}>{fmtAgo(h.at)}</td>
                        <td className="small nowrap">{SOURCE_TEXT[importSource(h)]}{importRegion(h) ? ` · ${importRegion(h)}` : ''}</td>
                        <td style={{ overflowWrap: 'anywhere', minWidth: 160 }}>
                          {h.fileName} <span className="faint">({formatLabel(h.format, h.fileName)})</span>
                        </td>
                        <td className="num" data-testid="history-change">{importChange(h)}</td>
                        <td className="num">{h.added}</td>
                        <td className="num">{h.updated}</td>
                        <td className="num">{h.skipped}</td>
                        <td className="num">{h.errors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="tiny faint" style={{ margin: '6px 0 0' }}>Hover a date for the exact time. Region is shown for Sync from game only; the history does not record how long an import took.</p>
            </>
          )}
        </div>
      </div>
      {ocrDraft && <FragmentEditor draft={ocrDraft} onClose={() => setOcrDraft(null)} onSaved={() => setOcrText('')} />}
    </div>
  );
}
