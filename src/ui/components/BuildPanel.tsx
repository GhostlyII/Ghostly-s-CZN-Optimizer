import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { Fragment as ReactFragment, useState } from 'react';
import type { StatConstraint } from '../../domain/calc/objectives';
import { checkConstraints } from '../../domain/calc/objectives';
import type { SetSummary } from '../../domain/calc/sets';
import type { BuildStats, PartnerCombatBonus, ScreenStats } from '../../domain/calc/stats';
import { fullyBuffed, SCOPED_DAMAGE_LABEL, scopedTotal, type ScopedDamage } from '../../domain/calc/fullyBuffed';
import type { RelicCombatLine } from '../../domain/relics/relicCombat';
import { statGoalBadge } from '../statGoalBadge';
import { elementStatFor } from '../../domain/calc/stats';
import { SLOT_IDS, type AttributeId, type FinalStatId, type Fragment, type SlotId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useTeamBuffSelection } from '../../state/teamBuffSelection';
import { selectedTeamTotals, teamBuffOptions, teamBuffSourceText } from '../../domain/calc/teamBuffs';
import { FINAL_LABEL, FINAL_IS_PCT, fmtFinal, fmtNum } from '../format';
import type { PotentialSummary } from '../../domain/calc/potential';
import type { PieceRating } from '../../domain/calc/pieceRating';
import { InfoTip, PotentialBadge, SetBadge, SlotBadge } from './common';
import { FragmentCard, type FragmentComparison } from './FragmentCard';
import { useAdvanced } from '../advanced';

/**
 * `potential` (optional) scores each piece for the character whose build this is. `highlight` frames
 * the slots marked 'changed' and tags them with `changeLabel`.
 */
export function SlotGrid(props: {
  equipped: Partial<Record<SlotId, Fragment | null>>;
  onSlotClick?(slot: SlotId): void;
  highlight?: Partial<Record<SlotId, 'changed' | 'same'>>;
  changeLabel?: string;
  comparison?: Omit<FragmentComparison, 'other'> & { pieces: Partial<Record<SlotId, Fragment | null>> };
  potential?(f: Fragment): PotentialSummary;
  /** Grade each piece for this character (pieceRating.ts). */
  rate?(f: Fragment): PieceRating | null;
  ratedFor?: string;
  /** Six short cards in one row (the pinned optimizer result). */
  compact?: boolean;
}) {
  return (
    <div className="slots-wrap">
    <div className={`slots ${props.compact ? 'compact' : ''}`} data-testid="slot-grid">
      {SLOT_IDS.map((slot) => {
        const f = props.equipped[slot];
        const mark = props.highlight?.[slot];
        const comparison = props.comparison;
        const unchanged = comparison && mark === 'same';
        const changed = mark === 'changed' ? { outline: '2px solid var(--warning)', outlineOffset: -2 } : undefined;
        // A filled slot shows the piece exactly as Inventory does (same card, rank and roll marks).
        if (f)
          return (
            <div key={slot} className={unchanged ? 'slot-card compare-piece-unchanged' : 'slot-card'} data-testid={`slot-${slot}`} style={changed} title={unchanged ? 'Same piece in both builds' : undefined}>
              {mark === 'changed' && <span className="slot-change-tag">{props.changeLabel ?? 'Different'}</span>}
              <FragmentCard f={f} onClick={() => props.onSlotClick?.(slot)} testId={`slot-card-${slot}`} rating={props.rate?.(f)} ratedFor={props.ratedFor} compact={props.compact} comparison={comparison && mark === 'changed' ? { side: comparison.side, otherLabel: comparison.otherLabel, other: comparison.pieces[slot] } : undefined} />
              {props.potential && (
                <div className="slot-card-potential">
                  <PotentialBadge p={props.potential(f)} scope="one" testId={`slot-potential-${slot}`} />
                </div>
              )}
            </div>
          );
        return (
          <div key={slot} className="slot-cell" onClick={() => props.onSlotClick?.(slot)} role={props.onSlotClick ? 'button' : undefined} tabIndex={props.onSlotClick ? 0 : undefined} onKeyDown={e => { if (props.onSlotClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); props.onSlotClick(slot); } }} data-testid={`slot-${slot}`} style={changed}>
            {mark === 'changed' && <span className="slot-change-tag">{props.changeLabel ?? 'Different'}</span>}
            <div className="row between" style={{ minWidth: 0 }}>
              <SlotBadge slot={slot} />
            </div>
            <div className="empty-slot">
              <Plus size={18} />
              Empty
            </div>
          </div>
        );
      })}
    </div>
    </div>
  );
}

