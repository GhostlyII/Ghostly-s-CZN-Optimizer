import { ExternalLink as LinkIcon, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { priorityWeights } from '../../domain/calc/objectives';
import { newId } from '../../domain/io/importer';
import { FINAL_STAT_IDS, type BuildProfile, type FinalStatId, type Priority, type PriorityTier, type ProfileRole, type SetOption, type StatId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { FINAL_LABEL } from '../format';
import { ConfidenceBadge, ExternalLink, InfoTip, Modal, NumberInput, SetBadge } from './common';
import { SearchSelect } from './SearchSelect';

export function PriorityView(props: { priority: Priority | null | undefined; weightsOnHover?: boolean }) {
  const gd = useApp((s) => s.gd);
  if (!props.priority || props.priority.tiers.length === 0) return <span className="faint">-</span>;
  const w = priorityWeights(props.priority.tiers);
  return (
    <span className="row wrap" style={{ gap: 4 }} data-testid={props.weightsOnHover ? 'substat-priority' : undefined}>
      {props.priority.tiers.map((t, i) => (
        <span key={i} className="row wrap" style={{ gap: 4 }}>
          {i > 0 && <span className="faint mono">{t.rel === '>=' ? '≥' : t.rel}</span>}
          {t.stats.map((s, j) => (
            <span key={s} className="row" style={{ gap: 4 }}>
              {j > 0 && <span className="faint">=</span>}
              <span className="chip static" title={props.weightsOnHover ? `Priority weight: ${w[s]}` : undefined}>
                {gd.statById[s].label}
              </span>
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

export function SetOptionView(props: { option: SetOption; onUse?(): void }) {
  const o = props.option;
  return (
    <div className="card tight" style={{ background: 'var(--surface-2)' }}>
      <div className="row wrap">
        <span className="small muted">{o.label}</span>
        {o.relativeScore !== null && (
          <span className="badge info" title="Calculated damage relative to the best option for this character (the build's team and deck assumptions).">
            {o.relativeScore.toFixed(2)}% (calc)
          </span>
        )}
        {props.onUse && (
          <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={props.onUse}>
            Use in optimizer
          </button>
        )}
      </div>
      <div className="row wrap" style={{ margin: '8px 0', gap: 12 }}>
        {o.sets.map((s) => (
          <span key={s.setId} className="row" style={{ gap: 4 }}>
            <SetBadge setId={s.setId} /> <span className="badge">{s.pieces}pc</span>
          </span>
        ))}
        {Array.from({ length: o.flexPairs }, (_, i) => (
          <span key={i} className="badge" title="Any two pieces with strong stats, or a third 2-piece set of your choice">
            + 2 flex pieces
          </span>
        ))}
      </div>
      {o.comment && <p className="small muted" style={{ margin: 0 }}>{o.comment}</p>}
    </div>
  );
}

export function ProfileView(props: { profile: BuildProfile; onUseSetOption?(o: SetOption): void }) {
  const gd = useApp((s) => s.gd);
  const p = props.profile;
  return (
    <div className="stack" data-testid="profile-view">
      <div className="row wrap">
        <ConfidenceBadge level={p.confidence} />
        <span className="badge">{p.role === 'support' ? 'Support' : p.role === 'dps-def' ? 'DEF-scaling damage' : 'ATK-scaling damage'}</span>
        {p.custom && <span className="badge accent">Your custom build type</span>}
        <span className="small muted">
          {p.custom ? `Based on ${p.basedOn ? gd.profileById[p.basedOn]?.name ?? p.basedOn : 'nothing'}` : "From the game's recommendation"}
        </span>
        {p.sourceUrl && (
          <ExternalLink href={p.sourceUrl}>
            <span className="small">
              Source <LinkIcon size={11} />
            </span>
          </ExternalLink>
        )}
      </div>
      {p.sourceNote && <p className="small faint" style={{ margin: 0 }}>{p.sourceNote}</p>}

      <div>
        <h3>Memory Fragment sets</h3>
        {p.setOptions.length === 0 ? <p className="muted small">This build lists no set recommendation for this character.</p> : (
          <div className="grid cols-2">{p.setOptions.map((o, i) => <SetOptionView key={i} option={o} onUse={props.onUseSetOption ? () => props.onUseSetOption!(o) : undefined} />)}</div>
        )}
      </div>

      {/* Main stats above Sub-stat priority, never side by side: the chips stay readable at 150% zoom (the owner, 2026-12-02). */}
      <div className="stack">
        <div>
          <h3>Main stats</h3>
          <table className="tbl">
            <tbody>
              {(['ideal', 'desire', 'imagination'] as const).map((slot) => (
                <tr key={slot}>
                  <td style={{ width: 130 }}>
                    <b>{gd.slotById[slot].name}</b> <span className="faint">({gd.slotById[slot].numeral})</span>
                  </td>
                  <td>
                    <PriorityView priority={p.mainStats[slot]} />
                  </td>
                </tr>
              ))}
              <tr>
                <td className="muted">I, II, III</td>
                <td className="muted small">Fixed: flat ATK, DEF, HP</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <h3>
            Sub-stat priority{' '}
            <InfoTip>When you rank builds by stat priorities, the stats at the top count more, and wider gaps between stats mean a bigger drop in priority. Edit these priorities in a custom build type. Hover a stat to see its number. Exact steps: first = 1, each "&gt;" step ×0.75, "≥" ×0.9, "&gt;&gt;" ×0.5, "&gt;&gt;&gt;" ×0.35. Ranking by estimated damage uses the damage estimate instead.</InfoTip>
          </h3>
          <PriorityView priority={p.substats} weightsOnHover />
          {p.substats && <p className="tiny faint" style={{ marginTop: 6 }}>Source text: "{p.substats.raw}"</p>}
        </div>
      </div>

      {p.targets.length > 0 && (
        <div>
          <h3>Stat goals and breakpoints</h3>
          <div className="stack tight">
            {p.targets.map((t, i) => (
              <div key={i} className="row small">
                <span className="badge warn">
                  {FINAL_LABEL[t.stat]} {t.min !== undefined ? `≥ ${t.min}` : ''}
                  {t.max !== undefined ? ` ≤ ${t.max}` : ''}
                </span>
                <span className="muted">{t.note}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {gd.characterFocus?.[p.characterId] && !p.custom ? (
        (gd.characterFocus[p.characterId].extraAttack > 0 || gd.characterFocus[p.characterId].dot > 0) && (
          <p className="small muted" style={{ margin: 0 }}>
            Damage mix ({gd.characterFocus[p.characterId].estimate ? 'an estimate by this app' : "typical shares for this character's deck"}, adjustable in the optimizer): {Math.round(gd.characterFocus[p.characterId].extraAttack * 100)}% of damage from Extra Attacks, {Math.round(gd.characterFocus[p.characterId].dot * 100)}% from DoT.
          </p>
        )
      ) : (
        (p.damageMix.extraAttack > 0 || p.damageMix.dot > 0) && (
          <p className="small muted" style={{ margin: 0 }}>
            Damage estimate assumption ({p.custom ? 'your build type' : "this app's estimate"}, adjustable in the optimizer): {Math.round(p.damageMix.extraAttack * 100)}% of damage from Extra Attacks, {Math.round(p.damageMix.dot * 100)}% from DoT. {p.damageMix.why}
          </p>
        )
      )}
      {p.notes.length > 0 && (
        <div>
          <h3>Notes</h3>
          {p.notes.map((n, i) => (
            <p key={i} className="small muted" style={{ margin: '0 0 6px' }}>
              {n}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

type Rank = number | '';

function ranksFromPriority(pool: StatId[], pr: Priority | null | undefined): Record<string, Rank> {
  const out: Record<string, Rank> = Object.fromEntries(pool.map((s) => [s, '']));
  pr?.tiers.forEach((t, i) => t.stats.forEach((s) => (out[s] = i + 1)));
  return out;
}

function priorityFromRanks(ranks: Record<string, Rank>): Priority | null {
  const byRank = new Map<number, StatId[]>();
  for (const [s, r] of Object.entries(ranks)) if (r !== '') byRank.set(r, [...(byRank.get(r) ?? []), s as StatId]);
  const order = [...byRank.keys()].sort((a, b) => a - b);
  if (!order.length) return null;
  const tiers: PriorityTier[] = order.map((r, i) => ({ stats: byRank.get(r)!, rel: i === 0 ? null : '>' }));
  return { raw: tiers.map((t) => t.stats.join(' = ')).join(' > '), tiers };
}

export function ProfileEditor(props: { characterId: string; base: BuildProfile | null; existing?: BuildProfile | null; onClose(): void; onSaved?(id: string): void }) {
  const gd = useApp((s) => s.gd);
  const saveCustomProfile = useApp((s) => s.saveCustomProfile);
  const toast = useUi((s) => s.toast);
  const src = props.existing ?? props.base;
  const [name, setName] = useState(props.existing?.name ?? `My ${gd.characterById[props.characterId].name} build type`);
  const [role, setRole] = useState<ProfileRole>(src?.role ?? 'dps-atk');
  const [mainRanks, setMainRanks] = useState(() => ({
    ideal: ranksFromPriority(gd.slotById.ideal.mainStats, src?.mainStats.ideal),
    desire: ranksFromPriority(gd.slotById.desire.mainStats, src?.mainStats.desire),
    imagination: ranksFromPriority(gd.slotById.imagination.mainStats, src?.mainStats.imagination),
  }));
  const [subRanks, setSubRanks] = useState(() => ranksFromPriority(gd.substatPool, src?.substats));
  const [targets, setTargets] = useState(src?.targets ?? []);
  const [setOptions, setSetOptions] = useState<SetOption[]>(src?.setOptions ?? []);
  // A copy of a guide profile starts from the deck's shares, which the optimizer uses for it too.
  const focus = src && !src.custom ? gd.characterFocus?.[props.characterId] : undefined;
  const [extra, setExtra] = useState(focus?.extraAttack ?? src?.damageMix.extraAttack ?? 0);
  const [dot, setDot] = useState(focus?.dot ?? src?.damageMix.dot ?? 0);
  const [notes, setNotes] = useState((src?.notes ?? []).join('\n'));

  const rankSelect = (value: Rank, onChange: (r: Rank) => void, max: number) => (
    <select className="select sm" value={value} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}>
      <option value="">not used</option>
      {Array.from({ length: max }, (_, i) => (
        <option key={i} value={i + 1}>
          {i + 1}
          {i === 0 ? ' (best)' : ''}
        </option>
      ))}
    </select>
  );

  const save = () => {
    const id = props.existing?.id ?? `custom-${props.characterId}-${newId('p')}`;
    const profile: BuildProfile = {
      id,
      characterId: props.characterId,
      name: name.trim() || 'Custom build type',
      source: props.base?.source ?? 'custom',
      sourceUrl: props.base?.sourceUrl,
      sourceNote: props.base ? `Customized copy of "${props.base.name}".` : 'Created from scratch.',
      confidence: 'community-opinion',
      role,
      defaultObjective: role === 'support' ? 'weighted' : 'damage',
      setOptions,
      mainStats: { ideal: priorityFromRanks(mainRanks.ideal), desire: priorityFromRanks(mainRanks.desire), imagination: priorityFromRanks(mainRanks.imagination) },
      substats: priorityFromRanks(subRanks),
      targets,
      notes: notes.split('\n').map((n) => n.trim()).filter(Boolean),
      damageMix: { extraAttack: extra, dot, estimate: true, why: 'Set in your custom build type.' },
      custom: true,
      basedOn: props.existing?.basedOn ?? props.base?.id ?? null,
    };
    saveCustomProfile(profile);
    toast('Custom build type saved.', 'success');
    props.onSaved?.(id);
    props.onClose();
  };

  return (
    <Modal
      title={props.existing ? 'Edit custom build type' : 'Create custom build type'}
      size="wide"
      onClose={props.onClose}
      footer={
        <>
          <span className="small muted grow">The original sourced recommendation is never changed.</span>
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} data-testid="save-profile">
            Save build type
          </button>
        </>
      }
    >
      <div className="grid cols-2" style={{ gap: 18 }}>
        <div className="stack">
          <div className="field">
            <label>Name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} data-testid="profile-name" />
          </div>
          <div className="field">
            <label>Role</label>
            <select className="select" value={role} onChange={(e) => setRole(e.target.value as ProfileRole)}>
              <option value="dps-atk">Damage (ATK-scaling)</option>
              <option value="dps-def">Damage (DEF-scaling)</option>
              <option value="support">Support / survival</option>
            </select>
          </div>
          <h3 style={{ margin: '6px 0 0' }}>Main stat order</h3>
          {(['ideal', 'desire', 'imagination'] as const).map((slot) => (
            <div key={slot} className="field">
              <label>
                {gd.slotById[slot].name} ({gd.slotById[slot].numeral})
              </label>
              <div className="row wrap">
                {gd.slotById[slot].mainStats.map((st) => (
                  <span key={st} className="row" style={{ gap: 4 }}>
                    <span className="small">{gd.statById[st].label}</span>
                    {rankSelect(mainRanks[slot][st], (r) => setMainRanks({ ...mainRanks, [slot]: { ...mainRanks[slot], [st]: r } }), gd.slotById[slot].mainStats.length)}
                  </span>
                ))}
              </div>
            </div>
          ))}
          <h3 style={{ margin: '6px 0 0' }}>Sub-stat order (same number = equal priority)</h3>
          <div className="grid cols-2" style={{ gap: 6 }}>
            {gd.substatPool.map((st) => (
              <div key={st} className="row between">
                <span className="small">{gd.statById[st].longLabel}</span>
                {rankSelect(subRanks[st], (r) => setSubRanks({ ...subRanks, [st]: r }), gd.substatPool.length)}
              </div>
            ))}
          </div>
        </div>
        <div className="stack">
          <h3 style={{ margin: 0 }}>Stat goals</h3>
          {targets.map((t, i) => (
            <div key={i} className="row">
              <SearchSelect
                size="sm"
                chevron
                options={FINAL_STAT_IDS.map((s) => ({ value: s, label: FINAL_LABEL[s] }))}
                value={t.stat}
                onChange={(v) => setTargets(targets.map((x, j) => (j === i ? { ...x, stat: v as FinalStatId } : x)))}
                ariaLabel={`Stat goal ${i + 1} stat`}
                testId={`profile-goal-stat-${i}`}
              />
              <span className="small muted">min</span>
              <NumberInput size="sm" width={70} value={t.min ?? null} onChange={(v) => setTargets(targets.map((x, j) => (j === i ? { ...x, min: v ?? undefined } : x)))} />
              <span className="small muted">max</span>
              <NumberInput size="sm" width={70} value={t.max ?? null} onChange={(v) => setTargets(targets.map((x, j) => (j === i ? { ...x, max: v ?? undefined } : x)))} />
              <input className="input sm grow" placeholder="note" value={t.note} onChange={(e) => setTargets(targets.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
              <button className="btn ghost sm icon" title="Remove this stat goal" aria-label="Remove this stat goal" onClick={() => setTargets(targets.filter((_, j) => j !== i))}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setTargets([...targets, { stat: 'atk', min: 600, note: '' }])}>
            <Plus size={13} /> Add stat goal
          </button>
          <h3 style={{ margin: '6px 0 0' }}>Set options</h3>
          {setOptions.map((o, i) => (
            <div key={i} className="card tight stack tight" style={{ background: 'var(--surface-2)' }}>
              <div className="row wrap">
                {o.sets.map((s, k) => (
                  <span key={k} className="row" style={{ gap: 4 }}>
                    <SearchSelect
                      size="sm"
                      chevron
                      options={gd.sets.map((st) => ({ value: st.id, label: `${st.name} (${st.pieces}pc)` }))}
                      value={s.setId}
                      onChange={(v) => setSetOptions(setOptions.map((x, j) => (j === i ? { ...x, sets: x.sets.map((y, m) => (m === k ? { setId: v, pieces: gd.setById[v].pieces } : y)) } : x)))}
                      ariaLabel={`Set option ${i + 1}, set ${k + 1}`}
                      testId={`profile-set-${i}-${k}`}
                    />
                    <button className="btn ghost sm icon" title="Remove this set" aria-label="Remove this set" onClick={() => setSetOptions(setOptions.map((x, j) => (j === i ? { ...x, sets: x.sets.filter((_, m) => m !== k) } : x)))}>
                      <Trash2 size={12} />
                    </button>
                  </span>
                ))}
                <button
                  className="btn sm"
                  disabled={o.sets.reduce((n, s) => n + s.pieces, 0) + o.flexPairs * 2 >= 6}
                  onClick={() => setSetOptions(setOptions.map((x, j) => (j === i ? { ...x, sets: [...x.sets, { setId: 'executioners-tool', pieces: 2 }] } : x)))}
                >
                  + set
                </button>
                <button className="btn ghost sm icon" style={{ marginLeft: 'auto' }} onClick={() => setSetOptions(setOptions.filter((_, j) => j !== i))} title="Remove option">
                  <Trash2 size={13} />
                </button>
              </div>
              <input className="input sm" placeholder="comment" value={o.comment} onChange={(e) => setSetOptions(setOptions.map((x, j) => (j === i ? { ...x, comment: e.target.value } : x)))} />
            </div>
          ))}
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setSetOptions([...setOptions, { label: 'Custom option', relativeScore: null, sets: [{ setId: 'black-wing', pieces: 2 }], flexPairs: 0, comment: '' }])}>
            <Plus size={13} /> Add set option
          </button>
          <h3 style={{ margin: '6px 0 0' }}>Damage mix (for the damage estimate)</h3>
          <div className="row">
            <span className="small" style={{ width: 120 }}>Extra Attacks {Math.round(extra * 100)}%</span>
            <input type="range" min={0} max={1} step={0.05} value={extra} onChange={(e) => setExtra(Number(e.target.value))} className="grow" />
          </div>
          <div className="row">
            <span className="small" style={{ width: 120 }}>DoT {Math.round(dot * 100)}%</span>
            <input type="range" min={0} max={1} step={0.05} value={dot} onChange={(e) => setDot(Number(e.target.value))} className="grow" />
          </div>
          <div className="field">
            <label>Notes (one per line)</label>
            <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
