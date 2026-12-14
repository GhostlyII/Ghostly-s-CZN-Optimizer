import { Search, Sparkles, Star, Users, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { accountBuildRanks } from '../../domain/calc/accountRanks';
import { useStatView } from '../statView';
import { estimateText, orderTeam, poolSummary, pushRecent, readRecents, readTeam, rosterEstimate, writeTeam } from '../../domain/optimizer/pickerInfo';
import type { CharacterDef, Fragment } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { fmtGradePct, plural } from '../format';
import { Avatar, BuildRankBadge, Empty } from './common';
import '../styles/phase2.css';

type Order = 'name' | 'needs';

/** Opens the Characters page on its Goals view, where Optimize roster lives. */
function openRoster() {
  try {
    localStorage.setItem('czno.charactersView', 'goals');
  } catch {
    /* the page opens on its last view */
  }
  useUi.getState().go('characters');
}

/**
 * No character chosen yet: portrait tiles grouped Favorites / Owned / Not owned, each with its grade, last optimization and
 * quick goals; a larger search (Enter opens the first match), a Recent row, the roster entry, a team queue, the piece pool
 * and the last five results. Display and navigation only (OP1-OP11; the OP12 hover relics were retired 2026-12-03).
 */
export function OptimizerStart(props: { onPick(id: string): void }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const states = account.characters;
  const [filter, setFilter] = useState('');
  const [order, setOrder] = useState<Order>('name');
  const [recents, setRecents] = useState<string[]>(() => readRecents());
  const [teamMode, setTeamMode] = useState(false);
  const [team, setTeam] = useState<string[]>(() => readTeam());
  const gridRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => searchRef.current?.focus(), []);

  const statView = useStatView();
  const ranks = useMemo(() => accountBuildRanks(gd, account, statView), [gd, account, statView]);
  const gear = useMemo(() => {
    const m = new Map<string, Fragment[]>();
    for (const f of account.inventory) if (f.equippedBy) m.set(f.equippedBy, [...(m.get(f.equippedBy) ?? []), f]);
    return m;
  }, [account.inventory]);
  const pool = useMemo(() => poolSummary(gd, account.inventory), [gd, account.inventory]);
  const estimate = useMemo(() => rosterEstimate(gd, account), [gd, account]);

  const k = filter.trim().toLowerCase();
  const matches = (c: CharacterDef) => !k || c.name.toLowerCase().includes(k);
  const byOrder = (a: CharacterDef, b: CharacterDef) => {
    if (order === 'needs') {
      // Lowest build first; characters with no pieces worn come before any graded build (they need a build most).
      const pa = ranks.get(a.id)?.percent ?? -1;
      const pb = ranks.get(b.id)?.percent ?? -1;
      if (pa !== pb) return pa - pb;
    }
    return a.name.localeCompare(b.name);
  };
  const list = gd.characters.filter(matches);
  const favorites = list.filter((c) => states[c.id]?.owned && states[c.id]?.favorite).sort(byOrder);
  const ownedOthers = list.filter((c) => states[c.id]?.owned && !states[c.id]?.favorite).sort(byOrder);
  const notOwned = list.filter((c) => !states[c.id]?.owned).sort((a, b) => a.name.localeCompare(b.name));
  const flat = [...favorites, ...ownedOthers, ...notOwned];

  const open = (id: string) => {
    setRecents(pushRecent(id));
    props.onPick(id);
  };
  const choose = (id: string) => {
    if (!teamMode) return open(id);
    const next = team.includes(id) ? team.filter((x) => x !== id) : team.length >= 4 ? team : [...team, id];
    setTeam(next);
    writeTeam(next);
  };

  // OP11: arrow keys move over the tiles; Enter or Space opens (the tiles are buttons).
  const onGridKey = (e: React.KeyboardEvent) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const tiles = [...(gridRef.current?.querySelectorAll<HTMLButtonElement>('button.pick-tile') ?? [])];
    const i = tiles.findIndex((t) => t === document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    let to = i;
    if (e.key === 'ArrowLeft') to = i - 1;
    else if (e.key === 'ArrowRight') to = i + 1;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = tiles.length - 1;
    else {
      // Up / Down: the tile in the next row of the same section with the nearest left edge.
      const me = tiles[i].getBoundingClientRect();
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      let best = -1;
      let bestDist = Infinity;
      tiles.forEach((t, j) => {
        const r = t.getBoundingClientRect();
        if ((r.top - me.top) * dir <= 1) return;
        const rowGap = Math.abs(r.top - me.top);
        const dist = rowGap * 1000 + Math.abs(r.left - me.left);
        if (dist < bestDist) {
          best = j;
          bestDist = dist;
        }
      });
      if (best >= 0) to = best;
    }
    tiles[Math.max(0, Math.min(tiles.length - 1, to))]?.focus();
  };

  const tile = (c: CharacterDef) => {
    const rank = ranks.get(c.id);
    const worn = gear.get(c.id)?.length ?? 0;
    const inTeam = team.indexOf(c.id);
    return (
      <div key={c.id} className="pick-cell">
        <button type="button" className={`pick-tile attr-${c.attribute} ${states[c.id]?.owned ? '' : 'unowned'} ${inTeam >= 0 ? 'in-team' : ''}`} onClick={() => choose(c.id)} data-testid={`opt-pick-${c.id}`} aria-pressed={teamMode ? inTeam >= 0 : undefined}>
          <Avatar character={c} size={64} />
          <span className="ellipsis" title={c.name}>
            {states[c.id]?.favorite && <Star size={10} fill="currentColor" style={{ color: 'var(--legendary)', marginRight: 3 }} />}
            {c.name}
          </span>
          {teamMode && inTeam >= 0 && <span className="badge accent">#{inTeam + 1}</span>}
          <span className="pick-status" data-testid={`opt-status-${c.id}`}>
            {rank ? <BuildRankBadge r={rank} height={14} showPercent /> : <span className="tiny faint">{worn === 0 ? 'Unequipped' : 'No grade'}</span>}
          </span>
          {rank && (
            <span className="pick-bar" title={`Current build: ${fmtGradePct(rank.percent)} of the recommended (standard) build for ${c.name}`} data-testid={`opt-bar-${c.id}`}>
              <span style={{ width: `${Math.max(2, Math.min(100, rank.percent))}%` }} />
            </span>
          )}
        </button>
      </div>
    );
  };

  const section = (title: string, cs: CharacterDef[], testId: string) =>
    cs.length > 0 && (
      <div className="stack tight" data-testid={testId}>
        <div className="label">
          {title} ({cs.length})
        </div>
        <div className="pick-grid pick-grid-big" role="group" aria-label={title}>
          {cs.map(tile)}
        </div>
      </div>
    );

  const orderedTeam = useMemo(() => orderTeam(gd, account, ranks, team), [gd, account, ranks, team]);
  const startTeam = () => {
    writeTeam(orderedTeam);
    setTeam(orderedTeam);
    setTeamMode(false);
    open(orderedTeam[0]);
  };

  return (
    <div className="card stack" data-testid="opt-start">
      <div className="row wrap" style={{ gap: 12 }}>
        <h2 style={{ margin: 0 }}>Choose a character to optimize</h2>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={openRoster} title={`Opens Characters, Goals, where Optimize roster finds one build per character: ${estimateText(estimate)}`} data-testid="opt-roster">
          <Sparkles size={14} /> Optimize roster
        </button>
        <button className={`btn ${teamMode ? 'primary' : ''}`} onClick={() => setTeamMode(!teamMode)} aria-pressed={teamMode} data-testid="opt-team-mode">
          <Users size={14} /> Optimize for team
        </button>
      </div>
      <div className="small muted" data-testid="opt-roster-estimate">
        Optimize roster: {estimateText(estimate)}.
      </div>
      <div className="row wrap" style={{ gap: 10 }}>
        <div className="row" style={{ position: 'relative', flex: '1 1 320px', maxWidth: 520 }}>
          <Search size={16} style={{ position: 'absolute', left: 11, color: 'var(--faint)' }} />
          <input
            ref={searchRef}
            className="input pick-search"
            placeholder="Search a character, Enter opens the first match"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && flat[0] && k) {
                e.preventDefault();
                choose(flat[0].id);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                gridRef.current?.querySelector<HTMLButtonElement>('button.pick-tile')?.focus();
              }
            }}
            aria-label="Search characters"
            data-testid="opt-search"
          />
        </div>
        <select className="select sm" value={order} onChange={(e) => setOrder(e.target.value as Order)} aria-label="Order the owned characters" data-testid="opt-order">
          <option value="name">Order: name</option>
          <option value="needs">Order: needs optimization (lowest build first)</option>
        </select>
      </div>
      <div className="small muted" data-testid="opt-pool">
        Fragment pool: {plural(pool.total, 'piece')}, {pool.maxLevel} at max level, {pool.locked} locked, {pool.reserved} reserved, {pool.equipped} worn, {pool.free} free.
      </div>
      {recents.length > 0 && !k && (
        <div className="row wrap" style={{ gap: 6 }} data-testid="opt-recent">
          <span className="toolbar-label">Recent</span>
          {recents
            .filter((id) => gd.characterById[id])
            .map((id) => (
              <button key={id} className="chip" onClick={() => choose(id)} data-testid={`opt-recent-${id}`}>
                <Avatar character={gd.characterById[id]} size={18} /> {gd.characterById[id].name}
              </button>
            ))}
        </div>
      )}
      {teamMode && (
        <div className="card tight stack tight" data-testid="opt-team-panel">
          <div className="small">Click up to four characters. They are optimized one after another in your Characters priority order (the highest priority first), so the pieces go to the character that matters most.</div>
          <div className="row wrap" style={{ gap: 8 }}>
            {orderedTeam.length === 0 && <span className="small faint">No character picked yet.</span>}
            {orderedTeam.map((id, i) => (
              <span key={id} className="chip on" data-testid="opt-team-member">
                {i + 1}. {gd.characterById[id].name}
                <button className="btn ghost sm icon" aria-label={`Remove ${gd.characterById[id].name}`} onClick={() => choose(id)}>
                  <X size={11} />
                </button>
              </span>
            ))}
            <button className="btn primary sm" disabled={orderedTeam.length === 0} onClick={startTeam} data-testid="opt-team-start">
              Start with {orderedTeam[0] ? gd.characterById[orderedTeam[0]].name : 'the first'}
            </button>
          </div>
        </div>
      )}
      <div className="stack" ref={gridRef} onKeyDown={onGridKey} data-testid="opt-grids">
        {section('Favorites', favorites, 'opt-group-favorites')}
        {section('Owned', ownedOthers, 'opt-group-owned')}
        {section('Not owned', notOwned, 'opt-group-unowned')}
      </div>
      {flat.length === 0 && <Empty title="No character matches" />}
    </div>
  );
}
