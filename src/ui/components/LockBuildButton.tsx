import { Lock, LockOpen } from 'lucide-react';
import { useApp } from '../../state/store';

/**
 * Locks a character's build: the optimizer never takes their pieces (whatever their priority).
 * `labelled`: a text button ("Lock build" / "Unlock build") for toolbars, e.g. Characters → List.
 */
export function LockBuildButton(props: { characterId: string; size?: 'sm'; overlay?: boolean; labelled?: boolean; testId?: string }) {
  const locked = useApp((s) => !!s.account.characters[props.characterId]?.locked);
  const update = useApp((s) => s.updateCharacter);
  const name = useApp((s) => s.gd.characterById[props.characterId]?.name ?? 'this character');
  return (
    <button
      className={`btn sm ${props.labelled ? '' : 'ghost icon'} lock-build ${locked ? 'on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        update(props.characterId, { locked: !locked });
      }}
      title={locked ? `${name}'s build is locked: the optimizer never takes these pieces. Click to unlock.` : `Lock ${name}'s build: the optimizer will never take these pieces for other characters.`}
      aria-label={locked ? 'Unlock build' : 'Lock build'}
      style={props.overlay ? { color: locked ? 'var(--warning)' : '#fff', background: 'rgba(10,12,18,0.55)' } : locked ? { color: 'var(--warning)' } : undefined}
      data-testid={props.testId ?? `lock-build-${props.characterId}`}
    >
      {locked ? <Lock size={13} /> : <LockOpen size={13} />}
      {props.labelled && (locked ? ' Unlock build' : ' Lock build')}
    </button>
  );
}
