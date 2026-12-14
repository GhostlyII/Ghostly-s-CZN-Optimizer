import { useMemo } from 'react';
import { advisorCharacter, adviseRelics, buildRoleOf } from '../../domain/relics/advisor';
import { relicPoolLabel } from '../../domain/relics/advisor';
import { advisorBuildFor, advisorEpiphaniesFor } from '../../domain/relics/advisorBuild';
import { SLOT_LABEL } from '../../domain/relics/relics';
import { useApp } from '../../state/store';
import { useRelicChaos, useRelicCountWeakness } from '../relicChaos';
import { RelicPicture } from './RelicPicture';
import { FIT_BADGE, FIT_LABEL, RelicPopover } from './RelicPopover';
import '../styles/relicsBeta2.css';

/**
 * A compact row of the three suggested relics of the chosen Chaos world + General for one combatant (pictures and names), for the Characters list (page suggestion CH6,
 * 2026-11-23). The full reasons and alternatives are on the character's Build & stats tab. Display only.
 */
export function RelicStrip({ characterId, onOpen, idPrefix = 'list', compact = false, fitChips = false, highlightIds, slotColumns = false, framedIcons = false }: { characterId: string; onOpen?: () => void; /** Prefix of the test ids (the Dashboard widget uses its own). */ idPrefix?: string; /** Smaller pictures, no row label (DB6, the Dashboard widget). */ compact?: boolean; /** Pieces to mark (the Relics page search): a picked relic whose id is in it gets a ring. */ highlightIds?: ReadonlySet<string>; /** Keeps empty slots visible under the Suggested tab's column headings. */ slotColumns?: boolean; /** Shows the rarity on the icon frame in the Suggested catalog. */ framedIcons?: boolean; /** A fit chip after each name ("Fits", "Fits if met"), as in the closed Suggested relics bar. */ fitChips?: boolean }) {
  const gd = useApp((s) => s.gd);
  const validStats = gd.gameTables?.growthGuide?.[characterId]?.validSubstats ?? null;
  const role = useApp((s) => buildRoleOf(s.gd, s.account, characterId));
  const chaos = useRelicChaos();
  const label = relicPoolLabel(chaos);
  // 5.0.138: the character's own build when pieces are equipped (null = the reference build).
  const build = useApp((s) => advisorBuildFor(s.gd, s.account, characterId));
  const countWeakness = useRelicCountWeakness();
  const epiphanies = useApp((s) => advisorEpiphaniesFor(s.account, characterId));
  const who = useMemo(() => advisorCharacter(characterId, validStats, role, build, countWeakness, epiphanies), [characterId, validStats, role, build, countWeakness, epiphanies]);
  const slots = useMemo(() => (who ? adviseRelics(who, { chaos }) : []), [who, chaos]);
  if (!slots.length) return null;
  // Compact (Dashboard, Teams): one short line when no slot has a pick, instead of three "no good fit".
  if (compact && !slotColumns && slots.every((s) => !s.pick)) {
    return (
      <span className="tiny muted" data-testid={`${idPrefix}-relic-strip`} title={`No relic in ${label} fits ${who ? who.name : 'this character'}`}>
        Relics: no good fit
      </span>
    );
  }
  return (
    <div className={`row wrap relic-strip${slotColumns ? ' relic-strip-columns' : ''}`} style={{ gap: 12, alignItems: 'center' }} data-testid={`${idPrefix}-relic-strip`}>
      {!compact && <span className="toolbar-label">Relics</span>}
      {slots.map((s) =>
        s.pick ? (
          <RelicPopover
            key={s.slot}
            verdict={s.pick}
            chaos={chaos}
            characterName={who?.name ?? ''}
            onOpen={onOpen}
            className={highlightIds?.has(s.pick.item.id) ? 'relic-strip-item relic-strip-hit' : undefined}
            title={s.pick.fallback ? `${SLOT_LABEL[s.slot]}: ${s.pick.item.name} (${s.pick.fallbackChip!.toLowerCase()}). ${s.pick.fallbackNote} Click for its effects and why it was chosen.` : `${SLOT_LABEL[s.slot]}: ${s.pick.item.name}. Click for its effects and why it fits.`}
            testId={`${idPrefix}-relic-${s.slot}`}
            trigger={
              <>
                <RelicPicture item={s.pick.item} size={framedIcons ? 32 : compact ? 30 : 36} className={framedIcons ? `relic-strip-frame rarity-${s.pick.item.rarity}` : undefined} />
                <span className="small relic-strip-name">{s.pick.item.name}</span>
                {s.pick.fallback && <span className="badge" data-testid={`${idPrefix}-fallback-${s.slot}`}>{s.pick.fallbackChip}</span>}
                {/* The closed Suggested relics bar names the fit too (review 5.0.141). */}
                {fitChips && !s.pick.fallback && <span className={`badge ${FIT_BADGE[s.pick.fit]}`} data-testid={`${idPrefix}-fit-${s.slot}`}>{FIT_LABEL[s.pick.fit]}</span>}
              </>
            }
          />
        ) : (
          <span key={s.slot} className="small muted" data-testid={`${idPrefix}-relic-${s.slot}`} title={`No relic in ${label} fits ${who ? who.name : 'the character'} in this slot`}>
            {slotColumns ? 'No suggestion' : SLOT_LABEL[s.slot] + ': no good fit'}
          </span>
        ),
      )}
    </div>
  );
}
