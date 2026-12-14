import { useEffect, useRef, useState } from 'react';
import { cardLabel, cardSummary, madeBy, type KitCard } from '../../domain/relics/kit';
import { gameImageUrl } from './common';
import { shownText } from '../../domain/gameText';

/**
 * A character card as a small card face (5.0.128, the owner: "I'd like the cards to be visible ... to help visualize what card is being tested").
 * The game's own card art (public/game/cards, bare art) with the frame drawn here: cost at the top left (X for an X-cost card), the card's
 * type on the right, the name along the bottom. The border takes the character's attribute colour; the picked card gets the accent outline.
 */
const TYPE: Record<string, string> = { CARD_ATK: 'Attack', CARD_SKILL: 'Skill', CARD_POWER: 'Upgrade' };

export function CardFace(props: {
  card: KitCard;
  /** The name to show when the card has none of its own (an epiphany shows its base card's name). */
  name?: string;
  size: 'lg' | 'md';
  attribute?: string;
  selected?: boolean;
  onClick?(): void;
  title?: string;
  testId?: string;
  /** This face opens and closes the card picker (a press on it is not an outside click). */
  pickerToggle?: boolean;
}) {
  const { card, size, selected } = props;
  const [failed, setFailed] = useState(false);
  const url = card.art && !failed ? gameImageUrl(`cards/${card.art}.webp`) : null;
  const name = card.name ?? props.name ?? cardLabel(card);
  const Tag = props.onClick ? 'button' : 'div';
  return (
    <Tag
      type={props.onClick ? 'button' : undefined}
      className={`card-face ${size} attr-${props.attribute ?? 'none'} ${selected ? 'selected' : ''} ${card.role === 'ego' ? 'ego' : ''}`}
      onClick={props.onClick}
      title={props.title ?? `${name}: ${shownText(card)}`}
      aria-pressed={props.onClick ? !!selected : undefined}
      data-card-picker-toggle={props.pickerToggle ? '1' : undefined}
      data-testid={props.testId}
    >
      {url ? <img src={url} alt="" draggable={false} onError={() => setFailed(true)} /> : <span className="card-face-blank" aria-hidden />}
      <span className="card-face-cost" aria-label={card.cost === -1 ? 'X cost' : `Cost ${card.cost}`}>{card.cost === -1 ? 'X' : card.cost}</span>
      <span className="card-face-type">{card.role === 'ego' ? 'Ego' : TYPE[card.category] ?? ''}</span>
      <span className="card-face-name">{name}</span>
    </Tag>
  );
}

/**
 * The card picker (5.0.128, all cards since 5.0.130): opens from "Change card", the kit's cards at a readable size in groups (Starting, Unique, Ego,
 * Created and split), each created card with where it comes from. Picking one closes it; Esc or a click outside closes it too.
 */
export function CardPicker(props: { kit: KitCard[]; entries: { card: KitCard; copies: number }[]; mainId: string | null; /** Cards the game's Save Data builds around (5.0.138): marked with a chip. */ focusIds?: string[]; current: string | null; attribute?: string; onPick(id: string): void; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    // The "Change card" button toggles the picker itself, so a press on it is not an outside click.
    const down = (e: MouseEvent) => { const t = e.target as HTMLElement; if (box.current && !box.current.contains(t) && !t.closest?.('[data-card-picker-toggle]') && !t.closest?.('.ss-list')) close.current(); };
    window.addEventListener('keydown', key, true);
    window.addEventListener('mousedown', down);
    (box.current?.querySelector<HTMLButtonElement>('.card-face.selected') ?? box.current?.querySelector<HTMLButtonElement>('.card-face'))?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'nearest' });
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('mousedown', down); };
  }, []);
  // 5.0.130 (the owner: all cards): the kit's own groups; the main card leads its group with a "Main card" note.
  const of = (roles: string[]) => props.entries.filter((x) => roles.includes(x.card.role)).sort((a, b) => Number(b.card.id === props.mainId) - Number(a.card.id === props.mainId));
  const groups = [
    { title: 'Starting cards', entries: of(['start']) },
    { title: 'Unique cards', entries: of(['unique']) },
    { title: 'Ego', entries: of(['ego']) },
    { title: 'Created and split cards', entries: of(['created', 'split']) },
  ].filter((g) => g.entries.length);
  return (
    <div ref={box} className="card-picker" role="dialog" aria-label="Pick the card the estimate uses" data-testid="relic-card-picker">
      {groups.map((g) => (
        <section key={g.title}>
          <div className="tiny muted card-picker-title">{g.title}</div>
          <div className="card-picker-grid">
            {g.entries.map(({ card: c, copies }) => {
              const from = madeBy(props.kit, c);
              const what = cardSummary(props.kit, c);
              const lines = [c.id === props.mainId ? `Main card · ${what}` : what, from, copies > 1 && (c.role === 'start' || c.role === 'unique') ? `x${copies} in the deck` : null].filter(Boolean).join('\n');
              return (
                <div key={c.id} className="card-picker-item">
                  <CardFace card={c} size="md" attribute={props.attribute} selected={c.id === props.current} onClick={() => props.onPick(c.id)} title={`${cardLabel(c)}: ${shownText(c)}\n${lines}`} testId={`relic-card-option-${c.id}`} />
                  <span className={`tiny card-picker-from ${c.id === props.mainId ? 'main' : 'faint'}`} title={lines} data-testid="relic-card-option-note">
                    {lines}
                  </span>
                  {props.focusIds?.includes(c.id) && (
                    <span className="tiny muted" title="The game's Save Data for this character builds around this card" data-testid="relic-card-focus">
                      Game Save Data focus
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
