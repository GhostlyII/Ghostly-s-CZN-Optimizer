import { activePlayStyle, shownPlayStyles, styleMix, type PlayStyle } from '../../domain/playStyles';
import { useApp } from '../../state/store';

/**
 * "Play style" dropdown (game round C7): for a character with more than one confirmed damage route. Choosing one saves it for the character and
 * hands its damage mix to the page, which puts it into that character's Optimizer settings (the damage-mix sliders then show it). Nothing shows
 * for a character without styles.
 */
export function PlayStylePicker(props: { characterId: string; /** Called with the chosen style's mix so the page can store it in the settings (not for custom builds). */ onMix?(mix: ReturnType<typeof styleMix>, style: PlayStyle): void }) {
  const chosen = useApp((s) => s.account.characters[props.characterId]?.playStyle);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const shown = shownPlayStyles(props.characterId);
  if (!shown.length) return null;
  const active = activePlayStyle(props.characterId, chosen)!;
  return (
    <div className="stack tight" data-testid="play-style">
      <label className="row small" style={{ gap: 8 }}>
        <span className="muted">Play style</span>
        <select
          className="select grow"
          value={active.id}
          data-testid="play-style-select"
          onChange={(e) => {
            const s = shown.find((x) => x.id === e.target.value);
            if (!s) return;
            updateCharacter(props.characterId, { playStyle: s.id });
            props.onMix?.(styleMix(s), s);
          }}
        >
          {shown.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </label>
      {active.summary && <span className="tiny faint" data-testid="play-style-summary">{active.summary}</span>}
    </div>
  );
}
