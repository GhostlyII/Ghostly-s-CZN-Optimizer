import { Copy, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { scoreBuild } from '../../domain/calc/potential';
import { SLOT_IDS, type Fragment, type Loadout, type SlotId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { Callout, Modal, SetBadge } from '../components/common';
import { SearchSelect } from '../components/SearchSelect';
import { fmtDate, fmtScore, fmtStat } from '../format';
import { useBuild, useObjective } from '../hooks';
import { GuidedEquipDialog } from '../components/GuidedEquip';
import { EquipDialog } from './OptimizerPage';

/**
 * Q28 (the owner, 2026-11-26): switch between a character's saved builds in two clicks, through the existing Equip dialog (swap plan,
 * confirmation, Ctrl+Z). No "active build" is stored: which build is equipped is read from the worn pieces.
 */
export function QuickSwitchBuild({ characterId }: { characterId: string }) {
  const inventory = useApp((s) => s.account.inventory);
  const loadouts = useApp((s) => s.account.loadouts).filter((l) => l.characterId === characterId);
  const current = useBuild(characterId);
  const [pick, setPick] = useState<string>('');
  const byId = useMemo(() => new Map(inventory.map((f) => [f.id, f])), [inventory]);
  const piecesOf = (l: Loadout) => Object.fromEntries(SLOT_IDS.map((s) => [s, l.slots[s] ? byId.get(l.slots[s]!) ?? null : null])) as Partial<Record<SlotId, Fragment | null>>;
  const isCurrent = (l: Loadout) => {
    const p = piecesOf(l);
    return SLOT_IDS.every((s) => !l.slots[s] || p[s]) && SLOT_IDS.every((s) => (p[s]?.id ?? null) === (current.equipped[s]?.id ?? null));
  };
  const chosen = loadouts.find((l) => l.id === pick) ?? null;
  if (loadouts.length < 2) return null;
  return (
    <div className="row wrap small" style={{ gap: 6 }} data-testid="quick-switch">
      <span className="muted">Switch to:</span>
      <SearchSelect size="sm" value={pick} onChange={setPick} ariaLabel="Switch to a saved build" testId="quick-switch-select" placeholder="Choose a saved build…" options={[{ value: '', label: 'Choose a saved build…' }, ...loadouts.map((l) => ({ value: l.id, label: `${l.name}${isCurrent(l) ? ' (equipped now)' : ''}` }))]} />
      {chosen && <EquipDialog characterId={characterId} pieces={piecesOf(chosen)} onClose={() => setPick('')} title={`Switch to "${chosen.name}"?`} />}
    </div>
  );
}

/** One saved build (shown on the character page's "Saved builds" tab). */
export function LoadoutCard({ loadout }: { loadout: Loadout }) {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const updateLoadout = useApp((s) => s.updateLoadout);
  const deleteLoadout = useApp((s) => s.deleteLoadout);
  const duplicateLoadout = useApp((s) => s.duplicateLoadout);
  const confirm = useUi((s) => s.confirm);
  const go = useUi((s) => s.go);
  const [equipOpen, setEquipOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(loadout.name);
  const [notes, setNotes] = useState(loadout.notes);
  const current = useBuild(loadout.characterId);
  // Q28: the first card of a character with two or more saved builds carries the quick switch.
  const firstOfCharacter = useApp((s) => s.account.loadouts.find((l) => l.characterId === loadout.characterId)?.id === loadout.id);
  const objective = useObjective(loadout.characterId);
  const byId = useMemo(() => new Map(inventory.map((f) => [f.id, f])), [inventory]);
  const pieces = useMemo(() => Object.fromEntries(SLOT_IDS.map((s) => [s, loadout.slots[s] ? byId.get(loadout.slots[s]!) ?? null : null])) as Partial<Record<SlotId, Fragment | null>>, [byId, loadout.slots]);
  const missing = SLOT_IDS.filter((s) => loadout.slots[s] && !pieces[s]).length;
  const usedByOthers = SLOT_IDS.filter((s) => pieces[s]?.equippedBy && pieces[s]!.equippedBy !== loadout.characterId);
  const isCurrent = missing === 0 && SLOT_IDS.every((s) => (pieces[s]?.id ?? null) === (current.equipped[s]?.id ?? null));
  const score = useMemo(() => {
    const frags = Object.values(pieces).filter((f): f is Fragment => !!f);
    return scoreBuild(gd, current.prepared, objective, frags);
  }, [gd, pieces, current.prepared, objective]);
  const delta = score - current.score;

  return (
    <div className="card tight stack tight" data-testid="loadout-card">
      {firstOfCharacter && <QuickSwitchBuild characterId={loadout.characterId} />}
      <div className="row">
        <b className="grow ellipsis">{loadout.name}</b>
        {isCurrent && <span className="badge ok">equipped</span>}
        <span className="badge">{loadout.origin}</span>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        {SLOT_IDS.map((s) => {
          const f = pieces[s];
          return (
            <div key={s} className={`mini-frag ${f ? `rarity-${f.rarity}` : ''}`} style={{ width: 'calc(33% - 4px)', minWidth: 120 }} title={f ? `${gd.setById[f.setId]?.name} · ${f.substats.map((x) => `${gd.statById[x.stat].label} ${fmtStat(gd, x.stat, x.value)}`).join(', ')}` : loadout.slots[s] ? 'Missing (deleted)' : 'Empty'}>
              <div className="row tiny muted" style={{ gap: 4 }}>
                <span className="mono">{gd.slotById[s].numeral}</span>
                {f ? <SetBadge setId={f.setId} showName={false} /> : null}
                {f && <span style={{ color: 'var(--r)' }}>+{f.level}</span>}
              </div>
              <div className="ellipsis">{f ? `${gd.statById[f.mainStat.stat].label} ${fmtStat(gd, f.mainStat.stat, f.mainStat.value)}` : loadout.slots[s] ? <span className="neg">missing</span> : <span className="faint">empty</span>}</div>
            </div>
          );
        })}
      </div>
      <div className="row small muted wrap">
        <span>
          Score {fmtScore(score, current.unit)}{' '}
          <span className={delta > 1e-9 ? 'pos' : delta < -1e-9 ? 'neg' : ''}>
            ({delta >= 0 ? '+' : '−'}
            {fmtScore(Math.abs(delta), current.unit)} vs current)
          </span>
        </span>
        <span>· updated {fmtDate(loadout.updatedAt)}</span>
      </div>
      {loadout.notes && <p className="small muted" style={{ margin: 0 }}>{loadout.notes}</p>}
      {missing > 0 && <Callout kind="warn">{missing} piece(s) were deleted from your inventory.</Callout>}
      {usedByOthers.length > 0 && <Callout kind="info">{usedByOthers.length} piece(s) are currently worn by other characters; equipping takes them.</Callout>}
      <div className="row wrap">
        <button className="btn sm primary" disabled={isCurrent || Object.values(pieces).every((f) => !f)} onClick={() => setEquipOpen(true)} data-testid="loadout-equip">
          Equip
        </button>
        <button className="btn sm" disabled={Object.values(pieces).every((f) => !f)} onClick={() => setGuideOpen(true)} data-testid="loadout-guided" title="Step-by-step equipping in the game, checked by reading the screen">
          Equip in game…
        </button>
        <button className="btn sm" onClick={() => go('compare', { characterId: loadout.characterId, compare: { characterId: loadout.characterId, left: 'current', right: `loadout:${loadout.id}` } })}>
          Compare
        </button>
        <button className="btn sm" onClick={() => setRenaming(true)}>
          <Pencil size={12} /> Rename
        </button>
        <button className="btn sm" onClick={() => duplicateLoadout(loadout.id)}>
          <Copy size={12} /> Duplicate
        </button>
        <button
          className="btn sm danger"
          title={`Delete saved build: ${loadout.name}`}
          aria-label={`Delete saved build: ${loadout.name}`}
          onClick={async () => {
            if (await confirm({ title: 'Delete saved build?', body: `"${loadout.name}" will be deleted. The fragments themselves stay in your inventory.`, confirmLabel: 'Delete', danger: true })) { deleteLoadout(loadout.id); useUi.getState().toast(`Deleted saved build "${loadout.name}".`, 'success', undefined, { label: 'Undo', run: () => useApp.getState().undo() }); }
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>
      {equipOpen && <EquipDialog characterId={loadout.characterId} pieces={pieces} onClose={() => setEquipOpen(false)} title={`Equip "${loadout.name}"?`} />}
      {guideOpen && <GuidedEquipDialog characterId={loadout.characterId} pieces={pieces} onClose={() => setGuideOpen(false)} />}
      {renaming && (
        <Modal
          title="Rename saved build"
          size="narrow"
          onClose={() => setRenaming(false)}
          footer={
            <button
              className="btn primary"
              disabled={!name.trim()}
              onClick={() => {
                updateLoadout(loadout.id, { name: name.trim().slice(0, 80), notes });
                setRenaming(false);
              }}
            >
              Save
            </button>
          }
        >
          <div className="stack">
            <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            <textarea className="input" rows={3} placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </Modal>
      )}
    </div>
  );
}
