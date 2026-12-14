import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { recency } from '../../domain/teams/recommend';
import { useApp } from '../../state/store';
import { Avatar, Toggle } from './common';
import { SearchSelect } from './SearchSelect';
import '../styles/laneB.css';

export const MAX_INCLUDE = 2;

/** "Include characters" (round beta 2): 1-2 characters every suggested team must contain. Owned only unless "Show unowned" is on. */
export function TeamIncludePicker(props: { value: string[]; onChange(next: string[]): void; owned: ReadonlySet<string>; testId?: string }) {
  const gd = useApp((s) => s.gd);
  const [unowned, setUnowned] = useState(false);
  const pool = useMemo(
    () => [...gd.characters].filter((c) => (unowned || props.owned.has(c.id)) && !props.value.includes(c.id)).sort((a, b) => recency(gd, b.id) - recency(gd, a.id)),
    [gd, unowned, props.owned, props.value],
  );
  const id = props.testId ?? 'team-include';
  return (
    <div className="team-include stack tight" data-testid={id}>
      <div className="row wrap" style={{ gap: 6 }}>
        <b className="small">Include characters</b>
        <span className="tiny faint">Every suggested team has them (up to {MAX_INCLUDE}).</span>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        {props.value.map((cid) => {
          const c = gd.characterById[cid];
          return (
            <button key={cid} className="chip on team-include-chip" onClick={() => props.onChange(props.value.filter((x) => x !== cid))} aria-label={`Remove ${c?.name ?? cid} from the include list`} title="Remove" data-testid={`${id}-chip-${cid}`}>
              {c && <Avatar character={c} size={20} />} {c?.name ?? cid} <X size={12} />
            </button>
          );
        })}
        {props.value.length < MAX_INCLUDE && (
          <SearchSelect
            size="sm"
            options={pool.map((c) => ({ value: c.id, label: c.name, icon: <Avatar character={c} size={18} /> }))}
            value=""
            onChange={(v) => v && props.onChange([...props.value, v])}
            placeholder="Add a character…"
            ariaLabel="Include a character"
            testId={`${id}-select`}
          />
        )}
        <Toggle checked={unowned} onChange={setUnowned} label="Show unowned" testId={`${id}-unowned`} />
      </div>
    </div>
  );
}

/** The note shown when some include character is in no suggested team; null when every team is as asked. */
export function includeNote(names: string[]): string {
  return `No recommended team has ${names.join(' and ')}; showing the closest teams`;
}
