import type { ReactNode } from 'react';
import { ArrowRight, CheckCircle2, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { compareBuilds, swapPlan } from '../../domain/loadouts/compare';
import { SLOT_IDS, type Fragment, type SlotId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useResults } from '../../state/results';
import { useUi } from '../../state/ui';
import { SlotGrid } from '../components/BuildPanel';
import { Callout, Empty, InfoTip, PartnerAvatar, SetBadge } from '../components/common';
import { SearchSelect } from '../components/SearchSelect';
import { FINAL_LABEL, fmtDiff, fmtFinal, fmtScore } from '../format';
import { useBuild, useOptimizerConfig, useRatingContext } from '../hooks';
import { enabledConstraints } from '../../domain/optimizer/prepare';
import { searchInputsKey, searchRunKey } from '../searchInputs';
import { useStatView } from '../statView';
import { ratePiece } from '../../domain/calc/pieceRating';
import { EquipDialog } from './OptimizerPage';
import '../styles/compare.css';

type Pieces = Partial<Record<SlotId, Fragment | null>>;

function useSources(characterId: string) {
  const loadouts = useApp((s) => s.account.loadouts).filter((l) => l.characterId === characterId);
  const run = useResults((s) => s.byCharacter[characterId]);
  const options = [{ value: 'current', label: 'Current build' }];
  for (const l of loadouts) options.push({ value: `loadout:${l.id}`, label: `Saved build: ${l.name}` });
  run?.report.results.forEach((_, i) => options.push({ value: `result:${i}`, label: `Optimizer result #${i + 1}` }));
  return { options, loadouts, run };
}

export function ComparePage({ navigation }: { navigation?: ReactNode } = {}) {
  const gd = useApp((s) => s.gd);
  const target = useUi((s) => s.compare);
  const uiChar = useUi((s) => s.characterId);
  const go = useUi((s) => s.go);
  const characterId = target?.characterId ?? uiChar ?? null;
  const hasOwned = useApp((s) => Object.values(s.account.characters).some((c) => c.owned));
  const hasFragments = useApp((s) => s.account.inventory.length > 0);
  if (!hasOwned && !hasFragments) return <div className="page" data-testid="page-compare"><h1>Compare builds</h1>{navigation}<Empty title={!hasOwned ? 'No owned characters yet' : 'No fragments yet'} actions={<button className="btn primary" onClick={() => go('import')}>Import / Sync from game</button>}>Import your account or sync from game to bring in your roster and fragments. You can also add fragments in Inventory and mark characters owned on Characters.</Empty></div>;
  const picker = (
    <SearchSelect
      options={gd.characters.map((c) => ({ value: c.id, label: c.name }))}
      value={characterId ?? ''}
      onChange={(v) => go('compare', { characterId: v || null, compare: v ? { characterId: v, left: 'current', right: 'current' } : null })}
      placeholder="Choose a character…"
      ariaLabel="Character" clearable
      testId="compare-character"
    />
  );
  return (
    <div className="page" data-testid="page-compare">
      <div className="page-head">
        <div>
          <h1>Compare builds</h1>
          <p>
            Compare the current equipment, saved builds and optimizer results side by side.{' '}
            <InfoTip>
              This page compares builds that already exist; it does not make new ones. The choices come from the character's current gear, their Saved builds, and the results of the last Optimizer run. The usual way here is the <b>Compare</b> button on an
              optimizer result or a saved build. You get the stat differences and a step-by-step swap plan.
            </InfoTip>
          </p>
        </div>
        <div className="actions">
          {characterId && picker}
        </div>
      </div>
      {navigation}
      {characterId ? <CompareView key={characterId} characterId={characterId} initialLeft={target?.characterId === characterId ? target.left : 'current'} initialRight={target?.characterId === characterId ? target.right : 'current'} /> : <div className="card"><Empty title="Choose a character" actions={picker}>Compare their current build with a saved build or an Optimizer result.</Empty></div>}
    </div>
  );
}

function CompareView(props: { characterId: string; initialLeft: string; initialRight: string }) {
  const go = useUi((s) => s.go);
  const rating = useRatingContext(props.characterId);
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const inventory = useApp((s) => s.account.inventory);
  const ch = gd.characterById[props.characterId];
  const { options, loadouts, run } = useSources(props.characterId);
  const [left, setLeft] = useState(props.initialLeft);
  const [right, setRight] = useState(props.initialRight === props.initialLeft && options.length > 1 ? options[1].value : props.initialRight);
  const [equipOpen, setEquipOpen] = useState(false);
  const current = useBuild(props.characterId);
  const partnerInstanceId = useApp((s) => s.account.characters[props.characterId]?.partnerInstanceId ?? null);
  const partnerInst = useApp((s) => s.account.partners.find((p) => p.id === partnerInstanceId) ?? null);
  const partnerDef = partnerInst ? gd.partnerById[partnerInst.partnerId] ?? null : null;
  const cfg = useOptimizerConfig(props.characterId);
  const objective = cfg.objective;
  const statView = useStatView();
  const targets = useMemo(() => enabledConstraints(cfg, statView), [cfg, statView]);
  const inputKey = useMemo(() => searchInputsKey(gd, account), [gd, account]);
  const runKey = searchRunKey(cfg, run?.partnerInstanceId === undefined ? 'current' : run.partnerInstanceId ?? 'none', inputKey, statView);
  const resultOutdated = !!run && run.cfgKey !== runKey;
  const showingOutdatedResult = resultOutdated && [left, right].some(key => key.startsWith('result:'));
  const rightResultOutdated = resultOutdated && right.startsWith('result:');
  const byId = useMemo(() => new Map(inventory.map((f) => [f.id, f])), [inventory]);

  const resolve = (key: string): { pieces: Pieces; missing: number } => {
    if (key === 'current') return { pieces: current.equipped, missing: 0 };
    let ids: Partial<Record<string, string>> = {};
    if (key.startsWith('loadout:')) ids = loadouts.find((l) => l.id === key.slice(8))?.slots ?? {};
    if (key.startsWith('result:')) ids = run?.report.results[Number(key.slice(7))]?.itemIds ?? {};
    let missing = 0;
    const pieces: Pieces = {};
    for (const s of SLOT_IDS) {
      const id = ids[s];
      if (!id) continue;
      const f = byId.get(id);
      if (f) pieces[s] = f;
      else missing++;
    }
    return { pieces, missing };
  };
  const L = useMemo(() => resolve(left), [left, current, byId, loadouts, run]); // eslint-disable-line react-hooks/exhaustive-deps
  const R = useMemo(() => resolve(right), [right, current, byId, loadouts, run]); // eslint-disable-line react-hooks/exhaustive-deps
  const leftEquipped = Object.fromEntries(Object.entries(L.pieces).filter(([, f]) => f)) as Partial<Record<SlotId, Fragment>>;
  const cmp = compareBuilds(gd, current.prepared, objective, props.characterId, leftEquipped, R.pieces, targets);
  const steps = left === 'current' ? swapPlan(gd, props.characterId, cmp) : [];
  const changed = Object.fromEntries(cmp.slots.map((s) => [s.slot, s.changed ? 'changed' : 'same'])) as Partial<Record<SlotId, 'changed' | 'same'>>;
  const d = cmp.score.proposed - cmp.score.current;

  if (options.length === 1 && left === 'current' && right === 'current') {
    return (
      <div className="card">
        <Empty title="Choose a build to compare" actions={
          <button className="btn primary" onClick={() => go('optimizer', { characterId: props.characterId })}>Open Optimizer</button>
        }>
          Run the Optimizer or save a build for {ch.name} to compare it with their current build.
        </Empty>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="card tight row wrap">
        <SearchSelect options={options} value={left} onChange={setLeft} ariaLabel="Compare from" testId="cmp-left" />
        <ArrowRight size={16} className="faint" />
        <SearchSelect options={options} value={right} onChange={setRight} ariaLabel="Compare to" testId="cmp-right" />
        <span className="grow" />
        <span className="row small muted" style={{ gap: 6 }} title="Both sides are scored with this partner" data-testid="cmp-partner">
          <PartnerAvatar partnerId={partnerDef?.id ?? null} size={24} />
          Partner: {partnerDef?.name ?? (current.prepared.partner.name || 'none')}
        </span>
        <span className="small muted">Score <InfoTip>{cmp.score.unit}{cmp.score.exact ? '' : ', estimate'}</InfoTip>:</span>
        <b className="num">{fmtScore(cmp.score.current, cmp.score.unit)}</b>
        <ArrowRight size={14} />
        <b className="num">{fmtScore(cmp.score.proposed, cmp.score.unit)}</b>
        <span className={`badge ${d > 1e-9 ? 'ok' : d < -1e-9 ? 'bad' : ''}`}>
          {d >= 0 ? '+' : '−'}
          {fmtScore(Math.abs(d), cmp.score.unit)}
        </span>
        {left === 'current' && right !== 'current' && (
          <button className="btn primary sm" onClick={() => setEquipOpen(true)} disabled={rightResultOutdated || !cmp.slots.some((s) => s.changed && s.proposed)}>
            Equip this build
          </button>
        )}
      </div>
      {showingOutdatedResult && <div data-testid="cmp-result-outdated"><Callout kind="warn">This optimizer result is out of date. Run Optimize again before applying it. Both sides below use your current character and scoring settings.</Callout></div>}
      {(L.missing > 0 || R.missing > 0) && <Callout kind="warn">{L.missing + R.missing} piece(s) referenced by a saved build or result no longer exist in your inventory; those slots show as empty.</Callout>}
      <p className="tiny muted compare-legend" data-testid="compare-legend">
        Colours compare each side with the other. Green: higher or new on this side. Red (left side only): what you would lose, because it is higher or missing on the right. Grey: lower or the same.
      </p>
      <div className="grid cols-2">
        <div className="card">
          <h2>{options.find((o) => o.value === left)?.label}</h2>
          <SlotGrid equipped={L.pieces} highlight={changed} comparison={{ side: 'left', pieces: R.pieces, otherLabel: right === 'current' ? 'your current piece' : right.startsWith('result:') ? 'the result piece' : 'the right-hand piece' }} rate={(f) => ratePiece(gd, rating, f)} ratedFor={props.characterId} />
        </div>
        <div className="card">
          <h2>{options.find((o) => o.value === right)?.label}</h2>
          <SlotGrid equipped={R.pieces} highlight={changed} comparison={{ side: 'right', pieces: L.pieces, otherLabel: left === 'current' ? 'your current piece' : 'the left-hand piece' }} rate={(f) => ratePiece(gd, rating, f)} ratedFor={props.characterId} />
        </div>
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h2>Stat changes</h2>
          <table className="tbl" data-testid="cmp-stats">
            <thead>
              <tr>
                <th>Stat</th>
                <th className="num">Left</th>
                <th className="num">Right</th>
                <th className="num">Change</th>
                <th className="num">%</th>
              </tr>
            </thead>
            <tbody>
              {cmp.stats
                .filter((s) => Math.abs(s.current) > 1e-9 || Math.abs(s.proposed) > 1e-9)
                .map((s) => (
                  <tr key={s.stat}>
                    <td>
                      {FINAL_LABEL[s.stat]}{' '}
                      {s.targetProposed !== undefined && <span title={targets.filter(t => t.stat === s.stat).map(t => {
                        const value = (t.basis === 'screen' ? cmp.proposed.screenFinals : cmp.proposed.finals)[s.stat];
                        return `${t.basis === 'screen' ? 'Before combat' : 'In combat'}: ${fmtFinal(s.stat, value)}${t.min !== undefined ? `; minimum ${fmtFinal(s.stat, t.min)}` : ''}${t.max !== undefined ? `; maximum ${fmtFinal(s.stat, t.max)}` : ''}`;
                      }).join('\n')}>{s.targetProposed ? <CheckCircle2 size={12} className="pos" /> : <XCircle size={12} className="neg" />}</span>}
                    </td>
                    <td className="num">{fmtFinal(s.stat, s.current)}</td>
                    <td className="num">{fmtFinal(s.stat, s.proposed)}</td>
                    <td className={`num ${s.diff > 1e-9 ? 'pos' : s.diff < -1e-9 ? 'neg' : 'faint'}`}>{fmtDiff(s.stat, s.diff)}</td>
                    <td className="num faint">{s.pct === null ? '' : `${s.pct >= 0 ? '+' : ''}${s.pct.toFixed(1)}%`}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="tiny faint">Colors only show direction; whether a change matters depends on the character (see the score above). Stat goals (✓/✗) come from the chosen build type.</p>
        </div>
        <div className="stack">
          <div className="card">
            <h2>Set effects</h2>
            <div className="stack tight small">
              {cmp.sets.kept.map((s) => (
                <div key={s} className="row">
                  <SetBadge setId={s} /> <span className="muted">kept</span>
                </div>
              ))}
              {cmp.sets.gained.map((s) => (
                <div key={s} className="row">
                  <SetBadge setId={s} /> <span className="pos">gained</span>
                </div>
              ))}
              {cmp.sets.lost.map((s) => (
                <div key={s} className="row">
                  <SetBadge setId={s} /> <span className="neg">lost</span>
                </div>
              ))}
              {cmp.sets.kept.length + cmp.sets.gained.length + cmp.sets.lost.length === 0 && <span className="muted">No set effects on either side.</span>}
            </div>
          </div>
          {left === 'current' && (
            <div className="card">
              <h2>Swap plan</h2>
              {steps.length === 0 ? (
                <p className="muted small">Nothing to change.</p>
              ) : (
                <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
                  {steps.map((s, i) => (
                    <li key={i}>{s.text}</li>
                  ))}
                </ol>
              )}
              {cmp.affectedCharacters.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <Callout kind="warn" title="Other characters affected">
                    {cmp.affectedCharacters.map((a) => `${gd.characterById[a.characterId]?.name ?? a.characterId} would lose ${a.slots.map((s) => gd.slotById[s].name).join(', ')}`).join('; ')}.
                  </Callout>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {equipOpen && !rightResultOutdated && <EquipDialog characterId={props.characterId} pieces={R.pieces} onClose={() => setEquipOpen(false)} title={`Equip "${options.find((o) => o.value === right)?.label}" on ${ch.name}?`} />}
    </div>
  );
}
