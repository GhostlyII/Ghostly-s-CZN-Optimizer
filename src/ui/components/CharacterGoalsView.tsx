import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Sparkles, X } from 'lucide-react';
import type { CharacterDef, Fragment } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { getStatView } from '../statView';
import type { BuildRank } from '../../domain/calc/buildRank';
import { characterSetup } from '../../domain/calc/accountRanks';
import { buildIssues, GRADE_STEPS, nextStepText } from '../../domain/calc/gradeGoals';
import { planRoster, reachesA, rosterParticipants, type RosterPlan, type RosterProgress } from '../../domain/optimizer/roster';
import { rosterTimeLeftText } from '../../domain/optimizer/rosterEta';
import { autoThreads } from '../../domain/optimizer/parallel';
import type { SearchProgress } from '../../domain/optimizer/types';
import { optimizerClient, type RunningSearch } from '../../domain/optimizer/client';
import { newId } from '../../domain/io/importer';
import { sameConfig } from '../searchInputs';
import { Avatar, BuildRankBadge, Callout, InfoTip, Modal } from './common';
import { CharacterRankHelp } from './CharacterListExtras';

/**
 * Characters → Goals: every owned character in priority order, below A first ("needs work"), then the
 * rest with their distance to SSS ("Fully built"). Optimize roster finds one build per character
 * (domain/optimizer/roster.ts) and applies it after review.
 */
