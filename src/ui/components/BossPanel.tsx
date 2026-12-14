import { Clipboard, Search, Trash2 } from 'lucide-react';
import { entryLabel, gameIdToCharacter, phaseSummary, type BossEntry, type SavedBossTeam } from '../../domain/teams/bosses';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import '../styles/phase3.css';
import { AttrDot, Avatar, GameImage } from './common';

/** Team as plain text, for "Copy as text". */
export function teamText(names: string[], bossName: string, label: string): string {
  return `${bossName} (${label}): ${names.join(', ')}`;
}

/**
 * What the game says about the picked boss (TM3, TM4): its weakness, the mechanic text of its fights (the game's own wording, nothing
 * added), the game's own recommended teams when it has some, and the teams the player saved for it.
 */
export function BossPanel(props: {
  entry: BossEntry;
  canFind: boolean;
  busy: boolean;
  owned: Set<string>;
  saved: SavedBossTeam[];
  onFind(): void;
  onRemove(teamId: string): void;
}) {
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  const e = props.entry;
  const attrName = (a: string) => gd.attributes.find((x) => x.id === a)?.name ?? a;
  const label = entryLabel(e);
  const copy = (members: string[]) => {
    const names = members.map((id) => gd.characterById[id]?.name ?? id);
    void navigator.clipboard?.writeText(teamText(names, e.name, label)).catch(() => undefined);
  };
  return (
    <div className="stack tight" data-testid="boss-panel">
      <div className="boss-panel-head">
        <span className="boss-face">
          <GameImage path={e.picture} alt={e.name}>
            <span className="boss-face-fallback">{e.name.slice(0, 1)}</span>
          </GameImage>
        </span>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0 }}>{e.name}</h3>
          <div className="small muted">{label}</div>
          <div className="row" style={{ gap: 6 }} data-testid="boss-weakness">
            {e.attributes.map((a) => <AttrDot key={a} attr={a} size={18} />)}
            <span className="small">{e.attributes.length ? phaseSummary(e, attrName) : 'No weakness in the game files'}</span>
          </div>
          <div className="tiny faint">The attribute is the one the game recommends for this fight; the game files have no separate weakness list.</div>
        </div>
        <button className="btn primary sm" disabled={!props.canFind || props.busy || !e.attributes.length} onClick={props.onFind} data-testid="boss-find" style={{ marginLeft: 'auto' }}>
          <Search size={13} /> Recommend teams for this boss
        </button>
      </div>

      {e.mechanics.length > 0 && (
        <ul className="boss-notes" data-testid="boss-mechanics">
          {e.mechanics.map((m, i) => (
            <li key={i}>
              {m.title && <span className="boss-note-title">{m.title}</span>}
              <span className="small">{m.text}</span>
            </li>
          ))}
        </ul>
      )}
      {/* Only this fight's own notes (the owner, 2026-11-22: no text borrowed from other fights). */}
      {e.mechanics.length === 0 && <p className="small faint" data-testid="boss-no-notes">The game files have no mechanic notes for this fight.</p>}

      {e.recommendedTeams.length > 0 && (
        <div data-testid="boss-game-teams">
          <h4 style={{ margin: '8px 0 4px' }}>The game's own recommended teams</h4>
          <div className="boss-saved">
            {e.recommendedTeams.map((t) => (
              <div key={t.id} className="boss-saved-team" title={t.text}>
                {t.members.map((m) => {
                  const id = gameIdToCharacter(m, gd.assets.characters);
                  const c = id ? gd.characterById[id] : null;
                  return c ? <Avatar key={m} character={c} size={36} /> : <span key={m} className="tiny faint">#{m}</span>;
                })}
                <span className="tiny muted" style={{ maxWidth: 220 }}>{t.name}{t.phase ? ` · phase ${t.phase}` : ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div data-testid="boss-saved">
        <h4 style={{ margin: '8px 0 4px' }}>Your saved teams for this boss</h4>
        {props.saved.length === 0 && <p className="small faint" style={{ margin: 0 }}>None yet. Press Find teams for this enemy, then press Save on a team.</p>}
        <div className="boss-saved">
          {props.saved.map((t) => {
            const stale = t.members.some((m) => !props.owned.has(m));
            return (
              <div key={t.id} className={`boss-saved-team ${stale ? 'stale' : ''}`} data-testid="saved-team" title={stale ? 'Someone in this team is not marked owned now.' : undefined}>
                {t.members.map((m) => {
                  const c = gd.characterById[m];
                  return c ? (
                    <button key={m} className="btn ghost icon" onClick={() => go('character', { characterId: c.id })} aria-label={c.name} title={`${c.name}${props.owned.has(m) ? '' : ' (not owned)'}`}>
                      <Avatar character={c} size={36} />
                    </button>
                  ) : null;
                })}
                <button className="btn ghost icon" onClick={() => copy(t.members)} aria-label="Copy team as text" title="Copy as text" data-testid="saved-copy">
                  <Clipboard size={14} />
                </button>
                <button className="btn ghost icon" onClick={() => props.onRemove(t.id)} aria-label="Remove saved team" title="Remove" data-testid="saved-remove">
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
