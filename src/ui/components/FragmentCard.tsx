import { Bookmark, Lock, Plus, Star, Trash2 } from 'lucide-react';
import { critValue, critValueTitle } from '../../domain/calc/critValue';
import { analyzeRolls } from '../../domain/calc/rolls';
import type { Fragment, StatId } from '../../domain/types';
import type { PieceRating } from '../../domain/calc/pieceRating';
import { useApp } from '../../state/store';
import { fmtStat } from '../format';
import { Avatar, PieceImage, pieceRatingTitle, Popover, RollQualityBadge, SetBadge, SlotBadge } from './common';
import '../styles/miscBeta2.css';
import '../styles/round1p0X.css';
import { PieceWhy } from './PieceWhy';

/** A character this piece suits: its potential for them (0-100, average after the remaining upgrades). */
export interface PieceFit {
  characterId: string;
  score: number;
}

/** "Fragment Potential for" lists characters from this potential up. */
export const FIT_MIN = 70;

export interface FragmentComparison {
  other: Fragment | null | undefined;
  side: 'left' | 'right';
  otherLabel: string;
}

function statComparison(value: number, other: number | undefined, comparison: FragmentComparison) {
  const { side, otherLabel } = comparison;
  const better = other === undefined || value > other + 1e-9;
  const worse = other !== undefined && value < other - 1e-9;
  const tone = better ? (side === 'right' ? 'gain' : 'loss') : 'neutral';
  const title = other === undefined
    ? (side === 'right' ? `New stat compared with ${otherLabel}` : `Lost stat on ${otherLabel}`)
    : better ? `Higher than ${otherLabel}` : worse ? `Lower than ${otherLabel}` : `Same value as ${otherLabel}`;
  // Round 3b: the same words as visually hidden text next to the value, so keyboard and screen-reader users get them too.
  return { className: `compare-stat-${tone}`, title, spoken: title.charAt(0).toLowerCase() + title.slice(1) };
}

