import { Users } from 'lucide-react';
import { readTeam, writeTeam } from '../../domain/optimizer/pickerInfo';
import { useApp } from '../../state/store';
import '../styles/phase2.css';

/** OP9: while a team is being optimized, shows the order and the next character (kept on this PC; cleared with the button). */
export function TeamQueueBar({ characterId, onOpen }: { characterId: string; onOpen(id: string): void }) {
  const gd = useApp((s) => s.gd);
  const team = readTeam();
  const at = team.indexOf(characterId);
  if (team.length < 2 || at < 0) return null;
  const next = team[at + 1];
  return (
    <div className="card tight row wrap" style={{ gap: 8, marginBottom: 10 }} data-testid="opt-team-queue">
      <Users size={14} />
      <b className="small">Team order</b>
      {team.map((id, i) => (
        <span key={id} className={`chip ${id === characterId ? 'on' : ''}`}>
          {i + 1}. {gd.characterById[id]?.name ?? id}
        </span>
      ))}
      <span className="grow" />
      {next ? (
        <button className="btn sm primary" onClick={() => onOpen(next)} data-testid="opt-team-next">
          Next: {gd.characterById[next]?.name ?? next}
        </button>
      ) : (
        <span className="small muted">Last in the team.</span>
      )}
      <button
        className="btn ghost sm"
        onClick={() => {
          writeTeam([]);
          onOpen(characterId);
        }}
        data-testid="opt-team-clear"
      >
        Clear team
      </button>
    </div>
  );
}
