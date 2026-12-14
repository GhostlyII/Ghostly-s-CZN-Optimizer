import { ArrowLeft, ArrowRight, Check, Image as ImageIcon, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ProfileInfo, ProfileList } from '../../shared/czno-api';
import { useApp } from '../../state/store';
import { useSharedProfiles } from '../../state/profilesStore';
import { forgetLastRuns } from '../../state/results';
import { useUi } from '../../state/ui';
import { Callout, GameImage, Modal } from '../components/common';
import { PageSubtitle } from '../components/PageSubtitle';
import { fmtAgo } from '../format';
import { moveProfile, orderProfiles, pictureChoices, PER_PROFILE, profileFacePath, profileInitial, rememberLastProfile, saveOrder, savedOrder, SHARED, STALE_AFTER_DAYS, staleDays, summarizeAccount } from '../phase4/profileMeta';
import '../styles/phase4.css';
import '../styles/miscBeta2.css';

/** The profile list from the desktop app (null in the browser, where there is one profile). */
export function useProfiles(): [ProfileList | null, () => void] {
  return useSharedProfiles();
}

/** Saves, then opens another profile: the app reloads with that profile's data. */
export async function openProfile(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await useApp.getState().flush();
    const state = useApp.getState();
    if (state.persistenceBlocked || !state.adapter || state.save.state === 'error') {
      return { ok: false, error: state.save.error || 'Save the current profile successfully before switching profiles.' };
    }
    const api = window.czno?.profiles;
    if (!api) return { ok: false, error: 'Profiles need the desktop app.' };
    const res = await api.switch(id);
    if (!res.ok) return res;
    rememberLastProfile(id);
    window.location.reload();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `The profile stayed open: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/**
 * Profiles (the owner, 2026-10-23: "Account Data", one slot by default, "+ Add Account"): one per game account,
 * each with its own inventory, characters, builds, settings, backups and sync link.
 */
export function ProfilesPage() {
  const [list, refresh] = useProfiles();
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const [picking, setPicking] = useState<ProfileInfo | null>(null);
  const [naming, setNaming] = useState<{ id: string | null; name: string } | null>(null);
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const listBackups = useApp((s) => s.listBackups);
  const go = useUi((s) => s.go);
  const [order, setOrder] = useState<string[]>(savedOrder);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  useEffect(() => { void listBackups().then((l) => setLastBackup(l.map((b) => b.createdAt).sort().at(-1) ?? null)).catch(() => setLastBackup(null)); }, [listBackups]);
  const summary = summarizeAccount(account, gd.characters.length);
  const move = (id: string, dir: -1 | 1) => {
    const ids = orderProfiles(list?.profiles ?? [], order).map((p) => p.id);
    const next = moveProfile(ids, id, dir);
    setOrder(next);
    saveOrder(next);
  };
  const desktop = !!window.czno?.profiles;
  const setPicture = async (p: ProfileInfo, picture: ProfileInfo['picture']) => {
    const res = await window.czno!.profiles!.setPicture(p.id, picture ?? null);
    if (!res.ok) return toast(res.error, 'error');
    setPicking(null);
    refresh();
  };
  const circle = (p: ProfileInfo, testId?: string) => {
    const face = profileFacePath(gd, p.picture);
    return (
      <span className={`profile-colour ${face ? 'has-face' : ''}`} style={face ? undefined : { background: 'var(--accent)', color: 'var(--on-accent, #fff)' }} aria-hidden data-testid={testId}>
        {face ? (
          <GameImage path={face} alt="" className="profile-face">
            {profileInitial(p.name)}
          </GameImage>
        ) : (
          profileInitial(p.name)
        )}
      </span>
    );
  };

  const saveName = async () => {
    if (!naming) return;
    const api = window.czno!.profiles!;
    const res = naming.id ? await api.rename(naming.id, naming.name) : await api.create(naming.name);
    if (!res.ok) return toast(res.error, 'error');
    setNaming(null);
    refresh();
    if (!naming.id && 'id' in res) {
      const open = await confirm({ title: `Open "${naming.name.trim()}" now?`, body: 'The new profile starts empty. Your current profile is saved first and stays as it is.', confirmLabel: 'Open it' });
      if (open) {
        const r = await openProfile((res as { id: string }).id);
        if (!r.ok) toast(r.error, 'error');
      }
    }
  };

  return (
    <div className="page" data-testid="page-profiles">
      <div className="page-head">
        <div>
          <h1>Profiles</h1>
          <PageSubtitle short="Use another profile for a separate game account." more="Each profile keeps its own data; a few things are shared by all of them." />
        </div>
      </div>
      <div className="card" data-testid="profile-scope">
        <table className="tbl small">
          <thead><tr><th>Kept per profile</th><th>Shared by every profile</th></tr></thead>
          <tbody>
            {PER_PROFILE.map((x, i) => (
              <tr key={x}><td>{x}</td><td>{SHARED[i] ?? ''}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {desktop && list && (
        <div className="card" data-testid="active-summary" style={{ marginBottom: 12 }}>
          <div className="row wrap" style={{ gap: 10, marginBottom: 6 }}>
            {circle(list.profiles.find((p) => p.id === list.active) ?? { id: list.active, name: '?', createdAt: null, savedAt: null })}
            <b>Open now: {list.profiles.find((p) => p.id === list.active)?.name}</b>
          </div>
          <div className="profile-summary small">
            <span><b data-testid="sum-fragments">{summary.fragments}</b> fragments</span>
            <span><b data-testid="sum-roster">{summary.owned}/{summary.total}</b> characters owned</span>
            <span><b>{summary.partners}</b> partners</span>
            <span>Last sync: {summary.lastSyncAt ? fmtAgo(summary.lastSyncAt) : 'never'}</span>
            <span>Server: {summary.region ?? 'not linked'}</span>
            <span data-testid="sum-backup">Last backup: {fmtAgo(lastBackup)}</span>
          </div>
        </div>
      )}
      {!desktop ? (
        <Callout kind="info">Profiles need the desktop app.</Callout>
      ) : !list ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="profile-grid">
          {orderProfiles(list.profiles, order).map((p, idx, arr) => {
            const active = p.id === list.active;
            return (
              <div key={p.id} className={`card profile-card ${active ? 'active' : ''}`} data-testid={`profile-${p.id}`}>
                <div className="row">
                  {circle(p, `profile-colour-${p.id}`)}
                  <b className="grow ellipsis" style={{ fontSize: 16 }}>{p.name}</b>
                  {active && (
                    <span className="badge ok">
                      <Check size={12} /> Open
                    </span>
                  )}
                </div>
                <div className="small muted">{p.savedAt ? `Last saved ${fmtAgo(p.savedAt)}` : 'Nothing saved yet'}</div>
                {active ? (
                  <div className="tiny muted" data-testid={`profile-detail-${p.id}`}>{summary.fragments} fragments · {summary.owned}/{summary.total} characters · server {summary.region ?? 'not linked'}</div>
                ) : (
                  <div className="tiny faint">Fragments, roster and server show once this profile is open.</div>
                )}
                {!active && (staleDays(p) ?? 0) >= STALE_AFTER_DAYS && (
                  <div className="tiny warn-text" data-testid={`profile-stale-${p.id}`}>Not saved for {staleDays(p)} days. Delete it below if it is no longer needed (a backup is kept first); archiving or cloning from Main is not available.</div>
                )}
                <div className="row wrap" style={{ marginTop: 'auto' }}>
                  {!active && (
                    <button
                      className="btn sm primary"
                      onClick={async () => {
                        const r = await openProfile(p.id);
                        if (!r.ok) toast(r.error, 'error');
                      }}
                      data-testid={`profile-open-${p.id}`}
                    >
                      Open
                    </button>
                  )}
                  <button className="btn sm" onClick={() => setNaming({ id: p.id, name: p.name })}>
                    <Pencil size={13} /> Rename
                  </button>
                  <button className="btn sm" onClick={() => setPicking(p)} data-testid={`profile-pick-${p.id}`}>
                    <ImageIcon size={13} /> Change icon
                  </button>
                  {p.picture && (
                    <button className="btn sm ghost" onClick={() => void setPicture(p, null)} data-testid={`profile-unpick-${p.id}`}>
                      Remove picture
                    </button>
                  )}
                  {active && (
                    <button className="btn sm" onClick={() => go('import')} data-testid="profile-export" title="A full backup of the open profile is made on the Import / Export page">
                      Export
                    </button>
                  )}
                  <button className="btn ghost sm icon" disabled={idx === 0} onClick={() => move(p.id, -1)} title="Move earlier" aria-label={`Move ${p.name} earlier`} data-testid={`profile-left-${p.id}`}><ArrowLeft size={13} /></button>
                  <button className="btn ghost sm icon" disabled={idx === arr.length - 1} onClick={() => move(p.id, 1)} title="Move later" aria-label={`Move ${p.name} later`} data-testid={`profile-right-${p.id}`}><ArrowRight size={13} /></button>
                  {!active && p.id !== 'main' && (
                    <button
                      className="btn sm ghost danger-text"
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Delete the profile "${p.name}"?`,
                          body: "This removes the profile's fragments, characters and settings, partners, saved builds, backups and its Sync from game link. Its data is saved first as a backup of the open profile (Settings → Backups), so you can restore it there. The number of fragments is not shown because only the open profile's data is loaded.\n\nType the profile's name to confirm.",
                          confirmLabel: 'Delete profile',
                          danger: true,
                          typeToConfirm: p.name,
                        });
                        if (!ok) return;
                        const r = await window.czno!.profiles!.remove(p.id);
                        if (!r.ok) toast(r.error, 'error');
                        else {
                          forgetLastRuns(p.id);
                          toast(`Profile "${p.name}" deleted; a backup of it was saved.`, 'success');
                        }
                        refresh();
                      }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <button className="card profile-card add" onClick={() => setNaming({ id: null, name: '' })} data-testid="profile-add">
            <Plus size={26} />
            <b>Add Account</b>
            <span className="small muted">A new, empty profile for another game account</span>
          </button>
        </div>
      )}
      {picking && (
        <Modal
          title={`Picture for "${picking.name}"`}
          size="wide"
          onClose={() => setPicking(null)}
          testId="profile-picture-picker"
          footer={
            <>
              <button className="btn" onClick={() => setPicking(null)}>
                Cancel
              </button>
              {picking.picture && (
                <button className="btn" onClick={() => void setPicture(picking, null)}>
                  Remove picture
                </button>
              )}
            </>
          }
        >
          <div className="face-grid" data-testid="face-grid">
            {pictureChoices(gd).map((c) => (
              <button
                key={c.id}
                type="button"
                className={`face-choice ${picking.picture?.id === c.id ? 'on' : ''}`}
                title={c.name}
                aria-label={c.name}
                aria-pressed={picking.picture?.id === c.id}
                onClick={() => void setPicture(picking, { kind: 'character', id: c.id })}
                data-testid={`face-${c.id}`}
              >
                <GameImage path={c.path} alt="" />
              </button>
            ))}
          </div>
        </Modal>
      )}
      {naming && (
        <Modal
          title={naming.id ? 'Rename profile' : 'Add a local profile'}
          size="narrow"
          onClose={() => setNaming(null)}
          footer={
            <>
              <button className="btn" onClick={() => setNaming(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={!naming.name.trim()} onClick={() => void saveName()} data-testid="profile-name-save">
                {naming.id ? 'Save' : 'Add'}
              </button>
            </>
          }
        >
          <label className="stack tight">
            <span className="small muted">Name, for example the account's in-game name or "Alt"</span>
            <input
              className="input"
              autoFocus
              maxLength={40}
              value={naming.name}
              onChange={(e) => setNaming({ ...naming, name: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && naming.name.trim() && void saveName()}
              data-testid="profile-name"
            />
          </label>
        </Modal>
      )}
    </div>
  );
}
