import { Plus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { conditionalFromSets, makeEvaluator } from '../../domain/calc/objectives';
import { computeBuildStats } from '../../domain/calc/stats';
import type { Fragment, SlotId, StatId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { useBuild, useObjective, useRatingContext } from '../hooks';
import { ratePiece } from '../../domain/calc/pieceRating';
import { FINAL_LABEL, fmtNum, fmtScore, fmtStat } from '../format';
import { Avatar, PieceImage, RollQualityBadge, SetBadge, SlotBadge, Toggle } from './common';
import { SearchSelect } from './SearchSelect';
import { FragmentEditor } from './FragmentEditor';

export function SlotPicker(props: { characterId: string; slot: SlotId; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const inventory = useApp((s) => s.account.inventory);
  const equip = useApp((s) => s.equip);
  const unequip = useApp((s) => s.unequip);
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const build = useBuild(props.characterId);
  const objective = useObjective(props.characterId);
  const rating = useRatingContext(props.characterId);
  const [setFilter, setSetFilter] = useState('');
  const [mainFilter, setMainFilter] = useState<StatId | ''>('');
  // Off by default: pieces other characters wear are only offered when asked for.
  const [includeOthers, setIncludeOthers] = useState(false);
  const [adding, setAdding] = useState(false);
  const current = build.equipped[props.slot] ?? null;
  const slotDef = gd.slotById[props.slot];
  const ch = gd.characterById[props.characterId];

  const rows = useMemo(() => {
    const ev = makeEvaluator(gd.formulas, build.prepared, objective);
    const others = build.frags.filter((f) => f.slot !== props.slot);
    return inventory
      .filter((f) => f.slot === props.slot && f.id !== current?.id)
      .filter((f) => (setFilter ? f.setId === setFilter : true))
      .filter((f) => (mainFilter ? f.mainStat.stat === mainFilter : true))
      .filter((f) => includeOthers || !f.equippedBy || f.equippedBy === props.characterId)
      .map((f) => {
        const stats = computeBuildStats(gd, build.prepared, [...others, f]);
        const score = ev.score(stats.finals, conditionalFromSets(stats.sets.active, objective));
        const diffs = (['atk', 'def', 'hp', 'critRate', 'critDmg'] as const)
          .map((k) => ({ k, d: stats.finals[k] - build.stats.finals[k] }))
          .filter((x) => Math.abs(x.d) > 0.05)
          .slice(0, 4);
        return { f, score, delta: score - build.score, diffs };
      })
      .sort((a, b) => b.delta - a.delta);
  }, [gd, inventory, props.slot, props.characterId, current, setFilter, mainFilter, includeOthers, build, objective]);

  const doEquip = async (f: Fragment) => {
    if (f.equippedBy && f.equippedBy !== props.characterId) {
      const other = gd.characterById[f.equippedBy]?.name ?? f.equippedBy;
      const ok = await confirm({ title: `Take this fragment from ${other}?`, body: `${other} will have their ${slotDef.name} slot empty after this change.`, confirmLabel: 'Take and equip' });
      if (!ok) return;
    }
    equip(props.characterId, f.id);
    toast(`Equipped on ${ch.name}.`, 'success');
    props.onClose();
  };

  // Escape closes the drawer, but not while a dialog (new fragment, a confirmation) is open on top of it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !adding && !document.querySelector('.modal')) props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [adding, props]);

  return createPortal(
    <div className="overlay" style={{ background: 'rgba(5,6,10,0.4)', justifyContent: 'flex-end', padding: 0 }} onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="drawer" role="dialog" aria-modal="true" aria-label={`Choose ${slotDef.name} for ${ch.name}`} data-testid="slot-picker">
        <div className="modal-head">
          <SlotBadge slot={props.slot} />
          <h2 style={{ fontSize: 15 }}>Choose for {ch.name}</h2>
          <button className="btn ghost icon" onClick={props.onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body stack">
          <div className="row wrap">
            <SearchSelect size="sm" options={[{ value: '', label: 'All sets' }, ...gd.sets.map((s) => ({ value: s.id, label: s.name }))]} value={setFilter} onChange={setSetFilter} ariaLabel="Set" testId="slotpicker-set-filter" />
            {!slotDef.fixedMainStat && (
              <SearchSelect size="sm" value={mainFilter} onChange={(v) => setMainFilter(v as StatId | '')} ariaLabel="Main stat" testId="slotpicker-main-filter" options={[{ value: '', label: 'Any main stat' }, ...slotDef.mainStats.map((s) => ({ value: s, label: gd.statById[s].label }))]} />
            )}
            <Toggle checked={includeOthers} onChange={setIncludeOthers} label="Include pieces worn by others" />
          </div>
          <div className="row">
            <button className="btn sm" onClick={() => setAdding(true)}>
              <Plus size={14} /> New {slotDef.name} fragment
            </button>
            {current && (
              <button
                className="btn sm"
                onClick={() => {
                  unequip([current.id]);
                  props.onClose();
                }}
              >
                Unequip current
              </button>
            )}
            <span className="muted small grow right">
              Best first: how much each piece would improve this build.
              {build.exact ? '' : ' (estimate)'}
            </span>
          </div>
          {rows.length === 0 && <p className="muted">No other {slotDef.name} fragments match. Add one with the button above.</p>}
          {rows.map(({ f, delta, diffs }) => {
            const owner = f.equippedBy ? gd.characterById[f.equippedBy] : null;
            return (
              <div key={f.id} className={`mini-frag rarity-${f.rarity}`} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }} data-testid="picker-row">
                <div className="stack tight" style={{ gap: 3 }}>
                  <div className="row">
                    <PieceImage setId={f.setId} slot={f.slot} size={26} />
                    <SetBadge setId={f.setId} />
                    <span className="tiny" style={{ color: 'var(--r)', fontWeight: 700 }}>+{f.level}</span>
                    <RollQualityBadge f={f} rating={ratePiece(gd, rating, f)} ratedFor={props.characterId} />
                    {owner && owner.id !== props.characterId && (
                      <span className="row tiny muted" style={{ gap: 4 }}>
                        <Avatar character={owner} size={16} /> {owner.name}
                      </span>
                    )}
                  </div>
                  <div style={{ fontWeight: 650 }}>
                    {gd.statById[f.mainStat.stat].label} {fmtStat(gd, f.mainStat.stat, f.mainStat.value)}
                  </div>
                  <div className="small muted">{f.substats.map((s) => `${gd.statById[s.stat].label} ${fmtStat(gd, s.stat, s.value)}`).join(' · ')}</div>
                  {diffs.length > 0 && (
                    <div className="small">
                      {diffs.map((x) => (
                        <span key={x.k} className={x.d > 0 ? 'pos' : 'neg'} style={{ marginRight: 10 }}>
                          {FINAL_LABEL[x.k]} {x.d > 0 ? '+' : '−'}
                          {fmtNum(Math.abs(x.d), 1)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="stack tight" style={{ alignItems: 'flex-end' }}>
                  <span className={`badge ${delta > 1e-9 ? 'ok' : delta < -1e-9 ? 'bad' : ''}`} title={`Change in ${build.unit}`}>
                    {delta >= 0 ? '+' : '−'}
                    {fmtScore(Math.abs(delta), build.unit)}
                  </span>
                  <button className="btn sm primary" onClick={() => void doEquip(f)} data-testid="picker-equip">
                    Equip
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {adding && (
        <FragmentEditor
          preset={{ slot: props.slot }}
          equipTo={props.characterId}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            props.onClose();
          }}
        />
      )}
    </div>,
    document.body,
  );
}
