import { Bookmark, ChevronsDown, Lock, LockOpen, RotateCcw, Search, Shuffle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { hasAllIncluded, recency, recommendTeams, supportBreadth, teamSourceLines, teamsFor, teamsForByAttribute, type TeamOption, type TeamResult, type Weakness } from '../../domain/teams/recommend';
import { bossEntries, entryLabel, removeBossTeam, saveBossTeam, type BossEntry } from '../../domain/teams/bosses';
import { ATTRIBUTE_IDS, type AttributeId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { searchInputsKey } from '../searchInputs';
import '../styles/phase3.css';
import { BossPanel } from './BossPanel';
import { BossPicker } from './BossPicker';
import { CopyTeamMenu, SavedTeamPresets } from './TeamPresets';
import { CharacterTeamsView } from './CharacterTeamsView';
import { includeNote, TeamIncludePicker } from './TeamIncludePicker';
import '../styles/teamsLayout.css';
import '../styles/laneB.css';
import { AttrDot, Avatar, Empty, InfoTip, Toggle } from './common';
import { RosterPicker } from './RosterPicker';
import { SearchSelect } from './SearchSelect';

/**
 * Recommended teams against the enemy's weaknesses, for the player's roster (the app's "owned" flag:
 * clicking a portrait marks that character owned or not). Nothing is calculated until "Find
 * recommended teams"; a result remembers what it was found for and says when that changed.
 * the owner, 2026-10-29: lock a shown team (kept by later searches), "New teams" (the next teams in the same
 * ranking for every unlocked cell) and, with several weaknesses, no repeated character anywhere.
 */
export function TeamRecommender() {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const characters = account.characters;
  const updateSettings = useApp((s) => s.updateSettings);
  // 'Open in Teams' starts clean: no boss, no weakness, no options, just this character's best teams (the owner, 2026-11-27).
  // Read once, when the page opens (not on every render): the saved boss is cleared a single time.
  const [arrivedFor] = useState(() => {
    const f = useUi.getState().teamsFocus;
    if (f) rememberBoss(null);
    return f;
  });
  const [weak, setWeak] = useState<Weakness[]>(() => (arrivedFor ? [] : rememberedBoss()?.attributes ?? []));
  // The picked boss (its recommended attributes fill `weak`); null = weaknesses chosen by hand.
  const [boss, setBoss] = useState<BossEntry | null>(() => (arrivedFor ? null : rememberedBoss()));
  const [noShared, setNoShared] = useState(false);
  const [allDistinct, setAllDistinct] = useState(false);
  // Locked teams by "weakness#row"; teams already shown per weakness, skipped by New teams.
  const [locks, setLocks] = useState<Map<string, TeamOption>>(new Map());
  const [skip, setSkip] = useState<Map<Weakness, Set<string>>>(new Map());
  const [exhausted, setExhausted] = useState(0);
  // Characters every team must contain (1-2), the teams added by "Show more" per weakness, and the columns with nothing more to show.
  const [include, setInclude] = useState<string[]>([]);
  const [more, setMore] = useState<Map<Weakness, TeamOption[]>>(new Map());
  const [noMore, setNoMore] = useState<Set<string>>(new Set());
  const [count, setCount] = useState(3);
  const [result, setResult] = useState<{ key: string; r: TeamResult } | null>(null);
  const [busy, setBusy] = useState(false);
  // "Find best teams for": one character's teams (Sproot, then Prydwen, then built from roles).
  // 'Open in Teams' arrives with a character: it glows in the roster and its teams are shown (the owner, 2026-11-27).
  const focus = arrivedFor;
  const [forId, setForId] = useState(focus ?? '');
  const [charResult, setCharResult] = useState<{ id: string; key: string; teams: TeamOption[]; groups: { attribute: AttributeId; teams: TeamOption[] }[]; filtered?: boolean } | null>(null);
  const [mode, setMode] = useState<'weak' | 'char'>(focus ? 'char' : 'weak');
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (pending.current !== null) clearTimeout(pending.current); }, []);
  const clearResults = () => {
    if (pending.current !== null) clearTimeout(pending.current);
    pending.current = null;
    setBusy(false);
    setResult(null);
    setCharResult(null);
    setLocks(new Map());
    setSkip(new Map());
    setExhausted(0);
    setMore(new Map());
    setNoMore(new Set());
  };
  const pickable = useMemo(() => [...gd.characters].sort((a, b) => recency(gd, b.id) - recency(gd, a.id)), [gd]);
  const owned = useMemo(() => new Set(gd.characters.filter((c) => characters[c.id]?.owned).map((c) => c.id)), [gd, characters]);
  // No build or gear value on Teams (the owner, 2026-11-22): a character is viable whatever its Memory Fragments, so builds never order teams.
  const value = (_id: string) => 0;
  // An unowned character picked for "Include" is searched as if owned (the picker only offers them when Show unowned is on).
  const searchOwned = useMemo(() => (include.length ? new Set([...owned, ...include]) : owned), [owned, include]);
  const distinct = noShared && allDistinct && weak.length > 1;
  const inputKey = useMemo(() => searchInputsKey(gd, account), [gd, account]);
  const key = `${weak.join()}|${noShared}|${distinct}|${count}|${inputKey}${include.length ? `|inc:${include.join()}` : ''}`;
  const outdated = !!result && result.key !== key;
  const charOutdated = !!charResult && charResult.key !== `${forId}|${weak.join()}|${count}|${inputKey}${include.length ? `|inc:${include.join()}` : ''}`;

  // A support's teams say whether it suits several Main DPS attributes or specific ones; inferred from the team buffs, so the card says so.
  const breadthNote = (id: string, t: TeamOption) => {
    const mine = t.roles.find((m) => m.characterId === id)?.roles ?? [];
    const role = t.main === id ? 'Main DPS' : mine.length ? mine.join(', ') : 'Teammate';
    const name = gd.characterById[id]?.name ?? id;
    if (t.main === id) return `${name} is the Main DPS of this team.`;
    const b = supportBreadth(id);
    const tail = b === 'general' ? ' Suits several Main DPS attributes (inferred from its team buffs on every ally).' : b === 'specialised' ? ' Specialised: its team buffs go to certain attributes or characters (inferred).' : '';
    return `${name}: ${role} in this team.${tail}`;
  };
  // An alternative that still shares teammates with an earlier team in its row says so (a different team was not available).
  const sharedNote = (teams: TeamOption[], i: number) => {
    if (i === 0) return '';
    const dup = teams[i].members.filter((m) => m !== forId && teams.slice(0, i).some((p) => p.members.includes(m)));
    return dup.length ? ` Shares ${dup.map((m) => gd.characterById[m]?.name ?? m).join(', ')} with a team before it (no more different team was available).` : '';
  };
  const attrName = (w: Weakness) => (w === 'all' ? 'All attributes' : (gd.attributes.find((x) => x.id === w)?.name ?? w));
  const toggleWeak = (w: Weakness) => {
    setBoss(null);
    rememberBoss(null);
    setWeak(weak.includes(w) ? weak.filter((x) => x !== w) : [...weak, w]);
  };
  const pickBoss = (e: BossEntry | null) => {
    setBoss(e);
    rememberBoss(e);
    setWeak(e ? [...e.attributes] : []);
  };
  const saved = boss ? (account.settings.bossTeams?.[boss.id] ?? []) : [];
  const saveTeam = (t: TeamOption) => {
    if (boss) updateSettings({ bossTeams: saveBossTeam(account.settings.bossTeams, boss.id, t.roles.map((m) => m.characterId), new Date().toISOString()) });
  };
  const removeTeam = (id: string) => {
    if (boss) updateSettings({ bossTeams: removeBossTeam(account.settings.bossTeams, boss.id, id) });
  };
  const savedKeys = new Set(saved.map((t) => [...t.members].sort().join('+')));
  const isSaved = (t: TeamOption) => savedKeys.has(t.roles.map((m) => m.characterId).sort().join('+'));
  const why = (t: TeamOption, w: Weakness) => {
    if (!boss) return undefined;
    const main = gd.characterById[t.main]?.name ?? t.main;
    return w === 'all' ? `${main} leads.` : `${main} leads: ${attrName(w)} is ${boss.name}'s weakness.`;
  };
  const saveProps = (t: TeamOption, w: Weakness) => (boss ? { onSave: () => saveTeam(t), isSaved: isSaved(t), why: why(t, w) } : {});
  const lockKey = (w: Weakness, row: number) => `${w}#${row}`;
  const run = (nextSkip: Map<Weakness, Set<string>>, prev: TeamResult | null) => {
    if (pending.current !== null) clearTimeout(pending.current);
    setMode('weak');
    setBusy(true);
    setExhausted(0);
    setMore(new Map());
    setNoMore(new Set());
    // Locks stay only while their cell and all their members still exist.
    const kept = new Map([...locks].filter(([k, t]) => {
      const [w, row] = k.split('#');
      return weak.includes(w as Weakness) && Number(row) < count && t.members.every((m) => searchOwned.has(m));
    }));
    setLocks(kept);
    setSkip(nextSkip);
    const locked = Array.from({ length: count }, (_, row) => weak.map((w) => kept.get(lockKey(w, row)) ?? null));
    // Let the button show "Finding…" before the work starts.
    pending.current = setTimeout(() => {
      pending.current = null;
      const r = recommendTeams(gd, { weaknesses: weak, owned: searchOwned, value, count, noShared, allDistinct: distinct, locked, skip: weak.map((w) => nextSkip.get(w) ?? new Set()), ...(include.length ? { include } : {}) });
      // New teams: cells that had a team and now have none ran out of alternatives.
      if (prev) setExhausted(r.rows.flatMap((row, ri) => row.filter((t, ci) => !t && prev.rows[ri]?.[ci])).length);
      setResult({ key, r });
      setMode('weak');
      setBusy(false);
    }, 20);
  };
  // The previous teams stay (dimmed) until the new ones are ready, so the page does not jump while
  // calculating, even with repeated clicks (the owner, 2026-10-29).
  const find = () => {
    setCharResult(null);
    run(new Map(), null);
  };
  const newTeams = () => {
    if (!result) return;
    const prev = result.r;
    const next = new Map([...skip].map(([w, keys]) => [w, new Set(keys)]));
    prev.rows.forEach((row, ri) => row.forEach((t, ci) => {
      const w = prev.weaknesses[ci];
      if (t && locks.get(lockKey(w, ri))?.key !== t.key) next.set(w, (next.get(w) ?? new Set<string>()).add(t.key));
    }));
    run(next, prev);
  };
  const toggleLock = (w: Weakness, row: number, t: TeamOption) => {
    const next = new Map(locks);
    if (next.get(lockKey(w, row))?.key === t.key) next.delete(lockKey(w, row));
    else next.set(lockKey(w, row), t);
    setLocks(next);
  };
  const lockProps = (w: Weakness, row: number, t: TeamOption) => ({ locked: locks.get(lockKey(w, row))?.key === t.key, onLock: () => toggleLock(w, row, t) });
  const findFor = (ignoreWeakness = false) => {
    if (!forId) return;
    clearResults();
    // Weakness picked: only those attributes (it stays primary). None picked: the generic 'All Attributes' view, one team per attribute where possible.
    const picked = ignoreWeakness ? [] : weak.filter((w): w is AttributeId => w !== 'all');
    const groups = teamsForByAttribute(gd, forId, searchOwned, value, picked.length ? picked : null, picked.length ? Math.max(1, count) : 3, include);
    // A picked weakness is never dropped silently: with no team of that attribute the result is empty and says so (the owner: never relax a requirement).
    const teams = groups.length ? groups.flatMap((g) => g.teams) : picked.length ? [] : teamsFor(gd, forId, searchOwned, value, Math.max(count, 8), include);
    setCharResult({ id: forId, key: `${forId}|${ignoreWeakness ? '' : weak.join()}|${count}|${inputKey}${include.length ? `|inc:${include.join()}` : ''}`, teams, groups, filtered: picked.length > 0 });
    setMode('char');
  };
  /** "Show more teams" for one weakness column: the next 4 best teams, none already shown (shown teams are held fixed, then the search fills 4 more rows). */
  const showMore = (w: Weakness) => {
    if (!result) return;
    const ci = result.r.weaknesses.indexOf(w);
    const shown = [...result.r.rows.map((row) => row[ci]), ...(more.get(w) ?? [])].filter((t): t is TeamOption => !!t);
    // "No character twice anywhere": every team shown in the other columns is held fixed too, so its characters are taken.
    const others = distinct ? result.r.weaknesses.flatMap((x, i) => (i === ci ? [] : [...result.r.rows.map((row) => row[i]), ...(more.get(x) ?? [])])).filter((t): t is TeamOption => !!t) : [];
    const held = [...shown, ...others];
    // One weakness shows teams in a wrapping grid: add enough to fill the last row, at least 4. Several weaknesses are columns: always 4 rows.
    const extra = result.r.weaknesses.length === 1 ? fillRowCount(result.r.rows.length + (more.get(w) ?? []).length, gridColumns(document.querySelector('[data-testid="team-picks"]'))) : 4;
    const res = recommendTeams(gd, { weaknesses: [w], owned: searchOwned, value, count: held.length + extra, noShared, locked: held.map((t) => [t]), ...(include.length ? { include } : {}) });
    const added = res.rows.slice(held.length).map((row) => row[0]).filter((t): t is TeamOption => !!t);
    if (!added.length) return setNoMore((n) => new Set(n).add(w));
    setMore(new Map(more).set(w, [...(more.get(w) ?? []), ...added]));
    if (added.length < extra) setNoMore((n) => new Set(n).add(w));
  };
  /** The same for one attribute of "Find best teams for". */
  const showMoreChar = (a: AttributeId) => {
    if (!charResult) return;
    const g = charResult.groups.find((x) => x.attribute === a);
    if (!g) return;
    const next = teamsForByAttribute(gd, charResult.id, searchOwned, value, [a], g.teams.length + 4, include)[0]?.teams ?? g.teams;
    const groups = charResult.groups.map((x) => (x.attribute === a ? { ...x, teams: next } : x));
    setCharResult({ ...charResult, groups, teams: groups.flatMap((x) => x.teams) });
    if (next.length < g.teams.length + 4) setNoMore((n) => new Set(n).add(`char:${a}`));
  };
  const shownCells = result ? [...result.r.rows.flat(), ...[...more.values()].flat()].filter((t): t is TeamOption => !!t) : [];
  const charCells = charResult?.teams ?? [];
  const missingNote = (cells: TeamOption[]) => (include.length && cells.length > 0 && !cells.some((t) => hasAllIncluded(t, include)) ? includeNote(include.map((id) => gd.characterById[id]?.name ?? id)) : null);
  useEffect(() => {
    if (!focus) return;
    findFor();
    // Bring the teams and the glowing roster portrait into view.
    const t = window.setTimeout(() => { document.querySelector('[data-testid="teams-results"]')?.scrollIntoView?.({ block: 'start' }); }, 60);
    return () => window.clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // After a search finishes, bring the results into view when they start below the visible part of the window (small windows).
  useEffect(() => {
    if (busy || (!result && !charResult)) return;
    const el = document.querySelector('[data-testid="teams-results"]');
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const top = el.getBoundingClientRect().top;
    if (top > window.innerHeight - 120) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [result, charResult, busy]);

  const r = result?.r;
  const single = r && r.weaknesses.length === 1;
  const filled = r ? r.rows.flat().filter(Boolean).length : 0;

  return (
    <div className="tl-page" data-testid="teams-layout">
      <div className="tl-top" data-testid="teams-filters">
        <div className="tl-col" data-testid="teams-filters-left">
      <div className="card" data-testid="boss-card">
        {/* 5.0.135 -> 5.0.136 comfy round 2: the explanation moved into an info tip. */}
        <div className="card-head">
          <h2>Boss <InfoTip>Pick a boss from the strip, or type its name, to fill in the weakness: the attribute the game recommends for that fight. The current season comes first. Or choose the weakness by hand.</InfoTip></h2>
          {boss && (
            <button className="btn ghost sm" onClick={() => pickBoss(null)} data-testid="boss-clear">
              Clear boss
            </button>
          )}
        </div>
        <BossPicker selectedId={boss?.id ?? null} onPick={pickBoss} />
        {boss && (
          <div style={{ marginTop: 12 }}>
            <BossPanel entry={boss} canFind={owned.size > 0} busy={busy} owned={owned} saved={saved} onFind={find} onRemove={removeTeam} />
            <SavedTeamPresets entryId={boss.id} saved={saved} />
          </div>
        )}
      </div>
      {/* Layout round: "Find best teams for" sits under Boss so the two filter columns are about the same height. */}
      <div className="card" data-testid="teams-for">
        <div>
          <div className="card-head">
            <h2>Find teams around a character</h2>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <SearchSelect
              options={pickable.map((c) => ({ value: c.id, label: c.name, icon: <Avatar character={c} size={18} /> }))}
              value={forId}
              onChange={(v) => { clearResults(); setForId(v); setMode('char'); }}
              placeholder="Choose a character…"
              ariaLabel="Character"
              testId="teams-for-select"
            />
            <button className="btn primary sm" disabled={!forId} onClick={() => findFor()} data-testid="teams-for-find">
              <Search size={13} /> Find teams
            </button>
          </div>
          <p className="small faint" style={{ margin: '8px 0 0' }}>
            Recommended teams with this character first, then a team built from their roles. Teammates must be owned. Newest characters are listed first.
          </p>
        </div>
      </div>
        </div>
        <div className="tl-col" data-testid="teams-filters-right">
      <div className="card" data-testid="weakness-card">
        <div className="card-head">
          <h2>Enemy weakness <InfoTip>A boss is weak to one attribute, or to all of them. Pick several to plan for several bosses: each gets its own column. These are the same five attributes as the Attribute filter on the Characters page.</InfoTip></h2>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          {ATTRIBUTE_IDS.map((a) => (
            <button key={a} className={`chip ${weak.includes(a) ? 'on' : ''}`} onClick={() => toggleWeak(a)} data-testid={`weak-${a}`}>
              <AttrDot attr={a} /> {attrName(a)}
            </button>
          ))}
          <button className={`chip ${weak.includes('all') ? 'on' : ''}`} onClick={() => toggleWeak('all')} data-testid="weak-all">
            All attributes
          </button>
        </div>
      </div>
      <div className="card" data-testid="options-card">
        <div className="card-head"><h2>Options</h2></div>
          <div className="row wrap" style={{ gap: 10, marginTop: 12 }}>
            <Toggle
              checked={noShared}
              onChange={setNoShared}
              label={weak.length > 1 ? 'No shared characters, per row' : 'No shared characters'}
              title="For modes where a character can be in one team only. One weakness: the teams share no character. Several: each row's teams share no character; the same character can come back in another row."
              testId="no-shared"
            />
            {noShared && weak.length > 1 && (
              <Toggle
                checked={allDistinct}
                onChange={setAllDistinct}
                label="Across all rows too"
                title="No character appears twice anywhere in the grid. Rows are filled from the top, so lower rows get fewer and weaker teams, and cells stay empty when no team without a repeat is left."
                testId="no-shared-all"
              />
            )}
            <label className="row small" style={{ gap: 6 }}>
              {weak.length > 1 ? 'Rows' : 'Teams'}
              <select className="select sm" value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="How many teams" data-testid="team-count">
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn primary sm" disabled={busy || weak.length === 0 || owned.size === 0} onClick={find} data-testid="find-teams">
              <Search size={13} /> {busy ? 'Finding…' : 'Find teams for this enemy'}
            </button>
          </div>
          {(weak.length === 0 || owned.size === 0) && (
            <p className="tiny faint" style={{ margin: '6px 0 0' }} data-testid="find-hint">
              {owned.size === 0 ? 'Find teams for this enemy needs owned characters: mark them in the roster below, or sync from the game.' : 'Find teams for this enemy needs a weakness: pick a boss or choose an attribute.'}
            </p>
          )}
      </div>
      <div className="card" data-testid="include-card">
        <TeamIncludePicker value={include} onChange={setInclude} owned={owned} />
      </div>
        </div>
      </div>
      <section className="tl-main" data-testid="teams-main">
      <div className="card team-results" style={{ opacity: busy && result ? 0.6 : 1, transition: 'opacity 120ms' }} aria-busy={busy} data-testid="teams-results">
        <div className="card-head">
          <h2>{mode === 'char' && forId ? `Best teams for ${gd.characterById[forId]?.name ?? forId}` : 'Recommended teams'}</h2>
          <span className="row" style={{ gap: 6 }}>
            {mode === 'weak' && (
              <button className="btn sm" onClick={newTeams} disabled={!result || busy || outdated} title="Show the next recommended teams in every unlocked cell. Locked teams stay." data-testid="teams-new">
                <Shuffle size={13} /> New teams
              </button>
            )}
            <button className="btn sm" onClick={clearResults} disabled={!result && !charResult && !busy} data-testid="teams-reset">
              <RotateCcw size={13} /> Reset results
            </button>
          </span>
        </div>
        <p className="small faint" style={{ margin: '0 0 10px' }}>
          Recommended teams first, then teams built from roles.{' '}
          <InfoTip>
            The first slot is a damage dealer of the weakness attribute: active DPS first, then those who also support, then passive DPS; within each step, the one that leads the most recommended teams. Around them:
          the recommended teams, or the teammates that best fill the roles the team asks for: teammates who can draw cards, strengthen your team or weaken enemies, give Action Points (AP), or add Shield.

            Builds and Memory Fragments do not count: every owned character is viable. Roles come from the team's own role list. An empty slot means your roster can't make another team under these rules.
          </InfoTip>
        </p>
        {mode === 'char' && charResult && (
          <div className="stack tight" data-testid="teams-for-result">
            {missingNote(charCells) && <p className="small warn-text" style={{ margin: 0 }} data-testid="include-note">{missingNote(charCells)}</p>}
            {focus && charResult.id === focus && <p className="tiny faint" style={{ margin: 0 }} data-testid="teams-for-reset-note">Opened from a character: the boss, weakness and options were reset. Pick a weakness above to narrow these teams.</p>}
            {charOutdated && <p className="small warn-text" data-testid="teams-for-outdated">These teams were found for an earlier roster, builds or settings. Press Find teams to update them.</p>}
            {charResult.teams.length ? (
              charResult.groups.length > 0 ? (
                <CharacterTeamsView characterId={charResult.id} groups={charResult.groups} filtered={!!charResult.filtered} onMore={showMoreChar} noMore={noMore} />
              ) : (
                <div className="team-results-list">
                  {charResult.teams.map((t) => <TeamCard key={t.key} team={t} value={value} focusId={charResult.id} why={breadthNote(charResult.id, t)} />)}
                </div>
              )
            ) : (
              <Empty title="No recommended team">
                {charResult.filtered ? (
                  <>
                    No team with {gd.characterById[charResult.id]?.name ?? charResult.id} and a Main DPS of the picked weakness can be made from the characters you own.{' '}
                    <button className="btn sm" onClick={() => findFor(true)} data-testid="teams-for-all-attributes">Show all attributes instead</button>
                  </>
                ) : (
                  "None of the recommended teams with this character can be made from the characters you own. Mark more characters as owned."
                )}
              </Empty>
            )}
          </div>
        )}
        {mode === 'char' && !charResult && (
          <Empty title={forId ? 'Press Find teams' : 'Choose a character'}>
            {forId ? 'Find teams for the selected character when you are ready.' : 'Choose a character above to see their recommended teams.'}
          </Empty>
        )}
        {mode === 'weak' && !r && (
          <Empty title={!owned.size ? 'No owned characters yet' : weak.length ? 'Press Find teams for this enemy' : 'Pick the enemy weakness first'}>
            {owned.size ? 'Teams are only calculated when you ask, so changing the weakness or roster stays quick.' : 'Sync from game or import your account on Import / Export, or mark characters owned in the roster below.'}
          </Empty>
        )}
        {mode === 'weak' && outdated && !busy && (
          <p className="small warn-text" style={{ margin: '0 0 8px' }} data-testid="teams-outdated">
            These teams were found for earlier settings (weakness, roster, options or builds changed). Press Find teams for this enemy to update them.
          </p>
        )}
        {mode === 'weak' && r && !r.proven && <p className="small faint" style={{ margin: '0 0 8px' }}>These are the best teams found before the search stopped. A better combination may exist.</p>}
        {mode === 'weak' && r && missingNote(shownCells) && <p className="small warn-text" style={{ margin: '0 0 8px' }} data-testid="include-note">{missingNote(shownCells)}</p>}
        {mode === 'weak' && r && filled === 0 && include.length > 0 && <Empty title="No recommended team"><span data-testid="include-note-empty">{includeNote(include.map((id) => gd.characterById[id]?.name ?? id))}</span></Empty>}
        {mode === 'weak' && r && filled === 0 && include.length === 0 && <Empty title="No team possible">None of your characters is a damage dealer of this attribute with a recommended team. Mark more characters as owned.</Empty>}
        {mode === 'weak' && r && filled > 0 && single && (
          <>
            <div className="team-results-list" data-testid="team-picks">
              {r.rows.map((row, i) => (row[0] ? <TeamCard key={row[0].key} team={row[0]} value={value} attributes={[r.weaknesses[0]]} {...lockProps(r.weaknesses[0], i, row[0])} {...saveProps(row[0], r.weaknesses[0])} /> : <EmptySlot key={i} noShared={noShared} />))}
              {(more.get(r.weaknesses[0]) ?? []).map((t) => <TeamCard key={`more-${t.key}`} team={t} value={value} attributes={[r.weaknesses[0]]} {...saveProps(t, r.weaknesses[0])} />)}
            </div>
            <MoreButton w={r.weaknesses[0]} done={noMore.has(r.weaknesses[0])} busy={busy || outdated} onMore={showMore} label="Show more teams" />
          </>
        )}
        {mode === 'weak' && r && filled > 0 && !single && (
          <div className="team-grid team-weakness-groups" data-testid="team-grid">
            {r.weaknesses.map((w, ci) => (
              <section key={w} className="team-weakness-group">
                <div className="team-grid-head">{w !== 'all' && <AttrDot attr={w} size={20} />} {attrName(w)}</div>
                {r.rows.map((row, ri) => {
                  const team = row[ci];
                  return team ? <TeamCard key={ri} team={team} value={value} compact attributes={[w]} {...lockProps(w, ri, team)} {...saveProps(team, w)} /> : <EmptySlot key={ri} noShared={noShared} />;
                })}
                {(more.get(w) ?? []).map((team) => <TeamCard key={team.key} team={team} value={value} compact attributes={[w]} {...saveProps(team, w)} />)}
                <div className="team-grid-more"><MoreButton w={w} done={noMore.has(w)} busy={busy || outdated} onMore={showMore} /></div>
              </section>
            ))}
          </div>
        )}
        {mode === 'weak' && r && noShared && <p className="tiny faint" style={{ marginTop: 8 }}>{single ? 'These teams share no character.' : distinct ? 'No character appears twice anywhere in these teams.' : 'Each row shares no character; a character can come back in another row.'}</p>}
        {mode === 'weak' && r && exhausted > 0 && <p className="small faint" style={{ marginTop: 8 }} data-testid="teams-exhausted">No further recommended team for {exhausted === 1 ? 'one cell' : `${exhausted} cells`}; press Find teams for this enemy to start over.</p>}
      </div>
      <div className="card">
        <RosterPicker focusId={mode === 'char' ? forId : null} />
      </div>
      </section>
    </div>
  );
}

const BOSS_KEY = 'czn.teams.boss';
/** The last boss picked (TM11), per viewer; absent or blocked storage just means none. */
function rememberedBoss(): BossEntry | null {
  try {
    const id = window.localStorage.getItem(BOSS_KEY);
    return id ? (bossEntries().find((e) => e.id === id) ?? null) : null;
  } catch {
    return null;
  }
}
function rememberBoss(e: BossEntry | null) {
  try {
    if (e) window.localStorage.setItem(BOSS_KEY, e.id);
    else window.localStorage.removeItem(BOSS_KEY);
  } catch {
    /* storage unavailable: nothing to remember */
  }
}


/** Cues shown on a team card (display only, they never order or score teams): attribute matches and which of DPS / Heal / Buff-Debuff the team covers. */
export function teamCues(t: TeamOption, attributes: Weakness[], attrName: (a: string) => string, attributeOf: (id: string) => string | undefined) {
  const wanted = attributes.filter((a) => a !== 'all');
  const ids = t.roles.map((m) => m.characterId);
  const attribute = wanted.length === 1 ? { name: attrName(wanted[0]), matching: ids.filter((id) => attributeOf(id) === wanted[0]).length, size: ids.length } : null;
  const roles = t.roles.flatMap((m) => m.roles);
  const has = (re: RegExp) => roles.some((r) => re.test(r));
  const coverage = [
    { label: 'DPS', has: has(/DPS/i) },
    { label: 'Heal', has: has(/^heal/i) },
    { label: 'Buff/Debuff', has: has(/buff/i) },
  ];
  return { attribute, coverage };
}


/** How many columns a CSS grid element currently has (1 when unknown). */
export function gridColumns(el: Element | null): number {
  if (!el || typeof getComputedStyle !== 'function') return 1;
  const tracks = getComputedStyle(el).gridTemplateColumns.split(/\s+/).filter((t) => /^[\d.]+px$/.test(t));
  return Math.max(1, tracks.length);
}

/** Teams to add so the last row of a grid with `columns` columns is full, at least 4. */
export function fillRowCount(shown: number, columns: number): number {
  const cols = Math.max(1, columns);
  return 4 + ((cols - ((shown + 4) % cols)) % cols);
}

/** "Show more teams" under a column or list (round beta 2; beta 3: a list grid fills its last row). */
function MoreButton(props: { w: Weakness; done: boolean; busy: boolean; onMore(w: Weakness): void; label?: string }) {
  return (
    <div className="team-more">
      <button className="btn sm" disabled={props.done || props.busy} onClick={() => props.onMore(props.w)} data-testid={`team-more-${props.w}`}>
        <ChevronsDown size={13} /> {props.label ?? 'Show 4 more teams'}
      </button>
      {props.done && <span className="tiny faint" data-testid={`team-more-done-${props.w}`}>No more recommended teams</span>}
    </div>
  );
}

function EmptySlot(props: { noShared: boolean }) {
  return (
    <div className="team-pick empty-slot tiny faint" data-testid="team-empty">
      {props.noShared ? 'No team left without repeating a character' : 'No other team possible'}
    </div>
  );
}

/** Average build of a team's members (percent of an S-rank build); information only, never part of the ranking. */

function TeamCard(props: { focusId?: string; team: TeamOption; value(id: string): number; /** The attribute(s) the teams are for: shows how many members match. */ attributes?: Weakness[]; compact?: boolean; locked?: boolean; onLock?: () => void; onSave?: () => void; isSaved?: boolean; why?: string }) {
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  const t = props.team;
  const cues = teamCues(t, props.attributes ?? [], (a) => gd.attributes.find((x) => x.id === a)?.name ?? a, (id) => gd.characterById[id]?.attribute);
  return (
    <div className={`team-pick ${props.compact ? 'compact' : ''} ${props.locked ? 'locked' : ''}`} data-testid="team-pick">
      {props.onLock && (
        <button className="team-lock" onClick={props.onLock} aria-pressed={!!props.locked} aria-label={props.locked ? 'Unlock team' : 'Lock team'} title={props.locked ? 'Locked: New teams and later searches keep this team. Click to unlock.' : 'Lock this team so New teams keeps it'} data-testid="team-lock">
          {props.locked ? <Lock size={14} /> : <LockOpen size={14} />}
        </button>
      )}
      <div className="team-members">
        {t.roles.map((m) => {
          const c = gd.characterById[m.characterId];
          return (
            <button key={m.characterId} className={`team-member ${props.focusId === m.characterId ? 'team-member-focus' : ''}`} onClick={() => go('character', { characterId: c.id })} title={`${c.name}: ${m.roles.join(', ')}${m.detail.length ? ` (${m.detail.join(', ')})` : ''}. Build ${Math.round(props.value(c.id))}%.`}>
              {/* The attribute sits on the portrait's corner, so the name is centred under the portrait. */}
              <span className="team-member-face">
                <Avatar character={c} size={64} />
                <span className="team-member-attr">
                  <AttrDot attr={c.attribute} size={18} />
                </span>
              </span>
              <span className="team-member-name">
                <span className="ellipsis" title={c.name}>{c.name}</span>
              </span>
              <span className="role-tags" data-testid="role-tag">
                {m.roles.map((role) => (
                  <span key={role} className={`role-tag ${role === 'Main DPS' ? 'main' : ''}`}>
                    {role}
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div className="team-cues" data-testid="team-cues">
        {/* 5.0.143 (the owner): no source tag on team cards; every listed team makes sense. */}
        {cues.attribute && (
          <span className={`cue ${cues.attribute.matching === cues.attribute.size ? 'ok' : cues.attribute.matching === 0 ? 'miss' : ''}`} title={`${cues.attribute.matching} of ${cues.attribute.size} members are ${cues.attribute.name}, the attribute the game recommends`} data-testid="team-attr-cue">
            {cues.attribute.matching}/{cues.attribute.size} {cues.attribute.name}
          </span>
        )}
        {cues.coverage.map((c) => (
          <span key={c.label} className={`cue ${c.has ? 'ok' : 'miss'}`} title={c.has ? `${c.label}: covered` : `No ${c.label} in this team`} data-testid="team-role-cue" data-has={c.has ? 'yes' : 'no'}>
            {c.has ? c.label : `No ${c.label}`}
          </span>
        ))}
      </div>
      {!props.compact && (
        <span className="tiny muted" data-testid="team-kind">
          {teamSourceLines(t.attribution, t.kind).lead}
          {teamSourceLines(t.attribution, t.kind).credit && <span className="faint" data-testid="team-credit"> · {teamSourceLines(t.attribution, t.kind).credit}</span>}
        </span>
      )}
      {props.why && !props.compact && <span className="tiny faint team-why" data-testid="team-why">{props.why}</span>}
      <CopyTeamMenu members={t.members} from="any" label="Use this team…" />
      {props.onSave && (
        <button className="btn ghost sm" onClick={props.onSave} disabled={props.isSaved} title={props.isSaved ? 'Already saved for this boss' : 'Save this team for the boss you picked'} data-testid="team-save">
          <Bookmark size={13} /> {props.isSaved ? 'Saved' : 'Save for this boss'}
        </button>
      )}
    </div>
  );
}
