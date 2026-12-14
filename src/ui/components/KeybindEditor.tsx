import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { allActions, comboOf, eventCombo, isChanged, prettyCombo, resetAllCombos, resetCombo, setCombo, useKeybinds } from '../keybinds';

/** Shortcuts you cannot change, listed for completeness. */
const FIXED_KEYS = [
  { keys: 'Ctrl+Z / Ctrl+Y', desc: 'Undo / redo inventory and equipment changes' },
  { keys: 'Esc', desc: 'Close dialogs / clear selection' },
  { keys: 'Ctrl+Wheel', desc: 'Zoom in / out with the mouse wheel' },
];

/** The Shortcuts list with a rebind button per action (the owner, 2026-11-27). Esc and Ctrl+Z / Ctrl+Y stay fixed. */
export function KeybindEditor({ query }: { query: string }) {
  useKeybinds();
  const [listening, setListening] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return; // key auto-repeat: one press is one try
      if (e.key === 'Escape') { setListening(null); setMessage(null); return; }
      const combo = eventCombo(e);
      if (!combo) return; // only a modifier so far
      const r = setCombo(listening, combo);
      if (r.ok) { setListening(null); setMessage(null); } else setMessage(r.message);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening]);

  const k = query.trim().toLowerCase();
  const actions = allActions().filter((a) => !k || a.label.toLowerCase().includes(k) || comboOf(a.id).toLowerCase().includes(k) || a.group.toLowerCase().includes(k));
  const fixed = FIXED_KEYS.filter((s) => !k || s.keys.toLowerCase().includes(k) || s.desc.toLowerCase().includes(k));
  const groups = [...new Set(actions.map((a) => a.group))];
  const anyChanged = allActions().some((a) => isChanged(a.id));

  return (
    <div className="stack tight" data-testid="shortcut-list">
      {message && <p className="small bad-text" role="alert" style={{ margin: 0 }} data-testid="keybind-message">{message}</p>}
      {groups.map((g) => (
        <div key={g} className="stack tight">
          <b className="small">{g}</b>
          {actions.filter((a) => a.group === g).map((a) => (
            <div key={a.id} className="row small" style={{ gap: 8 }} data-testid={`keybind-${a.id}`}>
              <button
                className={`btn sm kbd ${listening === a.id ? 'primary' : ''}`}
                style={{ minWidth: 120 }}
                onClick={() => { setMessage(null); setListening(listening === a.id ? null : a.id); }}
                title="Click, then press the new key. Esc cancels."
                data-testid={`keybind-btn-${a.id}`}
              >
                {listening === a.id ? 'Press a key…' : prettyCombo(comboOf(a.id))}
              </button>
              <span style={{ flex: 1 }}>{g === 'Go to a page' ? `Go to ${a.label}` : a.label}</span>
              {isChanged(a.id) && (
                <button className="btn sm ghost icon" onClick={() => { resetCombo(a.id); setMessage(null); }} title={`Back to ${prettyCombo(a.def)}`} aria-label={`Reset ${a.label} to ${a.def}`} data-testid={`keybind-reset-${a.id}`}>
                  <RotateCcw size={12} />
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
      {fixed.length > 0 && (
        <div className="stack tight">
          <b className="small">Fixed</b>
          {fixed.map((s) => (
            <div key={s.keys} className="row small" style={{ gap: 8 }}>
              <span className="kbd" style={{ minWidth: 120 }}>{s.keys}</span>
              <span>{s.desc}</span>
            </div>
          ))}
        </div>
      )}
      {actions.length + fixed.length === 0 && <p className="small muted" style={{ margin: 0 }}>No shortcut matches.</p>}
      {anyChanged && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => { resetAllCombos(); setMessage(null); }} data-testid="keybind-reset-all">Reset all shortcuts</button>}
    </div>
  );
}
