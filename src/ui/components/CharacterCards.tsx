import { useMemo } from 'react';
import { cardName, cardSummary, epiphaniesOf, kitOf, madeBy, mainCard, pickerCards, withEpiphany, type KitCard } from '../../domain/relics/kit';
import { allKeywords } from '../../domain/relics/relicKeywords';
import { useApp } from '../../state/store';
import { CardFace } from './CardFace';
import { KeywordText } from './KeywordText';
import { shownText } from '../../domain/gameText';

/**
 * The Cards tab of a character (5.0.131, the owner: "implement the cards being visible in the character Open page"). Every card of the kit from
 * the game data, in the same groups as the Relics compare picker (Starting, Unique, Ego, Created and split), each with the game's art, its
 * full text (keywords explained on hover), what it does, where it comes from and its copies. An epiphany picked here is saved with the
 * account data and is the same one Relics compare uses.
 */
const TYPE: Record<string, string> = { CARD_ATK: 'Attack', CARD_SKILL: 'Skill', CARD_POWER: 'Upgrade' };

export function CharacterCards({ characterId }: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const saved = useApp((s) => s.account.characters[characterId]?.epiphanies);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const ch = gd.characterById[characterId];
  const kit = useMemo(() => kitOf(characterId), [characterId]);
  const entries = useMemo(() => pickerCards(kit), [kit]);
  const main = useMemo(() => mainCard(kit), [kit]);
  const keywords = useMemo(() => allKeywords(), []);
  if (!kit.length) {
    return (
      <div className="card" data-testid="character-cards">
        <p className="muted" style={{ margin: 0 }}>The game data has no cards for {ch?.name ?? 'this character'}.</p>
      </div>
    );
  }
  const setEpiphany = (baseId: string, n: number) => {
    const next = { ...(saved ?? {}) };
    if (n) next[baseId] = n;
    else delete next[baseId];
    updateCharacter(characterId, { epiphanies: next });
  };
  const of = (roles: string[]) => entries.filter((x) => roles.includes(x.card.role)).sort((a, b) => Number(b.card.id === main?.id) - Number(a.card.id === main?.id));
  const groups = [
    { title: 'Starting cards', entries: of(['start']) },
    { title: 'Unique cards', entries: of(['unique']) },
    { title: 'Ego', entries: of(['ego']) },
    { title: 'Created and split cards', entries: of(['created', 'split']) },
  ].filter((g) => g.entries.length);
  const count = (roles: string[]) => kit.filter((c) => roles.includes(c.role)).length;
  return (
    <div className="stack" data-testid="character-cards">
      <p className="small muted" style={{ margin: 0 }} data-testid="character-cards-intro">
        {ch?.name ?? 'This character'}'s cards from the game data: {count(['start'])} starting, {count(['unique'])} unique, {count(['ego'])} Ego and {count(['created', 'split'])} created
        or split cards. Hover an underlined word for the game's description. An epiphany you pick here is saved with your data and also used in Relics compare.
      </p>
      {groups.map((g) => (
        <div key={g.title} className="card" data-testid={`character-cards-${g.title.split(' ')[0].toLowerCase()}`}>
          <div className="card-head">
            <h2>{g.title}</h2>
            <span className="small muted">{g.entries.reduce((s, x) => s + x.copies, 0)}</span>
          </div>
          <div className="char-cards-grid">
            {g.entries.map(({ card, copies }) => (
              <CardTile
                key={card.id}
                kit={kit}
                base={card}
                copies={copies}
                isMain={card.id === main?.id}
                attribute={ch?.attribute}
                keywords={keywords}
                epiphany={saved?.[card.id] ?? 0}
                onEpiphany={(n) => setEpiphany(card.id, n)}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function CardTile(props: {
  kit: KitCard[];
  base: KitCard;
  copies: number;
  isMain: boolean;
  attribute?: string;
  keywords: string[];
  epiphany: number;
  onEpiphany(n: number): void;
}) {
  const { kit, base, copies, isMain } = props;
  const epiphanies = epiphaniesOf(kit, base.id);
  const card = withEpiphany(kit, base, props.epiphany);
  const from = madeBy(kit, base);
  const meta = [
    // The picked epiphany's own cost and type (review 5.0.131: 178 epiphanies change the cost, 114 the type).
    card.cost === -1 ? 'X cost' : `${card.cost} cost`,
    base.role === 'ego' ? 'Ego' : TYPE[card.category] ?? '',
    isMain ? 'Main card' : null,
    copies > 1 && (base.role === 'start' || base.role === 'unique') ? `x${copies} in the deck` : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className={`char-card-tile ${isMain ? 'main' : ''}`} data-testid={`character-card-${base.id}`}>
      <CardFace key={card.art ?? card.id} card={card} name={cardName(kit, base)} size="md" attribute={props.attribute} selected={isMain} title={`${cardName(kit, base)}: ${shownText(card)}`} />
      <div className="stack tight char-card-info">
        <b className="char-card-name">{cardName(kit, base)}</b>
        <span className="tiny muted">{meta}</span>
        <span className="small char-card-text" data-testid="character-card-text">
          <KeywordText text={shownText(card) || 'No text in the game data.'} keywords={props.keywords} numbers={false} />
        </span>
        <span className="tiny muted" data-testid="character-card-note">
          {cardSummary(kit, card)}
          {from ? ` · ${from}` : ''}
        </span>
        {epiphanies.length > 0 && (
          <span className="row wrap small" style={{ gap: 4, marginTop: 2 }} role="group" aria-label={`Epiphany for ${cardName(kit, base)}`} title="Your epiphany for this card (saved with your account data, also used in Relics compare)" data-testid="character-card-epiphany">
            Epiphany
            {[{ n: 0, text: shownText(base), label: 'Base' }, ...epiphanies.map((c) => ({ n: c.epiphany ?? 0, text: shownText(c), label: String(c.epiphany) }))].map((o) => (
              <button key={o.n} className={`chip ${props.epiphany === o.n ? 'on' : ''}`} onClick={() => props.onEpiphany(o.n)} aria-pressed={props.epiphany === o.n} aria-label={o.n ? `Epiphany ${o.n}` : 'Base card'} title={o.text} data-testid={`character-card-epiphany-${base.id}-${o.n}`}>
                {o.label}
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
