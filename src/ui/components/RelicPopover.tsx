import { X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { resolveRelicChaos, round1, type Fit, type RelicVerdict } from '../../domain/relics/advisor';
import { cardLabel } from '../../domain/relics/kit';
import { ifStacksText, mathInputRows, NOT_IN_ESTIMATE, reasonSaysNumber, relicHitChange, signedPct } from '../../domain/relics/kitGain';
import { RARITY_LABEL, relicSourceBadge, type RelicItem } from '../../domain/relics/relics';
import { Popover } from './common';
import { RelicPicture } from './RelicPicture';
import { LineView, ObtainSection } from './RelicTile';

export const FIT_LABEL: Record<Fit, string> = { fits: 'Fits', partial: 'Partly fits', if: 'Fits if met', unknown: 'Fit unclear', utility: 'Utility effect', no: 'Does not fit', team: 'Helps the team' };
export const FIT_BADGE: Record<Fit, string> = { fits: 'ok', partial: 'warn', if: 'warn', unknown: '', utility: 'muted', no: 'bad', team: 'info' };

/** Best in Slot: the one top pick of a slot (never a marked fallback). */
export function BisBadge({ testId }: { testId?: string }) {
  return (
    <span className="badge bis" title="Top pick for this slot" data-testid={testId ?? 'relic-bis'}>
      Top pick
    </span>
  );
}

/** Where a suggested piece comes from: General, or the Chaos world it is found in. */
export function SourceBadge({ item, world }: { item: RelicItem; world: string | 'all' }) {
  const b = relicSourceBadge(item, world);
  return (
    <span className="badge info" title={b.title} data-testid="advisor-source">
      {b.text}
    </span>
  );
}

/** The badges that follow a relic's name: rarity, source, fit and "Does not stack". */
export function RelicBadges({ v, chaos, bis = false }: { v: RelicVerdict; chaos: string; /** The slot's top pick: BiS replaces the Fits badge. */ bis?: boolean }) {
  return (
    <>
      <span className="badge">{RARITY_LABEL[v.item.rarity]}</span>
      <SourceBadge item={v.item} world={resolveRelicChaos(chaos)} />
      {v.fallback ? (
        <span className="badge" title={v.fallbackNote} data-testid="fallback-chip">
          {v.fallbackChip}
        </span>
      ) : bis ? (
        <BisBadge />
      ) : (
        <span className={`badge ${FIT_BADGE[v.fit]}`}>{FIT_LABEL[v.fit]}</span>
      )}
      {v.noStack && (
        <span className="badge warn" title="The game marks this effect as not stacking">
          Does not stack
        </span>
      )}
    </>
  );
}

/**
 * 5.0.137: what a relic is and why it fits (or why it was not picked), in a small window that opens on click. Built on Popover; `trigger`
 * is what the click target looks like. Display only, as the advisor is.
 */
export function RelicPopover(props: {
  verdict: RelicVerdict;
  chaos: string;
  characterName: string;
  onOpen?: () => void;
  /** This verdict is the slot's top pick: the header shows BiS. */
  bis?: boolean;
  trigger: ReactNode;
  testId?: string;
  className?: string;
  title?: string;
}) {
  const v = props.verdict;
  const [mathOpen, setMathOpen] = useState(false);
  const showMath = !!v.gain && v.gain.row === 'normal' && !v.fallback;
  const fitted = v.fit !== 'no' && v.fit !== 'unknown' && v.fit !== 'utility';
  // 5.0.141: when the first reason already says the estimate's number, the separate gain sentence is not printed again (only its notes, if any).
  // The reason names it signed ("+18.0%") or plain ("about 40% more damage"): either counts.
  const saysNumber = (n: number) => reasonSaysNumber(v.reasons[0], n);
  const numberShown = !!v.estimate && !!v.gain && !v.fallback && saysNumber(v.gain.gain);
  const ifGain = v.ifCompare?.ifGain ?? v.gain?.ifMet?.gain ?? 0;
  const ifShown = saysNumber(ifGain);
  // A "Fits if met" reason already names the condition, so the matching "Not counted: only ..." notes are not repeated under it.
  const dropRepeats = v.fit === 'if' && ifShown;
  const keepNotes = (v.gain?.notes ?? []).filter((n) => !(dropRepeats && n.startsWith(NOT_IN_ESTIMATE)));
  const estimateText = numberShown ? keepNotes.join(' ') : dropRepeats && v.estimate ? (v.estimate.replace((v.gain?.notes ?? []).join(' '), '').trim() + (keepNotes.length ? ` ${keepNotes.join(' ')}` : '')).trim() || null : v.estimate;
  return (
    <Popover label={props.trigger} className={props.className ?? 'relic-strip-item'} testId={props.testId} title={props.title} closeOnClick focusPanel panelTestId="relic-pop" panelStyle={{ maxWidth: 'min(360px, calc(100vw - 24px))' }}>
      <div className="rpanel small" style={{ maxWidth: 360, outline: 'none' }} tabIndex={-1} data-autofocus={props.onOpen ? undefined : ''}>
        <div className="rpop-head">
          <RelicPicture item={v.item} size={56} />
          <div className="rpop-title">
            <b>{v.item.name}</b>
            <div className="rpop-chips">
              <RelicBadges v={v} chaos={props.chaos} bis={props.bis && !v.fallback} />
            </div>
          </div>
          {/* Round 6 (the owner): X in the corner; any button in the panel closes it (Popover closeOnClick), a click outside or Esc too. */}
          <button type="button" className="btn ghost sm icon rpop-x" aria-label={`Close ${v.item.name}`} title="Close" data-testid="relic-pop-close">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="rsec">
        <div className="rsec-h">Effects</div>
        {/* Round 6: the same effect lines as the Details box (coloured values, the self / team bar). */}
        <ul className="relic-lines rsec-body rpop-lines" data-testid="relic-pop-effects">
          {v.item.lines.map((l, i) => (
            <LineView key={i} line={l} />
          ))}
        </ul>
        </div>
        <ObtainSection item={v.item} testId="relic-pop-obtain" world={resolveRelicChaos(props.chaos)} />
        <div className="rsec">
        <div className="rsec-h" data-testid="relic-pop-why-label">{v.fallback ? `Why this is suggested for ${props.characterName}` : v.fit === 'if' ? 'When it fits' : v.vsPick ? 'Why this ranks lower' : !fitted ? `Fit for ${props.characterName}` : `Why it fits ${props.characterName}`}</div>
        {v.fallbackNote && (
          <div className="rtext" data-testid="fallback-note">{v.fallbackNote}</div>
        )}
        {v.vsPick && !v.fallback && (
          <div className="rtext" data-testid="advisor-vs-pick" title="Peak estimates assume all conditions are met, stacks are full, and X-cost cards use the default peak AP.">
            {v.vsPick.sameCard ? (
              <>
                {v.vsPick.pickName}: about {signedPct(v.vsPick.pickGain)} damage{v.vsPick.card ? ` per ${v.vsPick.card} hit` : ''} vs about {signedPct(v.vsPick.gain)} for {v.item.name}.
                {v.vsPick.pickDamage !== undefined && v.vsPick.damage !== undefined && v.vsPick.pickKit.baseHit ? ` Extra damage per hit: about +${Math.round(v.vsPick.pickDamage).toLocaleString('en-US')} vs about +${Math.round(v.vsPick.damage).toLocaleString('en-US')}.` : ''}
              </>
            ) : (
              <>
                {v.vsPick.pickName}: about {signedPct(v.vsPick.pickGain)} damage{v.vsPick.card ? ` (${v.vsPick.card})` : ''} vs about {signedPct(v.vsPick.gain)} for {v.item.name}{v.vsPick.altCard ? ` (${v.vsPick.altCard})` : ''}. These estimates use different cards.
              </>
            )}
          </div>
        )}
        {(v.fallback ? [] : v.reasons).map((r, i) => (
          <div key={i} className="rtext" data-testid="advisor-reason" title={i === 0 ? v.reasonTitle : undefined}>
            {r}
          </div>
        ))}
        {!v.fallback && v.team?.reason && v.team.source && v.reasons[0] === v.team.reason && (
          <div className="rtext" data-testid="advisor-team-source">{v.team.source}</div>
        )}
        {v.fit === 'if' && v.gain?.ifMet && round1(v.ifCompare?.ifGain ?? v.gain.ifMet.gain) > 0 && (
          <div className="rtext" data-testid="advisor-if-met">
            {ifShown ? 'Measured' : `If met: about ${signedPct(ifGain)} damage`} {v.gain.focus && v.gain.focus.count > 1 ? "averaged over the game's Save Data cards" : v.gain.card ? `on ${cardLabel(v.gain.card)}` : ''}{ifShown ? '' : ifStacksText(v.gain.ifMet)} ({v.gain.source === 'build' ? 'your build' : 'generic build'}).
            {v.ifCompare && v.ifCompare.pickName && v.ifCompare.pickGain !== null && (
              <> {v.ifCompare.pickName} adds about {signedPct(v.ifCompare.pickGain)} damage in every fight: {v.ifCompare.better ? 'better' : 'not better'} when this is met.</>
            )}
          </div>
        )}
        {estimateText && (
          <div className="rtext" data-testid="advisor-estimate" title="Uses the same calculation as Relics Compare.">
            {estimateText}
          </div>
        )}
        {v.costs.map((c, i) => (
          <div key={i} className="rtext" data-testid="advisor-cost">
            <span className="rtext-lead">Trade-off: </span>
            {c} (excluded from the ranking)
          </div>
        ))}
        {v.unconfirmed.map((u, i) => (
          <div key={i} className="rtext" data-testid="advisor-unconfirmed">
            {u}
          </div>
        ))}
        </div>
        {(props.onOpen || showMath) && (
          <div className="rsec">
            <div className="ract" data-testid="relic-pop-actions">
              {props.onOpen && (
                <button type="button" className="btn sm" onClick={props.onOpen} data-autofocus data-testid="relic-pop-open">
                  Open {props.characterName}
                </button>
              )}
              {/* After the Open button: a keyboard open focuses the first button of the panel, and that stays Open. */}
              {showMath && (
                <button type="button" className="btn sm relic-math-toggle" onClick={(e) => { e.stopPropagation(); setMathOpen(!mathOpen); }} aria-pressed={mathOpen} data-testid="relic-pop-math-toggle">
                  {mathOpen ? 'Hide the math' : 'Show the math'}
                </button>
              )}
            </div>
            {showMath && mathOpen && v.gain && (
              <div className="relic-math-rows small" data-testid="relic-pop-math">
                {mathInputRows(v.item, v.gain).map((r) => (
                  <div key={r.label} className="relic-math-row"><span className="relic-math-label">{r.label}:</span> {r.value}</div>
                ))}
                {v.vsPick && <div className="relic-math-row"><span className="relic-math-label">{v.vsPick.pickName}{!v.vsPick.sameCard && v.vsPick.card ? ` on ${v.vsPick.card}` : ''}:</span> {relicHitChange(v.vsPick.pickKit)}</div>}
                <div className="relic-math-row"><span className="relic-math-label">Hit with the piece:</span> {relicHitChange(v.gain)}</div>
              </div>
            )}
          </div>
        )}
      </div>
    </Popover>
  );
}