/** A stat as the game's Details page writes it, e.g. "622 (+326)" or "52.9%"; "-" for stats that page does not split out here. */
function screenText(s: ScreenStats, stat: FinalStatId): string {
  if (stat === 'atk' || stat === 'def' || stat === 'hp') {
    const l = s[stat];
    return l.bonus ? `${l.base} (+${l.bonus})` : String(l.base);
  }
  if (stat === 'critRate' || stat === 'critDmg' || stat === 'extraDmg' || stat === 'dotDmg') return `${s[stat].toFixed(1)}%`;
  if (stat === 'egoRecovery') return String(s.egoRecovery);
  return '-';
}

/** The game-screen value of a stat as a number (the attribute rows have no screen value: the before-combat one is used). */
function screenValue(s: ScreenStats, stat: FinalStatId, fallback: number): number {
  if (stat === 'atk' || stat === 'def' || stat === 'hp') return s[stat].total;
  if (stat === 'critRate' || stat === 'critDmg' || stat === 'extraDmg' || stat === 'dotDmg' || stat === 'egoRecovery') return s[stat];
  return fallback;
}

const MAIN_ROWS: FinalStatId[] =['atk', 'def', 'hp', 'critRate', 'critDmg', 'egoRecovery', 'extraDmg', 'dotDmg'];

