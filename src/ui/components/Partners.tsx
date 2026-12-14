import { Check, Pencil, Search, UserMinus, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { scoreBuild } from '../../domain/calc/potential';
import { partnerCardStats, partnerHolders, mergeRecChips, partnerPassiveText, resolvePartner, shownRecs, withPartnerChoice } from '../../domain/calc/partners';
import { prepareCharacter } from '../../domain/calc/stats';
import { relicCfgOf } from '../../domain/relics/relicCombat';
import { CLASS_IDS, type ClassId, type PartnerDef, type PartnerInstance, type PartnerStatOverride } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { fmtScore } from '../format';
import { useBuild, useCharState, useObjective } from '../hooks';
import { Callout, ClassTag, InfoTip, Modal, NumberInput, PartnerAvatar, Seg, Stars } from './common';

const SOURCE_LABEL: Record<string, string> = { 'game-files': 'The game' };

/** A hypothetical, fully levelled copy, used to compare partners the player has not entered yet. */
const HYPOTHETICAL = { level: 60, ascend: 5, limitBreak: 0 };

function statLine(def: PartnerDef, inst: Pick<PartnerInstance, 'level' | 'ascend' | 'limitBreak'>): string {
  const s = partnerCardStats(def, inst).stats;
  const parts: string[] = [];
  if (s.atk) parts.push(`ATK +${s.atk}`);
  if (s.def) parts.push(`DEF +${s.def}`);
  if (s.hp) parts.push(`HP +${s.hp}`);
  if (s.atkPct) parts.push(`ATK +${s.atkPct}%`);
  if (s.defPct) parts.push(`DEF +${s.defPct}%`);
  if (s.hpPct) parts.push(`HP +${s.hpPct}%`);
  return parts.join(' · ') || 'No stat bonuses';
}

/** Build score of the character's current gear with a given partner (or none). */
function usePartnerScorer(characterId: string) {
  const gd = useApp((s) => s.gd);
  const settings = useApp((s) => s.account.settings);
  const partners = useApp((s) => s.account.partners);
  const st = useCharState(characterId);
  const build = useBuild(characterId);
  const objective = useObjective(characterId);
  return useMemo(() => {
    const scoreWith = (inst: PartnerInstance | null) => {
      const list = inst ? [...partners.filter((p) => p.id !== inst.id), inst] : partners;
      // No card means no partner at all here: manual partner stats are not counted either (review 5.0.98 F1).
      const prepared = prepareCharacter(gd, characterId, withPartnerChoice(st, inst?.id ?? null), settings, list, relicCfgOf(objective));
      return scoreBuild(gd, prepared, objective, build.frags);
    };
    return { scoreWith, current: build.score, unit: build.unit };
  }, [gd, settings, partners, st, build, objective, characterId]);
}

export function CurrentPartnerCard({ characterId }: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const ch = gd.characterById[characterId];
  const account = useApp((s) => s.account);
  const equipPartner = useApp((s) => s.equipPartner);
  const st = useCharState(characterId);
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const [gallery, setGallery] = useState(false);
  const [editing, setEditing] = useState(false);
  const resolved = resolvePartner(gd, st, account.partners);
  const recs = gd.partnerRecs[characterId] ?? [];
  const others = resolved.instance ? partnerHolders(account.characters, resolved.instance.id, characterId) : [];

  return (
    <div className="card partner-card" data-testid="current-partner">
      <div className="card-head">
        <h2>
          <Users size={15} style={{ verticalAlign: -2 }} /> Current equipped partner
        </h2>
        <div className="actions">
          <button className="btn sm primary" onClick={() => setGallery(true)} data-testid="partner-select">
            {resolved.mode === 'collection' ? 'Change partner' : 'Select partner'}
          </button>
          {resolved.mode === 'collection' && (
            <button
              className="btn sm"
              data-testid="partner-unequip"
              onClick={async () => {
                if (!(await confirm({ title: `Unequip ${resolved.def!.name} from ${ch.name}?`, body: 'The partner stays in your collection.', confirmLabel: 'Unequip' }))) return;
                equipPartner(characterId, null);
                toast(`${resolved.def!.name} unequipped.`, 'success');
              }}
            >
              <UserMinus size={13} /> Unequip
            </button>
          )}
        </div>
      </div>
      {resolved.mode === 'collection' && resolved.def && resolved.instance ? (
        <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
          <PartnerAvatar partnerId={resolved.def.id} size={84} />
          <div className="stack tight grow" style={{ minWidth: 0 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <b style={{ fontSize: 16 }} data-testid="current-partner-name">
                {resolved.def.name}
              </b>
              <Stars n={resolved.def.rarity} />
              <ClassTag cls={resolved.def.class} />
            </div>
            <div className="small muted">
              Lv {resolved.instance.level} · Promotion {resolved.instance.ascend} · E{resolved.instance.limitBreak}
            </div>
            <div className="row small" style={{ gap: 8 }}>
              <span>
                <b>Adds:</b> {statLine(resolved.def, resolved.instance)}
              </span>
              <button className="btn ghost sm" onClick={() => setEditing(true)} data-testid="partner-edit-stats">
                <Pencil size={12} /> Edit stats
              </button>
            </div>
            <div className="small">
              <b>{resolved.def.passive.name}:</b> <span style={{ whiteSpace: 'pre-line' }}>{partnerPassiveText(resolved.def, resolved.instance.limitBreak)}</span>
            </div>
            <div className="small muted">
              <b>Ego skill:</b> {resolved.def.ego.name} ({resolved.def.ego.cost} EP){resolved.def.ego.description ? ` - ${resolved.def.ego.description}` : ''}
            </div>
            {others.length > 0 && <Callout kind="warn">This copy is also assigned to {others.map((c) => gd.characterById[c]?.name ?? c).join(', ')} in the app. Check your game before planning to use it on both.</Callout>}
            {resolved.notes.map((n) => (
              <span key={n} className="tiny faint">
                {n}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="row" style={{ gap: 14 }}>
          <PartnerAvatar partnerId={null} size={64} />
          <div className="small muted grow">
            {resolved.mode === 'manual' ? (
              <>
                Using manually entered partner stats{resolved.stats.name ? ` (${resolved.stats.name})` : ''} from Character settings. Select a partner from the gallery to use its real data instead.
              </>
            ) : (
              <>No partner equipped. Press "Select partner" to choose one from the gallery.</>
            )}
          </div>
        </div>
      )}
      {recs.length > 0 && (
        <div className="stack tight" style={{ marginTop: 12 }}>
          <div className="label">
            Recommended partners <InfoTip>Community picks, including passives and Ego skills. Not calculated by this app.</InfoTip>
          </div>
          <div className="row wrap" style={{ gap: 6 }} data-testid="partner-recs">
            {mergeRecChips(shownRecs(recs), SOURCE_LABEL).map((r) => (
                <span key={r.partnerId} className="chip" title={r.title}>
                  <PartnerAvatar partnerId={r.partnerId} size={20} /> {gd.partnerById[r.partnerId]?.name}
                  <span className="faint tiny"> {r.label}</span>
                </span>
              ))}
          </div>
        </div>
      )}
      {gallery && <PartnerGallery characterId={characterId} onClose={() => setGallery(false)} />}
      {editing && resolved.def && resolved.instance && <PartnerStatsDialog def={resolved.def} instance={resolved.instance} onClose={() => setEditing(false)} />}
    </div>
  );
}

const OVERRIDE_FIELDS: { key: keyof PartnerStatOverride; label: string }[] = [
  { key: 'atk', label: 'ATK' },
  { key: 'def', label: 'DEF' },
  { key: 'hp', label: 'HP' },
  { key: 'atkPct', label: 'ATK%' },
  { key: 'defPct', label: 'DEF%' },
  { key: 'hpPct', label: 'HP%' },
];

/** The partner card's stats as the game shows them; saved on this copy, so every character and page uses them. */
function PartnerStatsDialog(props: { def: PartnerDef; instance: PartnerInstance; onClose(): void }) {
  const updatePartner = useApp((s) => s.updatePartner);
  const toast = useUi((s) => s.toast);
  const current = partnerCardStats(props.def, props.instance).stats;
  const [vals, setVals] = useState<PartnerStatOverride>({ atk: current.atk, def: current.def, hp: current.hp, atkPct: current.atkPct, defPct: current.defPct, hpPct: current.hpPct });
  const save = () => {
    updatePartner(props.instance.id, { statOverride: vals });
    toast(`${props.def.name}'s stats saved. Every character using this copy now uses them.`, 'success');
    props.onClose();
  };
  const reset = () => {
    updatePartner(props.instance.id, { statOverride: undefined });
    toast(`${props.def.name} uses the game data again.`, 'success');
    props.onClose();
  };
  return (
    <Modal
      title={`Edit ${props.def.name}'s stats`}
      onClose={props.onClose}
      size="narrow"
      testId="partner-stats-dialog"
      footer={
        <>
          {props.instance.statOverride && (
            <button className="btn ghost" onClick={reset} data-testid="partner-stats-reset" style={{ marginRight: 'auto' }}>
              Use game data
            </button>
          )}
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} data-testid="partner-stats-save">
            Save
          </button>
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        Copy the numbers from the partner's card in the game (Lv {props.instance.level}, Promotion {props.instance.ascend}, E{props.instance.limitBreak}). They replace the game data for this copy everywhere in the app.
      </p>
      <div className="stack">
        {OVERRIDE_FIELDS.map((f) => (
          <div key={f.key} className="row">
            <span className="small" style={{ width: 110 }}>
              {f.label}
            </span>
            <NumberInput size="sm" width={90} min={0} value={vals[f.key]} onChange={(v) => setVals({ ...vals, [f.key]: Math.max(0, v ?? 0) })} testId={`partner-stat-${f.key}`} />
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function PartnerGallery({ characterId, onClose }: { characterId: string; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const ch = gd.characterById[characterId];
  const account = useApp((s) => s.account);
  const addPartner = useApp((s) => s.addPartner);
  const equipPartner = useApp((s) => s.equipPartner);
  const st = useCharState(characterId);
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const scorer = usePartnerScorer(characterId);
  const [q, setQ] = useState('');
  const [cls, setCls] = useState<ClassId | 'all' | 'same'>('all');
  const [owned, setOwned] = useState<'all' | 'owned'>('all');
  const [rarity, setRarity] = useState<0 | 3 | 4 | 5>(0);
  const [adding, setAdding] = useState<PartnerDef | null>(null);
  const recIds = new Set((gd.partnerRecs[characterId] ?? []).map((r) => r.partnerId));

  const rows = useMemo(() => {
    const list: { def: PartnerDef; inst: PartnerInstance | null }[] = [];
    for (const def of gd.partners) {
      const insts = account.partners.filter((p) => p.partnerId === def.id);
      if (insts.length) for (const inst of insts) list.push({ def, inst });
      else list.push({ def, inst: null });
    }
    const k = q.trim().toLowerCase();
    return list
      .filter((r) => !k || `${r.def.name} ${r.def.passive.name} ${r.def.class}`.toLowerCase().includes(k))
      .filter((r) => (cls === 'all' ? true : cls === 'same' ? r.def.class === ch.class : r.def.class === cls))
      .filter((r) => (owned === 'owned' ? !!r.inst : true))
      .filter((r) => (rarity ? r.def.rarity === rarity : true))
      .map((r) => {
        const inst = r.inst ?? { ...HYPOTHETICAL, id: `__try-${r.def.id}`, partnerId: r.def.id, locked: false, notes: '', createdAt: '', updatedAt: '' };
        return { ...r, score: scorer.scoreWith(inst) };
      })
      .sort((a, b) => Number(!!b.inst) - Number(!!a.inst) || Number(recIds.has(b.def.id)) - Number(recIds.has(a.def.id)) || b.score - a.score);
  }, [gd, account.partners, q, cls, owned, rarity, ch.class, scorer, recIds]);

  const equip = async (inst: PartnerInstance) => {
    const def = gd.partnerById[inst.partnerId];
    const holders = partnerHolders(account.characters, inst.id, characterId);
    let move = false;
    if (holders.length) {
      move = await confirm({
        title: `${def.name} is equipped on ${holders.map((c) => gd.characterById[c]?.name ?? c).join(', ')}`,
        body: `Move it to ${ch.name}? It will be unequipped from the other character (in the game, a partner is equipped on one character at a time).`,
        confirmLabel: 'Move here',
      });
      if (!move) return;
    }
    equipPartner(characterId, inst.id, move);
    toast(`${def.name} equipped on ${ch.name}. Ctrl+Z does not cover partners; use Change partner to switch back.`, 'success');
    onClose();
  };

  return (
    <Modal title={`Select a partner for ${ch.name}`} onClose={onClose} size="wide" testId="partner-gallery" footer={<button className="btn" onClick={onClose} data-testid="partner-cancel">Cancel</button>}>
      <div className="row wrap" style={{ marginBottom: 10, gap: 8 }}>
        <div className="row" style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--faint)' }} />
          <input className="input" style={{ paddingLeft: 28, width: 200 }} placeholder="Search partners" value={q} onChange={(e) => setQ(e.target.value)} data-testid="partner-search" autoFocus />
        </div>
        <select className="select sm" value={cls} onChange={(e) => setCls(e.target.value as typeof cls)} aria-label="Class">
          <option value="all">All classes</option>
          <option value="same">Same class as {ch.name}</option>
          {CLASS_IDS.map((c) => (
            <option key={c} value={c}>
              {gd.classes.find((x) => x.id === c)?.name ?? c}
            </option>
          ))}
        </select>
        <Seg size="sm" value={rarity} onChange={setRarity} options={[{ value: 0, label: 'Any ★' }, { value: 5, label: '5★' }, { value: 4, label: '4★' }, { value: 3, label: '3★' }]} />
        <Seg size="sm" value={owned} onChange={setOwned} options={[{ value: 'all', label: 'All partners' }, { value: 'owned', label: 'My collection' }]} />
      </div>
      <p className="small muted" style={{ margin: '0 0 10px' }}>
        "Score" is {ch.name}'s current build score ({scorer.unit}) with that partner, using the supported stat bonuses and combat effects at the Optimizer's configured uptimes. Partners not in your collection are scored at Lv 60, Promotion 5, E0. Ego skills and unmodeled passive effects are not counted - see the recommendations.
      </p>
      <div className="partner-grid">
        {rows.map(({ def, inst, score }) => {
          const isCurrent = !!inst && inst.id === st.partnerInstanceId;
          const holders = inst ? partnerHolders(account.characters, inst.id) : [];
          const delta = scorer.current > 0 ? (score / scorer.current - 1) * 100 : 0;
          return (
            <div key={inst?.id ?? def.id} className={`partner-tile ${isCurrent ? 'current' : ''}`} data-testid="partner-tile">
              <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <PartnerAvatar partnerId={def.id} size={56} />
                <div className="stack tight grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <b className="ellipsis" title={def.name}>{def.name}</b>
                    <Stars n={def.rarity} />
                  </div>
                  <div className="row wrap" style={{ gap: 4 }}>
                    <ClassTag cls={def.class} />
                    {recIds.has(def.id) && <span className="badge ok">recommended</span>}
                  </div>
                  <span className="tiny muted">{inst ? `Lv ${inst.level} · P${inst.ascend} · E${inst.limitBreak}` : 'Not in your collection'}</span>
                </div>
              </div>
              <div className="tiny" style={{ marginTop: 6 }}>{statLine(def, inst ?? HYPOTHETICAL)}</div>
              <div className="tiny muted partner-passive" title={partnerPassiveText(def, inst?.limitBreak ?? 0)}>
                <b>{def.passive.name}:</b> {partnerPassiveText(def, inst?.limitBreak ?? 0)}
              </div>
              <div className="row between" style={{ marginTop: 8 }}>
                <span className="small" title={`${ch.name}'s build score with ${def.name}`}>
                  {fmtScore(score, scorer.unit)} <span className={delta > 0.05 ? 'pos' : delta < -0.05 ? 'neg' : 'faint'}>{delta >= 0 ? '+' : ''}{delta.toFixed(1)}%</span>
                </span>
                {isCurrent ? (
                  <span className="badge ok">
                    <Check size={11} /> equipped
                  </span>
                ) : inst ? (
                  <button className="btn sm primary" onClick={() => void equip(inst)} data-testid="partner-equip">
                    Equip
                  </button>
                ) : (
                  <button className="btn sm" onClick={() => setAdding(def)} data-testid="partner-add-equip">
                    Add & equip
                  </button>
                )}
              </div>
              {holders.length > 0 && !isCurrent && <span className="tiny warn-text">On {holders.map((c) => gd.characterById[c]?.name ?? c).join(', ')}</span>}
            </div>
          );
        })}
        {rows.length === 0 && <p className="muted">No partner matches these filters.</p>}
      </div>
      {adding && (
        <PartnerProgressDialog
          def={adding}
          title={`Add ${adding.name} to your collection`}
          confirmLabel="Add and equip"
          onCancel={() => setAdding(null)}
          onConfirm={(p) => {
            const id = addPartner(adding.id, p);
            equipPartner(characterId, id);
            toast(`${adding.name} added and equipped on ${ch.name}.`, 'success');
            setAdding(null);
            onClose();
          }}
        />
      )}
    </Modal>
  );
}

export function PartnerProgressDialog(props: {
  def: PartnerDef;
  title: string;
  confirmLabel: string;
  initial?: Pick<PartnerInstance, 'level' | 'ascend' | 'limitBreak'>;
  onCancel(): void;
  onConfirm(p: Pick<PartnerInstance, 'level' | 'ascend' | 'limitBreak'>): void;
}) {
  const [level, setLevel] = useState(props.initial?.level ?? 60);
  const [ascend, setAscend] = useState(props.initial?.ascend ?? 5);
  const [lb, setLb] = useState(props.initial?.limitBreak ?? 0);
  const maxLevel = (ascend + 1) * 10;
  const valid = level >= 1 && level <= maxLevel;
  return (
    <Modal
      title={props.title}
      onClose={props.onCancel}
      size="narrow"
      testId="partner-progress"
      footer={
        <>
          <button className="btn" onClick={props.onCancel}>
            Cancel
          </button>
          <button className="btn primary" disabled={!valid} onClick={() => props.onConfirm({ level, ascend, limitBreak: lb })} data-testid="partner-progress-ok">
            {props.confirmLabel}
          </button>
        </>
      }
    >
      <div className="row" style={{ gap: 12, marginBottom: 12 }}>
        <PartnerAvatar partnerId={props.def.id} size={56} />
        <div className="small muted">Copy these from the partner's screen in the game.</div>
      </div>
      <div className="stack">
        <div className="row">
          <span className="small" style={{ width: 110 }}>Promotion</span>
          <Seg size="sm" value={ascend} onChange={(v) => { setAscend(v); setLevel((l) => Math.min(l, (v + 1) * 10)); }} options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} />
        </div>
        <div className="row">
          <span className="small" style={{ width: 110 }}>Level (max {maxLevel})</span>
          <NumberInput size="sm" width={70} min={1} max={maxLevel} value={level} onChange={(v) => setLevel(Math.round(v ?? 1))} invalid={!valid} testId="partner-level" />
        </div>
        <div className="row">
          <span className="small" style={{ width: 110 }}>Ego Manifestation</span>
          <Seg size="sm" value={lb} onChange={setLb} options={[0, 1, 2, 3, 4].map((n) => ({ value: n, label: `E${n}` }))} />
        </div>
        <div className="small">Adds: {statLine(props.def, { level, ascend, limitBreak: lb })}</div>
      </div>
    </Modal>
  );
}