export function CharacterGoalsView(props: { characters: CharacterDef[]; ranks: Map<string, BuildRank>; priority: string[]; onOpen(id: string, browseOrder?: string[]): void }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const [rosterOpen, setRosterOpen] = useState(false);
  const shown = new Set(props.characters.map((c) => c.id));

  const rows = useMemo(() => {
    const worn = new Map<string, Fragment[]>();
    for (const f of account.inventory) if (f.equippedBy) worn.set(f.equippedBy, [...(worn.get(f.equippedBy) ?? []), f]);
    return props.priority
      .filter((id) => shown.has(id) && account.characters[id]?.owned)
      .map((id) => {
        const r = props.ranks.get(id) ?? null;
        const s = characterSetup(gd, account, id);
        const frags = worn.get(id) ?? [];
        return { id, r, issues: buildIssues(gd, s.p, s.cfg, s.profile, frags, r), locked: !!account.characters[id]?.locked };
      });
  }, [gd, account, props.ranks, props.priority, props.characters]);
  const below = rows.filter((x) => !x.r || !reachesA(x.r));
  const built = rows.filter((x) => x.r && reachesA(x.r)).sort((a, b) => b.r!.percent - a.r!.percent);

  const row = (x: (typeof rows)[number]) => {
    const c = gd.characterById[x.id];
    return (
      <tr key={x.id} className="goal-row" onClick={() => props.onOpen(x.id, [...below, ...built].map(item => item.id))} data-testid={`goal-row-${x.id}`}>
        <td className="num muted goal-num">{props.priority.indexOf(x.id) + 1}</td>
        <td>
          <div className="row goal-name">
            <Avatar character={c} size={28} />
            <span className="ellipsis" title={c.name}>{c.name}</span>
            {x.locked && <span className="badge" title="Build locked: Optimize roster leaves it as it is">Locked</span>}
          </div>
        </td>
        <td>
          {x.r && x.r.pieces > 0 ? (
            <CharacterRankHelp characterId={x.id} rank={x.r}>
              <BuildRankBadge r={x.r} height={18} showPercent />
            </CharacterRankHelp>
          ) : <span className="muted small">No pieces</span>}
        </td>

        <td className="small num">{x.r?.usefulRolls != null ? <>{x.r.usefulRolls} useful rolls{x.r.standardUsefulRolls != null && <div className="muted">Recommended build: {x.r.standardUsefulRolls}</div>}</> : '-'}</td>
        <td className="small goal-next">{x.r && x.r.pieces > 0 ? nextStepText(x.r) : 'Equip pieces or run the Optimizer.'}</td>
        <td className="small goal-issues">{x.issues.length ? x.issues.join(' · ') : <span className="muted">—</span>}</td>
      </tr>
    );
  };
  const table = (list: typeof rows) => (
    <div className="goal-table-wrap">
      <table className="tbl goal-table">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>Character</th>
            <th>Grade</th>

            <th className="num">
              Useful rolls <InfoTip>Sub-stat rolls in the recommended stats, out of 36 (six +5 Legendary pieces).</InfoTip>
            </th>
            <th>Next step</th>
            <th>Held back by</th>
          </tr>
        </thead>
        <tbody>{list.map(row)}</tbody>
      </table>
    </div>
  );

  return (
    <div className="stack" data-testid="char-goals">
      <div className="card goal-head">
        <div className="goal-ladder">
          {GRADE_STEPS.map((s) => (
            <div key={s.rank} className="goal-step" title={s.meaning}>
              <b>{s.label}</b> {s.name} <span className="muted num">{s.at}%</span>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          A and above need the required stat goals. S and above also need the optional goals from the chosen build. SSS is an extremely well built character.
        </p>
        <div className="row wrap" style={{ gap: 10 }}>
          <button className="btn primary" onClick={() => setRosterOpen(true)} data-testid="roster-open">
            <Sparkles size={15} /> Optimize roster
          </button>
          <span className="small muted">
            {built.length} of {rows.length} at A or better · {below.length} need work
          </span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Plans builds for your whole roster at once without sharing fragments. Builds that meet their required goals win first; after that, characters higher in your list (Characters → List) get the stronger builds. Optional goals only change the grade. Results depend on the builds found.
        </p>
      </div>
      {below.length > 0 && (
        <section className="stack tight">
          <h3 className="goal-title">Needs work (below A)</h3>
          {table(below)}
        </section>
      )}
      {built.length > 0 && (
        <section className="stack tight">
          <h3 className="goal-title">Built (A and up), closest to SSS first</h3>
          {table(built)}
        </section>
      )}
      {rows.length === 0 && <p className="muted">No owned characters match these filters.</p>}
      {rosterOpen && <RosterDialog priority={props.priority} onClose={() => setRosterOpen(false)} />}
    </div>
  );
}

export function RosterDialog(props: { priority: string[]; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const applyRosterPlan = useApp((s) => s.applyRosterPlan);
  const toast = useUi((s) => s.toast);
  const [progress, setProgress] = useState<RosterProgress | null>(null);
  const [plan, setPlan] = useState<RosterPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  // "Working" feedback: elapsed time, and live counts from the search that is running.
  const [elapsed, setElapsed] = useState(0);
  const [live, setLive] = useState<SearchProgress | null>(null);
  const startedAt = useRef(0);
  const running = progress !== null && plan === null && error === null;
  const cancelled = useRef(false);
  const finishing = useRef(false);
  const current = useRef<RunningSearch | null>(null);
  // Who takes part: remembered on this PC as the characters left out, so new characters start included.
  const [excluded, setExcludedState] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('czno.rosterExcluded') ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const setExcluded = (next: Set<string>) => {
    setExcludedState(next);
    try {
      localStorage.setItem('czno.rosterExcluded', JSON.stringify([...next]));
    } catch {
      /* not remembered */
    }
  };
  const all = useMemo(() => rosterParticipants(gd, account, props.priority), [gd, account, props.priority]);
  const include = useMemo(() => new Set(all.members.filter((id) => !excluded.has(id))), [all, excluded]);
  const { members, locked } = useMemo(() => rosterParticipants(gd, account, props.priority, include), [gd, account, props.priority, include]);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed(Date.now() - startedAt.current), 500);
    return () => clearInterval(t);
  }, [running]);

  const start = async () => {
    cancelled.current = false;
    finishing.current = false;
    setPlan(null);
    setError(null);
    setProgress({ step: 'search', done: 0, total: members.length, searches: 0 });
    startedAt.current = Date.now();
    setElapsed(0);
    setLive(null);
    const threads = account.settings.optimizerThreads || autoThreads(navigator.hardwareConcurrency);
    try {
      const result = await planRoster({
        gd,
        account,
        order: props.priority,
        layer: getStatView(),
        include,
        // The combination step runs in the optimizer worker, so the window keeps responding.
        combine: (m, t) => optimizerClient().combineRoster(newId('combine'), m, t),
        newId: () => newId('roster'),
        onProgress: setProgress,
        isCancelled: () => cancelled.current,
        finishEarly: () => finishing.current,
        run: (req) => {
          const r = optimizerClient().runParallel(req, threads, setLive);
          current.current = r;
          return r.promise;
        },
      });
      setPlan(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      current.current = null;
    }
  };
  const cancel = () => {
    cancelled.current = true;
    current.current?.cancel();
  };
  /** Stops searching but keeps what was found: the sharing step still runs (the owner, 2026-11-20). */
  const finishNow = () => {
    finishing.current = true;
    current.current?.cancel();
  };

  const changed = plan?.entries.filter((e) => e.slots && (e.changes > 0 || (e.recommendation?.automatic && (account.characters[e.characterId]?.automaticProfileId !== e.recommendation.profileId || !sameConfig(account.optimizerConfigs[e.characterId], e.recommendation.config))))) ?? [];
  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    const assignments = Object.fromEntries(changed.map((e) => [e.characterId, e.slots!]));
    try {
      const recommendations = Object.fromEntries(changed.filter(e => e.recommendation?.automatic).map(e => [e.characterId, e.recommendation!]));
      await applyRosterPlan(assignments, recommendations);
      toast(`Roster plan applied to ${changed.length} character${changed.length === 1 ? '' : 's'}. Ctrl+Z restores piece assignments; restore the safety backup for recommendation settings too.`, 'success');
      props.onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setApplying(false); }
  };
  const stepText = (p: RosterProgress) =>
    p.step === 'search'
      ? `Searching builds: ${p.characterId ? gd.characterById[p.characterId]?.name : ''}${p.recommendation ? ` - ${p.recommendation}` : ''} (${p.done + 1} of ${p.total})${rosterTimeLeftText(elapsed, p.done, p.total) ? `, ${rosterTimeLeftText(elapsed, p.done, p.total)}` : ''}`
      : p.step === 'combine'
        ? 'Sharing pieces between characters…'
        : `Finding a build for ${p.characterId ? gd.characterById[p.characterId]?.name : ''} from the pieces left…`;

  return (
    <Modal
      title="Optimize roster"
      size="wide"
      onClose={() => {
        cancel();
        props.onClose();
      }}
      testId="roster-dialog"
      footer={
        <>
          <button
            className="btn"
            onClick={() => {
              cancel();
              props.onClose();
            }}
          >
            {plan ? 'Close' : 'Cancel'}
          </button>
          {!plan && !running && (
            <button className="btn primary" onClick={() => void start()} disabled={members.length === 0} data-testid="roster-start">
              <Play size={15} /> Start
            </button>
          )}
          {running && progress?.step === 'search' && (
            <button className="btn" onClick={finishNow} data-testid="roster-finish-now" title="Stop searching and keep what has been found: the plan is built from the characters searched so far. Characters not searched yet keep what the others leave them.">
              Finish now
            </button>
          )}
          {running && (
            <button className="btn" onClick={cancel} data-testid="roster-cancel" title="Stop and throw the whole plan away">
              <X size={15} /> Stop
            </button>
          )}
          {plan && (
            <button className="btn primary" onClick={() => void apply()} disabled={applying || changed.length === 0 || plan.status === 'cancelled'} data-testid="roster-apply">
              Apply to {changed.length} character{changed.length === 1 ? '' : 's'}
            </button>
          )}
        </>
      }
    >
      <div className="stack">
        {!plan && (
          <p className="small">
            Finds one build for {members.length} of your {all.members.length + all.locked.length} owned characters ({all.locked.length} locked), so no piece is used twice. Each character is optimized for its role using
            its own Optimizer settings when you have selected a recommendation. Otherwise, it compares optimized candidates from each built-in recommendation and chooses the highest grade found (then percentage; source order breaks ties). Higher-priority characters get first claim on contested pieces
            (Characters → List order). Sharing pieces can change the final grade; allocation still favors stat goals and strength for the chosen role.
            {locked.length > 0 && ` Locked characters keep their builds: ${locked.map((id) => gd.characterById[id].name).join(', ')}.`}
            {' '}Automatic comparisons share each character's search time budget. Nothing changes until Apply. A backup is saved first; Ctrl+Z restores pieces, and the backup also restores recommendation settings.
          </p>
        )}
        {!plan && !running && (
          <div className="stack tight" data-testid="roster-picker">
            <div className="row wrap" style={{ gap: 8 }}>
              <b className="small">Characters to optimize ({members.length} of {all.members.length})</b>
              <button className="btn sm" onClick={() => setExcluded(new Set())} data-testid="roster-pick-all">
                All
              </button>
              <button className="btn sm" onClick={() => setExcluded(new Set(all.members))} data-testid="roster-pick-none">
                None
              </button>
              <span className="tiny muted">Characters left out keep their builds, and their pieces are not taken.</span>
            </div>
            <div className="roster-pick-grid">
              {[...all.members, ...all.locked].map((id) => {
                const c = gd.characterById[id];
                const isLocked = all.locked.includes(id);
                const on = !isLocked && !excluded.has(id);
                return (
                  <label key={id} className={`roster-pick ${on ? 'on' : ''} ${isLocked ? 'disabled' : ''}`} title={isLocked ? `${c.name}: build locked, not optimized` : c.name} data-testid={`roster-pick-${id}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={isLocked}
                      onChange={() => {
                        const next = new Set(excluded);
                        if (next.has(id)) next.delete(id);
                        else next.add(id);
                        setExcluded(next);
                      }}
                    />
                    <Avatar character={c} size={28} />
                    <span className="ellipsis small">{c.name}</span>
                    {isLocked && <span className="tiny muted">Locked</span>}
                  </label>
                );
              })}
            </div>
          </div>
        )}
        {running && progress && (
          <div className="stack tight" data-testid="roster-progress">
            <div className="row" style={{ gap: 10 }}>
              <span className="spinner" aria-hidden="true" />
              <b className="small">{stepText(progress)}</b>
            </div>
            <div className="progress working">
              <div style={{ width: `${Math.round(progress.step === 'search' ? ((progress.done + 0.5) / Math.max(1, progress.total)) * 85 : 90)}%` }} />
            </div>
            <span className="small muted num" data-testid="roster-working">
              {formatElapsed(elapsed)} elapsed · {progress.searches} search{progress.searches === 1 ? '' : 'es'} done
              {live ? ` · ${live.nodes.toLocaleString()} partial builds checked in this search` : ''}
            </span>
          </div>
        )}
        {error && <Callout kind="bad">{error}</Callout>}
        {plan && <RosterResult plan={plan} />}
      </div>
    </Modal>
  );
}

function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function RosterResult(props: { plan: RosterPlan }) {
  const gd = useApp((s) => s.gd);
  const { plan } = props;
  const lost = plan.entries.filter((e) => !e.slots && e.loses > 0);
  return (
    <div className="stack" data-testid="roster-result">
      {plan.status === 'cancelled' && <Callout kind="warn">Stopped before the plan was finished; nothing can be applied. Start again to finish it.</Callout>}
      <p className="small">
        At A or better: <b>{plan.counts.a[0]}</b> now → <b>{plan.counts.a[1]}</b> with this plan. At S or better: <b>{plan.counts.s[0]}</b> → <b>{plan.counts.s[1]}</b>. {plan.searches} searches.
      </p>
      {lost.length > 0 && (
        <Callout kind="warn">
          No build found for {lost.map((e) => gd.characterById[e.characterId].name).join(', ')} with the pieces left; they lose pieces to higher-priority characters.
          Better pieces, a lower priority for others, or a build lock would help.
        </Callout>
      )}
      {plan.skipped.length > 0 && <p className="small muted">Left out (builds unchanged): {plan.skipped.map((id) => gd.characterById[id].name).join(', ')}.</p>}
      {plan.notes.map((n) => (
        <p key={n} className="small muted">
          {n}
        </p>
      ))}
      <div className="goal-table-wrap">
        <table className="tbl goal-table">
          <thead>
            <tr>
              <th>Character</th>
              <th>Recommendation</th>
              <th>Now</th>
              <th>With the plan</th>
              <th className="num">Pieces changed</th>
            </tr>
          </thead>
          <tbody>
            {plan.entries.map((e) => {
              const c = gd.characterById[e.characterId];
              return (
                <tr key={e.characterId} data-testid={`roster-row-${e.characterId}`}>
                  <td>
                    <div className="row goal-name">
                      <Avatar character={c} size={26} />
                      <span className="ellipsis" title={c.name}>{c.name}</span>
                    </div>
                  </td>
                  <td className="small">{e.recommendation ? <>{e.recommendation.name}<div className="tiny muted">{e.recommendation.automatic ? 'Automatic' : 'Your selection'}</div></> : 'Unchanged'}</td>
                  <td>{e.before ? <BuildRankBadge r={e.before} height={16} showPercent /> : <span className="muted small">No pieces</span>}</td>
                  <td>{e.after ? <BuildRankBadge r={e.after} height={16} showPercent /> : <span className="muted small">No build</span>}</td>
                  <td className="small num">{e.slots ? (e.changes ? `${e.changes} of 6` : 'No change') : e.loses ? `Loses ${e.loses}` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
