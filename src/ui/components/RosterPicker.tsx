import { useMemo } from 'react';
import { useApp } from '../../state/store';
import { favoritesFirst } from '../favorites';
import { Avatar } from './common';

/**
 * The roster picker (moved out of Teams for Release 1.0, the owner 2026-12-12): every released character as a portrait; a click marks them owned or
 * not (the same flag as the character page), All / None for the whole roster. Used on Teams and in the Characters "Which characters do you own?"
 * pop-up, so both stay identical.
 */
export function RosterPicker(props: { focusId?: string | null; testId?: string }) {
  const gd = useApp((s) => s.gd);
  const characters = useApp((s) => s.account.characters);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const owned = useMemo(() => new Set(gd.characters.filter((c) => characters[c.id]?.owned).map((c) => c.id)), [gd, characters]);
  const setAllOwned = (on: boolean) => {
    for (const c of gd.characters) if (!!characters[c.id]?.owned !== on) updateCharacter(c.id, { owned: on });
  };
  return (
    <>
      <div className="card-head">
        <h2>
          Your roster <span className="small muted" data-testid="roster-count">{owned.size}/{gd.characters.length}</span>
        </h2>
        <span className="row" style={{ gap: 6 }}>
          <button className="btn ghost sm" onClick={() => setAllOwned(true)} data-testid="roster-all">
            All
          </button>
          <button className="btn ghost sm" onClick={() => setAllOwned(false)} data-testid="roster-none">
            None
          </button>
        </span>
      </div>
      <div className="row wrap" style={{ gap: 10, margin: '0 0 8px' }}>
        <span className="small faint">Click a character to mark them owned or not (the same as on the character page).</span>
      </div>
      <div className="roster-grid" data-testid={props.testId ?? 'roster'}>
        {favoritesFirst(gd.characters, characters).map((c) => {
          const on = owned.has(c.id);
          return (
            <button key={c.id} className={`roster-cell ${on ? 'on' : ''} ${props.focusId === c.id ? 'roster-focus' : ''}`} onClick={() => updateCharacter(c.id, { owned: !on })} title={`${c.name}: ${on ? 'owned' : 'not owned'}`} data-testid={`roster-${c.id}`}>
              <Avatar character={c} size={48} />
              <span className="tiny ellipsis">{c.name}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
