import { favoritesFirst } from '../favorites';
import { Lock, LockOpen, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { bossEntries, gameIdToCharacter, saveBossTeam, type BossEntry } from '../../domain/teams/bosses';
import {
  FSO_LIVE,
  fsoGroups,
  liveFsoGroup,
  nextTeamFor,
  repeatedMembers,
  RIFT_LIVE,
  RIFT_SECTION_LABEL,
  slotRoles,
  suggestFso,
  suggestRift,
  TEAM_SIZE,
  type RiftSection,
} from '../../domain/teams/modes';
import type { Weakness } from '../../domain/teams/recommend';
import { effectivePlans, emptyPlan, legacyToMigrate, readLegacyPlans, swapSlots, validPlan, type Plan } from '../../domain/teams/modePlans';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { AttrDot, Avatar, GameImage } from './common';
import { CopyTeamMenu } from './TeamPresets';
import { includeNote, TeamIncludePicker } from './TeamIncludePicker';
import { SearchSelect } from './SearchSelect';
import '../styles/phase3.css';
import '../styles/laneB.css';
import '../styles/teamsLayout.css';

/**
 * Teams for Full-Scale Offensive and The Great Rift (the owner, 2026-11-22): one team per boss or section, 3 combatants each, nobody in two
 * teams. Click a slot and then a character (or drag a character onto a slot, or one placed character onto another slot to swap them);
 * "Suggest" fills the empty teams. Saved in the account data (Settings.modePlans); the old browser-storage plan is copied in once (Q33).
 */
const DRAG_TYPE = 'text/x-czno-character';
const SLOT_DRAG_TYPE = 'text/x-czno-slot';

interface Column {
  title: string;
  sub: string;
  picture: string | null;
  attributes: Weakness[];
  testId: string;
  /** Where 'Save to boss' keeps this team (Settings.bossTeams): the boss entry, or the Great Rift section. */
  bossKey: string;
}

export function TeamsModePlanner(props: { mode: 'fso' | 'rift' }) {
  const gd = useApp((s) => s.gd);
  const characters = useApp((s) => s.account.characters);
  const owned = useMemo(() => new Set(gd.characters.filter((c) => characters[c.id]?.owned).map((c) => c.id)), [gd, characters]);
  const entries = useMemo(() => bossEntries(), []);
  const groups = useMemo(() => fsoGroups(entries), [entries]);
  const [groupKey, setGroupKey] = useState(() => liveFsoGroup(groups)?.key ?? '');
  const group = groups.find((g) => g.key === groupKey) ?? null;
  const herald: BossEntry | null = useMemo(() => entries.find((e) => e.bossId === RIFT_LIVE.bossModel && e.recommendedTeams.length > 0) ?? entries.find((e) => e.bossId === RIFT_LIVE.bossModel) ?? null, [entries]);

  const columns: Column[] =
    props.mode === 'fso'
      ? (group?.bosses ?? []).map((b) => ({ title: b.name, sub: 'Recommended attribute', picture: b.picture, attributes: b.attributes as Weakness[], testId: `plan-boss-${b.bossId}`, bossKey: b.id }))
      : (['vanguard', 'rearguard'] as RiftSection[]).map((sec, i) => ({
          title: RIFT_SECTION_LABEL[sec],
          sub: `${sec === 'vanguard' ? RIFT_LIVE.turns.vanguard : RIFT_LIVE.turns.rearguard} turns`,
          picture: null,
          attributes: [[...RIFT_LIVE.amplify].sort((a, b) => b.percent - a.percent)[i]?.attribute as Weakness].filter(Boolean),
          testId: `plan-${sec}`,
          bossKey: `rift:${sec}`,
        }));
  const planKey = props.mode === 'fso' ? `fso:${groupKey}` : 'rift:live';
  const savedPlans = useApp((s) => s.account.settings.modePlans);
  const updateSettings = useApp((s) => s.updateSettings);
  const [legacy] = useState(readLegacyPlans);
  // Once: a plan only in the old browser storage is saved into the account (the old value stays as a fallback).
  useEffect(() => {
    const add = legacyToMigrate(useApp.getState().account.settings.modePlans, legacy);
    if (add) updateSettings({ modePlans: add });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const plan = validPlan(effectivePlans(savedPlans, legacy)[planKey], columns.length, (id) => !!gd.characterById[id]);
  const setPlan = (next: Plan) => updateSettings({ modePlans: { ...effectivePlans(useApp.getState().account.settings.modePlans, legacy), [planKey]: next } });
  const [active, setActive] = useState<{ team: number; slot: number } | null>(null);
  // Include characters (not saved), the press count of "Suggest new team" per team, and a short note under the buttons.
  const [include, setInclude] = useState<string[]>([]);
  const [cursors, setCursors] = useState<number[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [mutedNote, setMutedNote] = useState<string | null>(null);
  useEffect(() => {
    setActive(null);
    setCursors([]);
    setNote(null);
    setMutedNote(null);
  }, [planKey]);
  const searchOwned = useMemo(() => (include.length ? new Set([...owned, ...include]) : owned), [owned, include]);
  // Locked slots (optional field in the account data, same shape as the plan; a lock only counts while its slot holds someone).
  // Locks are kept by character, so a lock follows the character when it is moved, swapped or copied.
  const savedLocks = useApp((s) => s.account.settings.modePlanLocks?.[planKey]);
  const lockedIds = new Set(plan.flat().filter((id): id is string => !!id && !!savedLocks?.includes(id)));
  const locks: boolean[][] = plan.map((row) => row.map((id) => !!id && lockedIds.has(id)));
  const setLockedIds = (ids: string[]) => updateSettings({ modePlanLocks: { ...(useApp.getState().account.settings.modePlanLocks ?? {}), [planKey]: ids } });
  const toggleLock = (id: string) => setLockedIds(lockedIds.has(id) ? [...lockedIds].filter((x) => x !== id) : [...lockedIds, id]);
  const bossTeams = useApp((s) => s.account.settings.bossTeams);
  const saveToBoss = (col: Column, members: string[]) => {
    updateSettings({ bossTeams: saveBossTeam(useApp.getState().account.settings.bossTeams, col.bossKey, members, new Date().toISOString()) });
    useUi.getState().toast(`Saved this team under ${col.title}. It fills that boss's empty slots when the boss comes back.`, 'success');
  };
  // When a rotation has no plan yet, its EMPTY slots are filled from the team saved for each boss (only characters not already placed).
  const autoFilled = useRef<string | null>(null);
  useEffect(() => {
    if (autoFilled.current === planKey || !columns.length) return;
    autoFilled.current = planKey;
    const current = useApp.getState().account.settings;
    if (current.modePlans?.[planKey]) return;
    const next = plan.map((r) => [...r]);
    let changed = false;
    columns.forEach((col, t) => {
      const saved = current.bossTeams?.[col.bossKey]?.[0];
      if (!saved) return;
      for (const id of saved.members.slice(0, TEAM_SIZE)) {
        const s = next[t].findIndex((x) => !x);
        if (s >= 0 && !next.flat().includes(id) && gd.characterById[id] && owned.has(id)) { next[t][s] = id; changed = true; }
      }
    });
    if (changed) setPlan(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey]);

  const placed = new Map<string, number>();
  plan.forEach((row, t) => row.forEach((id) => id && placed.set(id, t)));
  const total = columns.length * TEAM_SIZE;

  /** Put a character in a slot; if it already sits in another slot it moves (nobody is ever in two teams). */
  const place = (id: string, team: number, slot: number) => {
    const next = plan.map((row) => row.map((x) => (x === id ? null : x)));
    next[team][slot] = id;
    setPlan(next);
  };
  const firstEmpty = (team?: number): { team: number; slot: number } | null => {
    const teams = team === undefined ? plan.map((_, i) => i) : [team];
    for (const t of teams) {
      const s = plan[t]?.findIndex((x) => !x) ?? -1;
      if (s >= 0) return { team: t, slot: s };
    }
    return null;
  };
  const pick = (id: string) => {
    if (placed.has(id)) return;
    const target = active ?? firstEmpty();
    if (!target) return;
    place(id, target.team, target.slot);
    setActive(null);
  };
  const remove = (team: number, slot: number) => {
    setPlan(plan.map((row, t) => row.map((x, s) => (t === team && s === slot ? null : x))));
    const gone = plan[team]?.[slot];
    if (gone && lockedIds.has(gone)) setLockedIds([...lockedIds].filter((x) => x !== gone));
    // The removed card's buttons disappear: keep keyboard focus on the same slot.
    setTimeout(() => document.querySelector<HTMLElement>(`[data-testid="plan-slot-${team}-${slot}"] .plan-slot-main`)?.focus(), 0);
  };
  /** "Fill teams": only the empty slots; characters already placed (locked or not) stay. */
  const suggest = () => {
    if (!plan.some((row) => row.some((x) => !x))) return;
    const taken = new Set(plan.flat().filter((x): x is string => !!x));
    const keep = plan.map((row) => row.filter((x): x is string => !!x));
    const q = { owned: searchOwned, include, keep };
    const row = props.mode === 'fso' ? suggestFso(gd, q, group?.bosses ?? [], taken) : suggestRift(gd, q, taken);
    const next = plan.map((r) => [...r]);
    plan.forEach((_, t) => {
      const team = row[t];
      if (!team) return;
      for (const id of team.members) {
        const slot = next[t].findIndex((x) => !x);
        if (slot < 0) break;
        if (!next.flat().includes(id)) next[t][slot] = id;
      }
    });
    setPlan(next);
    setCursors([]);
    const missing = include.filter((id) => !next.flat().includes(id));
    setNote(missing.length ? includeNote(missing.map((id) => gd.characterById[id]?.name ?? id)) : null);
    // A team that still has empty slots although someone sits in it: no recommended team has those characters.
    const stuck = [...new Set(next.flatMap((r, t) => (r.some((x) => !x) && plan[t].some((x) => !x) && plan[t].some(Boolean) && !row[t] ? plan[t].filter((x): x is string => !!x) : [])))];
    setMutedNote(stuck.length ? `No recommended team has ${stuck.map((id) => gd.characterById[id]?.name ?? id).join(', ')}; empty slots left` : null);
  };
  /** "Suggest new team": re-rolls this team's unlocked slots with the next best team that keeps the locked ones. */
  const suggestNew = (t: number) => {
    const others = new Set(plan.flatMap((r, i) => (i === t ? [] : r)).filter((x): x is string => !!x));
    const col = columns[t];
    const res = nextTeamFor(gd, { owned: searchOwned, include }, col?.attributes[0] ?? 'all', plan[t], locks[t] ?? [], others, cursors[t] ?? 0);
    if (!res) return setNote(`No other team is possible for ${col?.title ?? 'this team'} with the locked characters.`);
    setPlan(plan.map((r, i) => (i === t ? res.slots : r)));
    setCursors((c) => {
      const n = [...c];
      n[t] = res.next;
      return n;
    });
    setNote(res.wrapped ? `No more teams for ${col?.title ?? 'this team'}: starting again from the best.` : null);
  };
  const useGameTeam = (members: string[], team: number) => {
    const next = plan.map((row, t) => (t === team ? Array<string | null>(TEAM_SIZE).fill(null) : row.map((x) => (members.includes(x ?? '') ? null : x))));
    members.slice(0, TEAM_SIZE).forEach((id, s) => (next[team][s] = id));
    setPlan(next);
  };
  const repeats = repeatedMembers(plan);
  const anyEmptySlot = plan.some((row) => row.some((x) => !x));
  const attrName = (a: string) => gd.attributes.find((x) => x.id === a)?.name ?? a;

  return (
    <div className="tl-page plan" data-testid={`plan-${props.mode}`}>
      <div className="tl-top" data-testid="plan-top">
        <div className="tl-col" data-testid="plan-boss-col">
      {props.mode === 'fso' ? (
        <div className="card tight stack" style={{ gap: 8 }} data-testid="plan-fso-card">
          <div className="row wrap" style={{ gap: 10 }}>
            <b>Rotation</b>
          {/* No 'live' claim and no dates: the game tables carry none and none is confirmed (the owner, 2026-11-27). */}
          <SearchSelect size="sm" chevron options={groups.map((g) => ({ value: g.key, label: g.label }))} value={groupKey} onChange={setGroupKey} ariaLabel="Rotation" testId="plan-fso-group" />
          </div>
          <TipsFold testId="plan-fso-note">
          <span className="small muted">
            These bosses appear to match a Full-Scale Offensive rotation (seen {FSO_LIVE.seenOn}). The app does not know when a rotation is live: check the game for the current schedule.
          </span>
          </TipsFold>
        </div>
      ) : (
        <RiftRules picture={herald?.picture ?? null} />
      )}
        </div>
        <div className="tl-col" data-testid="plan-controls">
      <div className="card tight row wrap" data-testid="plan-counter-card" style={{ gap: 8 }}>
        <b className="plan-counter" data-testid="plan-counter">
          {placed.size} / {total}
        </b>
        <span className="small muted">Each team is locked to its {props.mode === 'fso' ? 'boss' : 'section'}; a character can be in only one team.</span>
        <span style={{ flex: 1 }} />
        <button className="btn primary sm" onClick={suggest} disabled={!owned.size || !anyEmptySlot} title={anyEmptySlot ? 'Fill every empty slot with no character twice; characters you placed (and locked ones) stay' : 'Every slot is filled; remove someone to get a suggestion for it'} data-testid="plan-suggest">
          <Sparkles size={13} /> Fill teams
        </button>
        <button className="btn sm" onClick={() => { setPlan(emptyPlan(columns.length)); setLockedIds([]); setCursors([]); setNote(null); setMutedNote(null); }} disabled={!placed.size} data-testid="plan-clear">
          <Trash2 size={13} /> Clear
        </button>
      </div>
      <div className="card tight" data-testid="plan-include-card">
        <TeamIncludePicker value={include} onChange={setInclude} owned={owned} testId="plan-include" />
      </div>
      {note && <p className="small warn-text" data-testid="plan-note">{note}</p>}
      {mutedNote && <p className="small faint" data-testid="plan-note-empty">{mutedNote}</p>}
      {!owned.size && <p className="small warn-text">Mark the characters you own (Teams → Chaos roster, or each character page) to get suggestions.</p>}
      {repeats.length > 0 && <p className="small bad-text" data-testid="plan-repeats">In two teams: {repeats.map((id) => gd.characterById[id]?.name ?? id).join(', ')}</p>}
        </div>
      </div>
      <section className="tl-main" data-testid="plan-main">
      <div className="plan-scroll" data-testid="plan-scroll">
      <div className="plan-columns" style={{ gridTemplateColumns: `repeat(${Math.max(1, columns.length)}, minmax(300px, 1fr))` }}>
        {columns.map((col, t) => (
          <div key={col.testId} className="card plan-column" data-testid={col.testId}>
            <div className="plan-head">
              {col.picture && (
                <span className="boss-face">
                  <GameImage path={col.picture} alt={col.title}>
                    <span className="boss-face-fallback">{col.title.slice(0, 1)}</span>
                  </GameImage>
                </span>
              )}
              <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                <b className="ellipsis">{col.title}</b>
                <span className="row small muted" style={{ gap: 4 }}>
                  {col.sub}
                  {col.attributes.map((a) => (a === 'all' ? null : <AttrDot key={a} attr={a} size={16} />))}
                  {col.attributes.filter((a) => a !== 'all').map(attrName).join(', ')}
                </span>
              </div>
              {/* Same actions in every column; disabled until the column has a character. */}
              {(() => {
                const members = (plan[t] ?? []).filter((x): x is string => !!x);
                const none = members.length === 0;
                return (
                  <span className="row plan-head-actions" style={{ marginLeft: 'auto', gap: 4 }}>
                    <button className="btn sm" disabled={none} onClick={() => saveToBoss(col, members)} title={none ? 'Add a character to this team first' : (bossTeams?.[col.bossKey] ?? []).length ? 'Save this team under the boss again (the newest saved team fills empty slots)' : 'Save this team under the boss'} data-testid={`plan-save-${t}`}>
                      Save to boss
                    </button>
                    <CopyTeamMenu members={members} from={props.mode} testId={`plan-copy-${t}`} disabled={none} />
                  </span>
                );
              })()}
            </div>
            <div className="plan-slots">
              {plan[t]?.map((id, s) => {
                const on = active?.team === t && active.slot === s;
                return (
                  <div
                    key={s}
                    className={`plan-slot ${id ? 'filled' : 'empty'} ${on ? 'on' : ''}`}
                    onClick={() => setActive(on ? null : { team: t, slot: s })}
                    draggable={!!id}
                    onDragStart={(e) => {
                      if (id) e.dataTransfer.setData(SLOT_DRAG_TYPE, `${t}:${s}`);
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      const from = e.dataTransfer.getData(SLOT_DRAG_TYPE);
                      if (from) {
                        const [ft, fs] = from.split(':').map(Number);
                        if (!(ft === t && fs === s)) setPlan(swapSlots(plan, { team: ft, slot: fs }, { team: t, slot: s }));
                        return;
                      }
                      const dropped = e.dataTransfer.getData(DRAG_TYPE);
                      if (dropped) place(dropped, t, s);
                    }}
                    role="group"
                    aria-label={id ? `${gd.characterById[id]?.name ?? id}, slot ${s + 1}` : `Empty slot ${s + 1}`}
                    data-testid={`plan-slot-${t}-${s}`}
                  >
                    {id ? <MemberCard id={id} team={plan[t]} attribute={col.attributes[0] ?? 'all'} onRemove={() => remove(t, s)} locked={!!locks[t]?.[s]} onLock={() => toggleLock(id)} on={on} where={`${col.title} slot ${s + 1}`} /> : (
                      // The click bubbles to the slot, which does the selecting (so a click on the padding works too).
                      <button type="button" className="plan-slot-main plan-slot-empty" aria-pressed={on} aria-label={`${on ? 'Pick a character below' : 'Add character'}, ${col.title} slot ${s + 1}`}>
                        {on ? <span className="small">Pick a character below</span> : (<><Plus size={14} aria-hidden="true" /><span className="small">Add character</span></>)}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <button className="btn sm plan-new" onClick={() => suggestNew(t)} disabled={!owned.size} title="Try the next suggested team. Locked characters stay in place." data-testid={`plan-new-${t}`}>
              <RefreshCw size={13} /> Suggest new team
            </button>
          </div>
        ))}
      </div>
      </div>

      {props.mode === 'rift' && herald && herald.recommendedTeams.length > 0 && (
        <div className="card tight plan-game-teams" data-testid="plan-game-teams">
          <b>The game's own recommended teams for {herald.name}</b>
          <div className="stack" style={{ gap: 10, marginTop: 8 }}>
            {herald.recommendedTeams.map((rt) => {
              const ids = rt.members.map((g) => gameIdToCharacter(g, gd.assets.characters)).filter((x): x is string => !!x);
              return (
                <div key={rt.id} className="row wrap plan-game-team" style={{ gap: 10 }}>
                  {ids.map((id) => gd.characterById[id] && <Avatar key={id} character={gd.characterById[id]} size={48} />)}
                  <span className="plan-game-team-names">{rt.name}</span>
                  <span style={{ flex: 1 }} />
                  <button className="btn ghost" onClick={() => useGameTeam(ids, 0)}>Use as Vanguard</button>
                  <button className="btn ghost" onClick={() => useGameTeam(ids, 1)}>Use as Rearguard</button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card tight" data-testid="plan-roster">
        <div className="small muted" style={{ marginBottom: 6 }}>
          {active ? `Pick a character for ${columns[active.team]?.title}, slot ${active.slot + 1}.` : 'Click a character to put it in the first empty slot, or drag it onto a slot. Characters already in a team are not listed; remove one from its team to get it back.'}
        </div>
        <div className="plan-roster">
          {favoritesFirst(gd.characters.filter((c) => owned.has(c.id) && !placed.has(c.id)), characters)
            .map((c) => (
              <button
                key={c.id}
                className="plan-roster-cell"
                draggable
                onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, c.id)}
                onClick={() => pick(c.id)}
                title={c.name}
                data-testid={`plan-char-${c.id}`}
              >
                <Avatar character={c} size={56} />
                <span className="small ellipsis">{c.name}</span>
              </button>
            ))}
        </div>
      </div>
      </section>
    </div>
  );
}

function MemberCard(props: { id: string; team: (string | null)[]; attribute: Weakness; onRemove(): void; locked: boolean; onLock(): void; on: boolean; where: string }) {
  const gd = useApp((s) => s.gd);
  const c = gd.characterById[props.id];
  const members = props.team.filter((x): x is string => !!x);
  const role = slotRoles(gd, members, props.attribute).find((r) => r.characterId === props.id);
  if (!c) return null;
  const teamDetail = role && role.detail.length > 0 ? `Team: ${role.detail.slice(0, 3).join(' · ')}` : undefined;
  // The main button's click bubbles to the slot (select / unselect); Lock and Remove stop it.
  return (
    <>
      <button type="button" className="plan-slot-main" aria-pressed={props.on} aria-label={`${c.name}, ${props.where}`} title={teamDetail}>
        <Avatar character={c} size={52} />
        <span className="plan-member-text">
          <span className="plan-member-title">
            <AttrDot attr={c.attribute} size={16} />
            <b className="plan-member-name">{c.name}</b>
          </span>
          <span className="plan-roles" data-testid="plan-role">
            {role?.roles.map((r) => (
              <span key={r} className="badge">
                {r}
              </span>
            ))}
          </span>
        </span>
      </button>
      <span className="plan-slot-ctl">
        <button type="button" className={`btn ghost sm icon plan-lock ${props.locked ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); props.onLock(); }} aria-pressed={props.locked} aria-label={`Lock ${c.name}`} title={props.locked ? 'Locked: Suggest new team keeps this character. Click to unlock.' : 'Lock this character so Suggest new team keeps it'} data-testid="plan-lock">
          {props.locked ? <Lock size={15} /> : <LockOpen size={15} />}
        </button>
        <button type="button" className="btn ghost sm icon" onClick={(e) => { e.stopPropagation(); props.onRemove(); }} aria-label={`Remove ${c.name}`} title={`Remove ${c.name}`} data-testid="plan-remove">
          <X size={15} />
        </button>
      </span>
    </>
  );
}

/** Long text folded to about 3 lines with a Show all toggle; the toggle stays visible where there is no layout (tests). */
function TipsFold(props: { testId: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(true);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = body.current;
    const check = () => { if (el && !open && el.clientHeight > 0) setOverflows(el.scrollHeight > el.clientHeight + 1); };
    check();
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);
  return (
    <div className="tl-fold">
      <div ref={body} className={`tl-fold-body ${open ? '' : 'folded'}`} data-testid={`${props.testId}-body`}>{props.children}</div>
      {(open || overflows) && (
        <button type="button" className="btn ghost sm tl-fold-toggle" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={`${props.testId}-toggle`}>
          {open ? 'Show less' : 'Show all'}
        </button>
      )}
    </div>
  );
}

function RiftRules(props: { picture: string | null }) {
  return (
    <div className="card tight stack" style={{ gap: 6 }} data-testid="rift-rules">
      <div className="row wrap" style={{ gap: 8 }}>
        {props.picture && (
          <span className="boss-face">
            <GameImage path={props.picture} alt={RIFT_LIVE.bossName}>
              <span className="boss-face-fallback">H</span>
            </GameImage>
          </span>
        )}
        <b>{RIFT_LIVE.bossName}</b>
        {RIFT_LIVE.amplify.map((a) => (
          <span key={a.attribute} className="row tiny" style={{ gap: 3 }}>
            <AttrDot attr={a.attribute} size={14} /> +{a.percent}%
          </span>
        ))}
        <span className="badge" title="These bonuses are not in the game files the app reads, so they were copied from the game by hand on this date. If the game has changed them since, they may be out of date.">Last checked {RIFT_LIVE.seenOn}</span>
      </div>
      <TipsFold testId="rift-tips">
      <ul className="small rift-rules-list">
        {RIFT_LIVE.rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
        <li>
          Vanguard {RIFT_LIVE.turns.vanguard} turns, Rearguard {RIFT_LIVE.turns.rearguard}; the Vanguard's leftover turns add to the Rearguard's limit (max {RIFT_LIVE.turns.carryOverMax}).
        </li>
      </ul>
      <h4 className="small" style={{ margin: '4px 0 0' }} data-testid="rift-tips-heading">Tips</h4>
      <ul className="small rift-rules-list" data-testid="rift-tips-list">
        {RIFT_LIVE.tips.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      </TipsFold>
    </div>
  );
}
