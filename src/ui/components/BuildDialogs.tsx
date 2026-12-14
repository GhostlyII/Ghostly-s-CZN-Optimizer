// Moved out of OptimizerPage in 5.0.137 so the pinned selected-build panel can use them.
import { Clock } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { compareBuilds, swapPlan } from '../../domain/loadouts/compare';
import { SLOT_IDS, type Fragment, type SlotId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { FINAL_LABEL, fmtDiff, fmtFinal } from '../format';
import { useBuild, useObjective } from '../hooks';
import { nudgeGoodMoment } from '../nudges';
import { Callout, Modal } from './common';

export function EquipDialog(props: { characterId: string; pieces: Partial<Record<SlotId, Fragment | null>>; onClose(): void; title?: string }) {
  const gd = useApp((s) => s.gd);
  const applySlots = useApp((s) => s.applySlots);
  const current = useBuild(props.characterId);
  const objective = useObjective(props.characterId);
  const toast = useUi((s) => s.toast);
  const ch = gd.characterById[props.characterId];
  const cmp = useMemo(() => compareBuilds(gd, current.prepared, objective, props.characterId, current.equipped, props.pieces), [gd, current, objective, props.characterId, props.pieces]);
  const steps = swapPlan(gd, props.characterId, cmp);
  return (
    <Modal
      title={props.title ?? `Equip this build on ${ch.name}?`}
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            data-testid="confirm-equip"
            onClick={() => {
              const slots: Partial<Record<SlotId, string>> = {};
              for (const s of SLOT_IDS) if (props.pieces[s]) slots[s] = props.pieces[s]!.id;
              applySlots(props.characterId, slots, `Equip optimizer build on ${ch.name}`);
              toast(`Build equipped on ${ch.name}. Ctrl+Z undoes it.`, 'success');
              props.onClose();
              nudgeGoodMoment();
            }}
          >
            Equip ({steps.filter((s) => s.kind === 'equip').length} changes)
          </button>
        </>
      }
    >
      <div className="stack">
        <div>
          <h3>Swap plan</h3>
          <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {steps.map((s, i) => (
              <li key={i}>{s.text}</li>
            ))}
          </ol>
        </div>
        {cmp.affectedCharacters.length > 0 && (
          <Callout kind="warn" title="Other characters affected">
            {cmp.affectedCharacters.map((a) => `${gd.characterById[a.characterId]?.name ?? a.characterId} loses ${a.slots.map((s) => gd.slotById[s].name).join(', ')}`).join('; ')}.
          </Callout>
        )}
        <div className="row small">
          {cmp.sets.gained.length > 0 && <span className="pos">Gains: {cmp.sets.gained.map((s) => gd.setById[s].name).join(', ')}</span>}
          {cmp.sets.lost.length > 0 && <span className="neg">Loses: {cmp.sets.lost.map((s) => gd.setById[s].name).join(', ')}</span>}
        </div>
        <table className="tbl">
          <tbody>
            {cmp.stats
              .filter((d) => Math.abs(d.diff) > 1e-9)
              .map((d) => (
                <tr key={d.stat}>
                  <td>{FINAL_LABEL[d.stat]}</td>
                  <td className="num">{fmtFinal(d.stat, d.current)}</td>
                  <td className="num">→ {fmtFinal(d.stat, d.proposed)}</td>
                  <td className={`num ${d.diff > 0 ? 'pos' : 'neg'}`}>{fmtDiff(d.stat, d.diff)}</td>
                </tr>
              ))}
          </tbody>
        </table>
        <p className="small muted" style={{ margin: 0 }}>
          This changes the equipment recorded in the app; do the same swaps in the game. Ctrl+Z undoes it here.
        </p>
      </div>
    </Modal>
  );
}

export function SaveLoadoutDialog(props: { characterId: string; pieces: Partial<Record<SlotId, Fragment | null>>; defaultName: string; onClose(): void }) {
  const saveLoadout = useApp((s) => s.saveLoadout);
  const toast = useUi((s) => s.toast);
  const [name, setName] = useState(props.defaultName);
  const [notes, setNotes] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Modal
      title="Save build"
      size="narrow"
      onClose={props.onClose}
      footer={<>
        <button className="btn" onClick={props.onClose}>Cancel</button>
        <button
          className="btn primary"
          data-testid="confirm-save-loadout"
          onClick={() => {
            const slots: Partial<Record<SlotId, string>> = {};
            for (const s of SLOT_IDS) if (props.pieces[s]) slots[s] = props.pieces[s]!.id;
            saveLoadout(props.characterId, name, slots, 'optimizer', notes);
            toast('Build saved (character page, Saved builds tab).', 'success');
            props.onClose();
          }}
        >
          Save
        </button>
      </>}
    >
      <div className="stack">
        <div className="field">
          <label>Name</label>
          <input ref={ref} className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label>Notes</label>
          <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <span className="small muted">
          <Clock size={12} /> A saved build remembers which pieces to use; it does not lock them. Pieces used elsewhere are shown when you equip it.
        </span>
      </div>
    </Modal>
  );
}