export function StatsTable(props: { stats: BuildStats; attribute: AttributeId; constraints?: StatConstraint[]; compareTo?: BuildStats | null; partnerBonuses?: readonly PartnerCombatBonus[]; relicLines?: readonly RelicCombatLine[]; /** Worth of 1% of a relic Attack / Defense / Max HP line (relicPctWorthOf). */ relicPctWorth?: (stat: 'atkPct' | 'defPct' | 'hpPct') => number; characterId?: string }) {
  const [open, setOpen] = useState<FinalStatId | null>(null);
  // Calmer stats table (5.0.135): Game screen, Before combat and In combat always; Fully buffed and From gear with Show advanced
  // details on, or after "More columns" (this table only, until the page closes).
  const advanced = useAdvanced();
  const [moreCols, setMoreCols] = useState(false);
  const extraCols = advanced || moreCols;
  const gd = useApp((s) => s.gd);
  const roster = useApp((s) => s.account.characters);
  const selectedIds = useTeamBuffSelection((s) => s.selected);
  // Team buffs the player ticked in the Optimizer (display only): they appear as their own line in the ledger, never in the columns.
  const team = props.characterId ? selectedTeamTotals(teamBuffOptions({ characterId: props.characterId, attribute: props.attribute }, roster), new Set(selectedIds)) : null;
  const buffed = fullyBuffed(props.stats.finals, props.stats.sets, props.partnerBonuses ?? [], {
    set: (id) => gd.setById[id]?.name ?? id,
    stat: (id) => FINAL_LABEL[id as FinalStatId] ?? id,
  }, props.attribute, props.relicLines, props.relicPctWorth);
  // Crit bonuses for one kind of damage only (Sanguine Thorn's DoT Crit DMG) are not in the column; their cell says what they add.
  const scopedTitle = (stat: FinalStatId): string | undefined => {
    if (!buffed || (stat !== 'critRate' && stat !== 'critDmg')) return undefined;
    const kinds = [...new Set(buffed.scoped.filter((x) => x.stat === stat).map((x) => x.appliesTo))] as ScopedDamage[];
    return kinds.length ? kinds.map((k) => `${SCOPED_DAMAGE_LABEL[k]}: ${fmtFinal(stat, scopedTotal(buffed, stat, k))} (${buffed.scoped.filter((x) => x.stat === stat && x.appliesTo === k).map((x) => `${x.from} ${x.text}`).join('; ')})`).join(' · ') : undefined;
  };
  const elem = elementStatFor(props.attribute);
  const rows: FinalStatId[] = [...MAIN_ROWS, elem];
  const others = (['passionDmg', 'orderDmg', 'justiceDmg', 'voidDmg', 'instinctDmg'] as FinalStatId[]).filter((s) => s !== elem && Math.abs(props.stats.finals[s]) > 1e-9);
  const cons = props.constraints?.length ? checkConstraints(props.stats.finals, props.constraints, props.stats.screenFinals) : null;
  const showBuffed = !!buffed && extraCols;
  // Sub-rows put their value in the last column and let the label span every other column.
  const subSpan = 2 + (props.stats.relics ? 1 : 0) + (showBuffed ? 1 : 0) + (props.compareTo ? 1 : 0) + (extraCols ? 1 : 0);
  return (
    <>
    <table className="tbl stat-table" data-testid="stats-table">
      <thead>
        <tr>
          <th>Stat</th>
          <th className="num" title="What the character's Stats tab in the game shows: white base (+ green bonus), each part rounded as the game does. Partner % passives and manual bonuses are not on that tab.">
            Game screen
          </th>
          {props.stats.relics && (
            <th className="num" title={`The game screen plus the Save Data relics, applied before combat (the character screen does not show them). Potential 7 stat goals are checked here. ${props.stats.relics.label}.`} data-testid="stats-precombat-head">
              Before combat
            </th>
          )}
          <th className="num" title="Used for scoring and the optimizer: includes partner % passives (assumed to apply in combat), the Save Data relics and your manual bonuses, unrounded.">
            In combat
          </th>
          {showBuffed && buffed && (
            <th className="num" title={`In combat with every combat-only bonus switched on at full stacks (ideal conditions), Crit Chance capped at 100%${buffed.sources.length ? `: ${buffed.sources.map((s) => `${s.from} ${s.text}`).join('; ')}` : ''}.${buffed.scoped.length ? ` Not in this column because they apply to one kind of damage only: ${buffed.scoped.map((s) => `${s.from} ${s.text}`).join('; ')}.` : ''} Bonuses for another attribute's cards are left out. Scores still count these bonuses at how often they apply.`}>
              Fully buffed
            </th>
          )}
          {props.compareTo && <th className="num">Change</th>}
          {extraCols && <th className="num">From gear</th>}
        </tr>
      </thead>
      <tbody>
        {[...rows, ...others].map((stat) => {
          const v = props.stats.finals[stat];
          const gear = v - props.stats.noGearFinals[stat];
          const goal = cons ? statGoalBadge(stat, cons.details, fmtFinal) : null;
          const lines = props.stats.breakdown[stat];
          const isOpen = open === stat;
          const diff = props.compareTo ? v - props.compareTo.finals[stat] : 0;
          return (
            <ReactFragment key={stat}>
              <tr style={{ cursor: 'pointer' }} onClick={() => setOpen(isOpen ? null : stat)}>
                <td>
                  {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {FINAL_LABEL[stat]}
                  {goal && (
                    <span className={`badge ${goal.cls}`} style={{ marginLeft: 6 }} title={goal.title} data-testid={`stat-goal-${stat}`}>
                      {goal.text}
                    </span>
                  )}
                </td>
                <td className="num" data-testid={`screen-${stat}`}>{screenText(props.stats.screen, stat)}</td>
                {props.stats.relics && (
                  <td className={`num ${Math.abs(props.stats.screenFinals[stat] - screenValue(props.stats.screen, stat, props.stats.screenFinals[stat])) > 1e-9 ? 'pos' : ''}`} data-testid={`precombat-${stat}`}>
                    {fmtFinal(stat, props.stats.screenFinals[stat])}
                  </td>
                )}
                <td className="num" title={v.toFixed(3)}>
                  <b>{fmtFinal(stat, v)}</b>
                </td>
                {showBuffed && buffed && (
                  <td className={`num ${Math.abs(buffed.finals[stat] - v) > 1e-9 ? 'pos' : 'faint'}`} data-testid={`buffed-${stat}`} title={[stat === 'critRate' && buffed.critRateUncapped !== null ? `${fmtNum(buffed.critRateUncapped, 1)}% before the 100% cap` : '', scopedTitle(stat) ?? ''].filter(Boolean).join(' · ') || undefined}>
                    {fmtFinal(stat, buffed.finals[stat])}
                    {scopedTitle(stat) && <sup className="faint" data-testid={`buffed-scoped-${stat}`}> *</sup>}
                  </td>
                )}
                {props.compareTo && <td className={`num ${diff > 1e-9 ? 'pos' : diff < -1e-9 ? 'neg' : 'faint'}`}>{Math.abs(diff) < 1e-9 ? '-' : `${diff > 0 ? '+' : '−'}${fmtNum(Math.abs(diff), 1)}${FINAL_IS_PCT[stat] ? '%' : ''}`}</td>}
                {extraCols && <td className="num faint">{Math.abs(gear) < 1e-9 ? '-' : `+${fmtNum(gear, 1)}${FINAL_IS_PCT[stat] ? '%' : ''}`}</td>}
              </tr>
              {isOpen &&
                lines
                  .filter((l) => l.kind === 'total' || l.kind === 'base' || l.kind === 'detail' || Math.abs(l.value) > 1e-9)
                  .map((l) => (
                    <tr key={l.label} className="stat-row-sub">
                      {/* The label spans every column but the last, so it never wraps word by word. */}
                      <td style={{ paddingLeft: 28 }} colSpan={subSpan}>
                        {l.label}
                      </td>
                      <td className="num">
                        {l.kind === 'pct' || l.kind === 'mult' || FINAL_IS_PCT[stat] ? `${fmtNum(l.value, 2)}%` : fmtNum(l.value, 2)}
                      </td>
                    </tr>
                  ))}
              {isOpen && buffed && (stat === 'critRate' || stat === 'critDmg') && (showBuffed || !!team?.used.some((o) => o.buff.stat === stat)) && (
                <>
                  <tr className="stat-row-sub" data-testid={`ledger-head-${stat}`}>
                    <td style={{ paddingLeft: 28 }} colSpan={subSpan}><b>Maximum combat bonuses</b> <span className="faint">assumes full stacks and every condition met</span></td>
                    <td className="num faint">{fmtFinal(stat, v)} in combat</td>
                  </tr>
                  {buffed.ledger.filter((e) => e.stat === stat).map((e, i) => (
                    <tr key={`l${i}`} className="stat-row-sub" data-testid={`ledger-${stat}-${i}`} title={e.condition}>
                      <td style={{ paddingLeft: 40 }} colSpan={subSpan}>
                        {e.from} ({e.kind === 'partner' ? 'partner' : e.kind === 'relic' ? 'relic' : 'set'}): {e.text}
                        {e.scope ? `, ${SCOPED_DAMAGE_LABEL[e.scope]}` : ''} <span className="faint">- {e.condition}{e.inColumn ? '' : ' (not in the column: one kind of damage only)'}</span>
                      </td>
                      <td className="num">{e.inColumn ? `+${fmtNum(e.value, 1)}${FINAL_IS_PCT[stat] ? '%' : ''}` : <span className="faint">+{fmtNum(e.value, 1)}{FINAL_IS_PCT[stat] ? '%' : ''}</span>}</td>
                    </tr>
                  ))}
                  <tr className="stat-row-sub" data-testid={`ledger-total-${stat}`}>
                    <td style={{ paddingLeft: 40 }} colSpan={subSpan}>
                      <b>Fully buffed</b>
                      {stat === 'critRate' && buffed.critRateUncapped !== null && <span className="faint"> ({fmtNum(buffed.critRateUncapped, 1)}% before the 100% cap)</span>}
                    </td>
                    <td className="num"><b>{fmtFinal(stat, buffed.finals[stat])}</b></td>
                  </tr>
                  {team && team.used.some((o) => o.buff.stat === stat) && (
                    <>
                      {team.used.filter((o) => o.buff.stat === stat).map((o) => (
                        <tr key={o.buff.id} className="stat-row-sub" data-testid={`ledger-team-${o.buff.id}`} title={o.buff.quote}>
                          <td style={{ paddingLeft: 40 }} colSpan={subSpan}>
                            {gd.characterById[o.buff.characterId]?.name ?? o.buff.characterId} ({teamBuffSourceText(o.buff)}, team buff you ticked): +{o.buff.value}% {FINAL_LABEL[stat]} <span className="faint">- {o.buff.condition}</span>
                          </td>
                          <td className="num">+{fmtNum(o.buff.value, 1)}</td>
                        </tr>
                      ))}
                      <tr className="stat-row-sub" data-testid={`ledger-with-team-${stat}`}>
                        <td style={{ paddingLeft: 40 }} colSpan={subSpan}>
                          <b>With the ticked team buffs</b> <span className="faint">(display only; scores do not count them)</span>
                        </td>
                        <td className="num"><b>{fmtFinal(stat, stat === 'critRate' ? Math.min(100, buffed.finals.critRate + team.critRate) : buffed.finals.critDmg + team.critDmg)}</b></td>
                      </tr>
                    </>
                  )}
                </>
              )}
            </ReactFragment>
          );
        })}
      </tbody>
    </table>
    {!advanced && (
      <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setMoreCols(!moreCols)} title="Fully buffed (every combat-only bonus on) and From gear (what the fragments add)" data-testid="stats-more-cols">
        {moreCols ? 'Fewer columns' : 'More columns'}
      </button>
    )}
    </>
  );
}

