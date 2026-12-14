import { RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { describeEdit, shippedValue } from '../../domain/gameData/edits';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';

/**
 * A game-data value the player can correct (Game data page, the owner 2026-10-23): click to type a new number,
 * Enter saves, Escape cancels. An edited value is marked and has its own reset button.
 */
export function EditableValue(props: { editKey: string; value: number | null | undefined; suffix?: string; testId?: string }) {
  const edits = useApp((s) => s.account.gameDataEdits);
  const setEdit = useApp((s) => s.setGameDataEdit);
  const toast = useUi((s) => s.toast);
  const [draft, setDraft] = useState<string | null>(null);
  // The box takes the value's own width, so the table does not shift while typing (the owner, 2026-10-24).
  const button = useRef<HTMLButtonElement>(null);
  const [width, setWidth] = useState(56);
  const edited = edits?.[props.editKey] !== undefined;
  const save = () => {
    if (draft === null) return;
    const v = Number(draft.replace(',', '.'));
    setDraft(null);
    if (draft.trim() === '' || !Number.isFinite(v) || v === props.value) return;
    const res = setEdit(props.editKey, v);
    if (!res.ok) toast(`Not saved: ${res.error}`, 'error');
    else toast(`${describeEdit(props.editKey)} set to ${v}. It applies everywhere in the app.`, 'success');
  };
  if (draft !== null)
    return (
      <input
        className="input num sm editable-input"
        style={{ width, boxSizing: 'border-box' }}
        autoFocus
        value={draft}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(null);
          }
        }}
        data-testid={props.testId ? `${props.testId}-input` : undefined}
      />
    );
  return (
    <span className="row" style={{ gap: 4, display: 'inline-flex', justifyContent: 'flex-end' }}>
      <button
        type="button"
        className={`btn ghost sm editable-value ${edited ? 'edited' : ''}`}
        title={edited ? `Edited by you (the app's data says ${shippedValue(props.editKey) ?? '?'}). Click to change.` : 'Click to correct this value if the game changed it.'}
        ref={button}
        onClick={(e) => {
          e.stopPropagation();
          setWidth(Math.max(48, button.current?.offsetWidth ?? 56));
          setDraft(String(props.value ?? ''));
        }}
        data-testid={props.testId}
      >
        {props.value ?? '?'}
        {props.suffix ?? ''}
      </button>
      {edited && (
        <button
          type="button"
          className="btn ghost icon sm"
          title={`Back to the app's value (${shippedValue(props.editKey) ?? '?'})`}
          aria-label="Reset to the app's value"
          onClick={(e) => {
            e.stopPropagation();
            setEdit(props.editKey, null);
          }}
        >
          <RotateCcw size={12} />
        </button>
      )}
    </span>
  );
}

/** Overview card: every edit, the app's own value next to it, and which ones the data now matches. */
export function GameDataEditsCard() {
  const edits = useApp((s) => s.account.gameDataEdits) ?? {};
  const clear = useApp((s) => s.clearGameDataEdits);
  const confirm = useUi((s) => s.confirm);
  const keys = Object.keys(edits).sort();
  const matching = keys.filter((k) => shippedValue(k) === edits[k]);
  return (
    <div className="card stack" data-testid="gamedata-edits">
      <h2 style={{ margin: 0 }}>Your edits</h2>
      <p className="small muted" style={{ margin: 0 }}>
        How to edit: when the game changes a number before the app is updated, click the value on the Characters, Sets or Formulas tab, type the new one and press Enter (Esc cancels). It applies everywhere in the app and is marked as edited. Each edit below has its own Revert button.
      </p>
      {keys.length === 0 ? (
        <p className="small faint" style={{ margin: 0 }}>No edits.</p>
      ) : (
        <>
          <table className="tbl small">
            <thead>
              <tr>
                <th>Value</th>
                <th className="num">Yours</th>
                <th className="num">App's data</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k}>
                  <td>{describeEdit(k)}</td>
                  <td className="num">{edits[k]}</td>
                  <td className="num">{shippedValue(k) ?? '-'}</td>
                  <td className="small">
                    {shippedValue(k) === edits[k] ? <span className="pos">The app's data matches now </span> : ''}
                    <button className="btn sm" onClick={() => clear([k])} data-testid="edit-revert"><RotateCcw size={11} /> Revert</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row wrap">
            {matching.length > 0 && (
              <button className="btn sm primary" onClick={() => clear(matching)} data-testid="edits-clear-matching">
                Remove the {matching.length} that the app's data now matches
              </button>
            )}
            <button
              className="btn sm"
              onClick={async () => {
                if (await confirm({ title: 'Remove all your edits?', body: 'Every edited value goes back to the app\'s own data.', confirmLabel: 'Remove all', danger: true })) clear();
              }}
              data-testid="edits-clear-all"
            >
              Remove all edits
            </button>
          </div>
        </>
      )}
    </div>
  );
}