export function FragmentCard(props: {
  f: Fragment;
  selected?: boolean;
  onClick?(e: React.MouseEvent): void;
  /** Unequipped pieces: the characters it suits (FIT_MIN and up); nothing shown when empty. */
  fits?: PieceFit[] | null;
  highlight?: StatId[];
  comparison?: FragmentComparison;
  compact?: boolean;
  testId?: string;
  /** The piece's grade for the character in view (pieceRating.ts); without it the general grade shows. */
  rating?: PieceRating | null;
  ratedFor?: string;
  /** Fragment Analysis calls this piece Discard: the game's trash mark would go on it (IN10). */
  trash?: boolean;
}) {
  const gd = useApp((s) => s.gd);
  const owner = props.f.equippedBy ? gd.characterById[props.f.equippedBy] : null;
  const ownerPortrait = owner && (
    <div className="frag-owner" role="img" aria-label={`Worn by ${owner.name}`} title={`Worn by ${owner.name}`}>
      <div aria-hidden="true"><Avatar character={owner} size={props.compact ? 24 : 32} /></div>
    </div>
  );
  const reserved = props.f.reservedFor ? gd.characterById[props.f.reservedFor] : null;
  const rolls = analyzeRolls(gd, props.f);
  const hl = new Set(props.highlight ?? []);
  const cv = critValue(props.f);
  if (props.compact) {
    // 5.0.137: the pinned optimizer result shows its six pieces in one short row: slot numeral, set icon, grade, main stat, sub-stats.
    return (
      <div
        className={`frag compact rarity-${props.f.rarity} ${props.selected ? 'selected' : ''}`}
        onClick={props.onClick}
        data-testid={props.testId ?? 'fragment-card'}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && props.onClick) {
            e.preventDefault();
            props.onClick(e as unknown as React.MouseEvent);
          }
        }}
      >
        <div className="frag-top">
          <SlotBadge slot={props.f.slot} showName={false} />
          <SetBadge setId={props.f.setId} showName={false} />
          <RollQualityBadge f={props.f} rating={props.rating} ratedFor={props.ratedFor} wrapRank={props.rating && props.ratedFor ? (badge) => <PieceWhy f={props.f} characterId={props.ratedFor!} title={`${pieceRatingTitle(gd, props.rating!, props.ratedFor)} Click to see why.`}>{badge}</PieceWhy> : undefined} />
          {ownerPortrait}
        </div>
        <div className="frag-main">
          <span className={hl.has(props.f.mainStat.stat) ? 'hi' : ''}>
            {gd.statById[props.f.mainStat.stat].label} {fmtStat(gd, props.f.mainStat.stat, props.f.mainStat.value)}
          </span>
          <span className="lvl">+{props.f.level}</span>
        </div>
        <div className="frag-subs">
          {props.f.substats.map((s) => [
            <span key={`${s.stat}-l`} className={hl.has(s.stat) ? 'hi' : ''}>{gd.statById[s.stat].label}</span>,
            <span key={`${s.stat}-v`} className={`v ${hl.has(s.stat) ? 'hi' : ''}`}>{fmtStat(gd, s.stat, s.value)}</span>,
          ])}
        </div>
      </div>
    );
  }
  const comparison = props.comparison;
  const main = props.f.mainStat;
  const otherMain = comparison?.other?.mainStat;
  const mainMark = comparison && statComparison(main.value, otherMain?.stat === main.stat ? otherMain.value : undefined, comparison);
  return (
    <div
      className={`frag rarity-${props.f.rarity} ${props.selected ? 'selected' : ''}`}
      onClick={props.onClick}
      data-testid={props.testId ?? 'fragment-card'}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && props.onClick) {
          e.preventDefault();
          props.onClick(e as unknown as React.MouseEvent);
        }
      }}
    >
      <div className="frag-top">
        <PieceImage setId={props.f.setId} slot={props.f.slot} size={30} />
        <SlotBadge slot={props.f.slot} />
        <RollQualityBadge f={props.f} rating={props.rating} ratedFor={props.ratedFor} wrapRank={props.rating && props.ratedFor ? (badge) => <PieceWhy f={props.f} characterId={props.ratedFor!} title={`${pieceRatingTitle(gd, props.rating!, props.ratedFor)} Click to see why.`}>{badge}</PieceWhy> : undefined} />
        <div className="flags">
          {props.f.favorite && <Star size={13} fill="currentColor" style={{ color: 'var(--legendary)' }} />}
          {props.f.reservedFor && <Bookmark size={13} />}
          {props.f.locked && <Lock size={13} />}
          {/* 5.0.135 -> 5.0.136 comfy round 2: quiet grey mark with a hover title instead of red. */}
          {props.trash && <Trash2 size={13} style={{ color: 'var(--muted)' }} aria-label="Discard (Fragment Analysis)" data-testid="trash-mark"><title>Fragment Analysis: discard</title></Trash2>}
        </div>
      </div>
      <SetBadge setId={props.f.setId} />
      <div className="frag-main">
        <span className={mainMark?.className ?? (hl.has(main.stat) ? 'hi' : '')} title={mainMark?.title}>
          {gd.statById[props.f.mainStat.stat].label} {fmtStat(gd, props.f.mainStat.stat, props.f.mainStat.value)}
          {mainMark && <span className="sr-only" data-testid="compare-stat-spoken">, {mainMark.spoken}</span>}
        </span>
        <span className="lvl">+{props.f.level}</span>
      </div>
      <div className="frag-subs">
        {props.f.substats.map((s, i) => {
          const r = rolls.perSubstat[i]?.inferred;
          const otherValue = comparison?.other?.substats.find((line) => line.stat === s.stat)?.value;
          const mark = comparison && statComparison(s.value, otherValue, comparison);
          const style = mark?.className ?? (hl.has(s.stat) ? 'hi' : '');
          return [
            <span key={`${s.stat}-l`} className={style} title={mark?.title}>
              {gd.statById[s.stat].label}
              {/* As in the game: "+N" = upgrade rolls this line got (its starting roll not counted). */}
              {r && r > 1 ? <span className="rolls">+{r - 1}</span> : null}
            </span>,
            <span key={`${s.stat}-v`} className={`v ${style}`} title={mark?.title}>
              {fmtStat(gd, s.stat, s.value)}
              {mark && <span className="sr-only" data-testid="compare-stat-spoken">, {mark.spoken}</span>}
            </span>,
          ];
        })}
      </div>
      {props.f.valueCheck === 'failed' && (
        <div className="frag-check small" data-testid="value-check" title="One or more stats are outside the possible roll values. Open this fragment and check the numbers against the game.">
          Values look wrong - check this piece
        </div>
      )}
      <div className="frag-foot">
        {owner ? (
          ownerPortrait
        ) : reserved ? (
          <span className="faint" title={`Reserved for ${reserved.name}`}>for {reserved.name}</span>
        ) : (
          <span className="faint">Unequipped</span>
        )}
        {/* 5.0.138: the Crit Value chip sits in the footer; the footer may wrap and stays pinned to the card's bottom. */}
        {cv.cv > 0 && (
          <span className="frag-cv" title={critValueTitle(cv)} data-testid="frag-cv">
            Crit value {cv.cv.toFixed(1)}
          </span>
        )}
        {!owner && props.fits && props.fits.length > 0 && <PotentialFor fits={props.fits} maxed={props.f.level >= (gd.rarityById[props.f.rarity]?.maxLevel ?? 5)} />}
      </div>
    </div>
  );
}

/** "Fragment Potential for +": opens a small grid of the characters the piece suits. Clicks stay out of the card. */
function PotentialFor(props: { fits: PieceFit[]; maxed: boolean }) {
  const gd = useApp((s) => s.gd);
  return (
    <span className="potential-for" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Popover
        className="btn ghost sm potential-for-btn"
        testId="potential-for"
        label={
          <>
            Fragment Potential for <Plus size={12} />
          </>
        }
      >
        <div className="small muted" style={{ marginBottom: 6 }}>
          {/* the owner 2026-12-04: a fully upgraded piece has no remaining upgrades, so its score is final. */}
          {props.maxed ? `Scores ${FIT_MIN}+ for these characters (fully upgraded)` : `Expected to score ${FIT_MIN}+ for these characters once fully upgraded`}
        </div>
        <div className="fit-grid" data-testid="potential-for-list">
          {props.fits.map((x) => {
            const c = gd.characterById[x.characterId];
            return c ? (
              <span key={x.characterId} className="fit-cell" title={`${c.name}: potential ${Math.round(x.score)}`}>
                <Avatar character={c} size={40} />
                <span className="tiny ellipsis">{c.name}</span>
                <b className="tiny">{Math.round(x.score)}</b>
              </span>
            ) : null;
          })}
        </div>
      </Popover>
    </span>
  );
}