export function SetsSummary(props: { sets: SetSummary }) {
  const gd = useApp((s) => s.gd);
  if (props.sets.active.length === 0 && props.sets.incomplete.length === 0) return <p className="muted small">No set effects active.</p>;
  return (
    <div className="stack tight" data-testid="sets-summary">
      {props.sets.active.map((a) => (
        <div key={a.setId} className="stack tight" style={{ gap: 2 }}>
          <div className="row">
            <SetBadge setId={a.setId} />
            <span className="badge ok">{a.pieces}-piece active{a.multiplicity > 1 ? ` ×${a.multiplicity}` : ''}</span>
          </div>
          {a.effects.map((e, i) => (
            <div key={i} className="small muted" style={{ paddingLeft: 26 }}>
              {e.kind === 'stat' ? (
                <>
                  Always on: +{e.value}% {gd.statById[e.stat].label.replace('%', '')}
                </>
              ) : (
                <>
                  Combat only: {e.kind === 'conditionalStat' ? `+${e.value}% ${gd.statById[e.stat].label}` : `+${e.value}% damage`} - {e.condition}{' '}
                  <InfoTip>Not shown on the character screen. The damage estimate counts it as often as you set it to be active in the Optimizer.</InfoTip>
                </>
              )}
            </div>
          ))}
        </div>
      ))}
      {props.sets.incomplete.map((s) => (
        <div key={s.setId} className="row small">
          <SetBadge setId={s.setId} />
          <span className="badge warn">
            {s.equipped}/{s.needed} pieces
          </span>
          <span className="tiny faint" style={{ whiteSpace: 'pre-line' }}>not active: {gd.setById[s.setId]?.effectText}</span>
        </div>
      ))}
    </div>
  );
}
