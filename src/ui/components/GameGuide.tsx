import { characterPlay, RELIC_TAG_LABEL, TALENT_LABEL } from '../../domain/relics/characterPlay';

/**
 * The game's own description of a combatant (Recommendations tab): the one-sentence guide, the specialty, the relic tags and the
 * build themes of its "specialized" Save Data. Game wording from the data files; display only.
 */
export function GameGuide({ characterId }: { characterId: string }) {
  const p = characterPlay(characterId);
  if (!p || !p.guide) return null;
  const talents = Object.entries(p.talents).filter(([t]) => TALENT_LABEL[t]);
  return (
    <div className="card" style={{ marginBottom: 14 }} data-testid="game-guide">
      <div className="label">The game's guide for {p.name}</div>
      <p style={{ margin: '4px 0 8px' }} data-testid="game-guide-text">
        {p.guide}
      </p>
      <div className="small stack tight">
        {p.specialty && (
          <div>
            <span className="muted">Specialty: </span>
            {p.specialty}
          </div>
        )}
        {p.relicTags.length > 0 && (
          <div data-testid="game-guide-tags" title="The game's keyword tags for this combatant (from the Sortie data). They come from the Sortie data; they show what the game thinks the combatant is about.">
            <span className="muted">Game tags: </span>
            {p.relicTags.map((t) => RELIC_TAG_LABEL[t.tag] ?? t.tag).join(', ')}
          </div>
        )}
        {talents.length > 0 && (
          <div data-testid="game-guide-talents" title="Card talents on this combatant's own cards (including cards it creates). Relic lines such as 'Bind Attack Cards' match these.">
            <span className="muted">Card talents: </span>
            {talents.map(([t, n]) => `${TALENT_LABEL[t]} (${n})`).join(', ')}
          </div>
        )}
        {p.saveData.length > 0 && (
          <div data-testid="game-guide-savedata">
            <span className="muted">Save Data themes in the game: </span>
            {p.saveData.map((s) => s.title).join(' · ')}
          </div>
        )}
      </div>
    </div>
  );
}
