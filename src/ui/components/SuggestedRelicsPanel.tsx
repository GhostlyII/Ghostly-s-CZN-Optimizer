import { Info } from 'lucide-react';
import { useMemo, useState } from 'react';
import { advisorCharacter, adviseRelics, buildRoleOf, pickHasEstimate, relicPoolLabel, resolveRelicChaos, whenPhrase, type RelicVerdict } from '../../domain/relics/advisor';
import { advisorBuildFor, advisorEpiphaniesFor } from '../../domain/relics/advisorBuild';
import { cardLabel } from '../../domain/relics/kit';
import { damagingFocusCards } from '../../domain/relics/saveDataFocus';
import { RARITY_LABEL, SLOT_LABEL, chaosWorldName } from '../../domain/relics/relics';
import { useApp } from '../../state/store';
import { useRelicChaos, useRelicCountWeakness } from '../relicChaos';
import { RelicChaosSelect } from './RelicChaosSelect';
import { RelicTile } from './RelicTile';
import { BisBadge, FIT_BADGE, FIT_LABEL, RelicPopover, SourceBadge } from './RelicPopover';
import { RelicWeaknessSwitch } from './RelicWeaknessSwitch';
import { Popover } from './common';
import '../styles/laneA.css';
import '../styles/suggestedRelics.css';

/**
 * Suggested relics (layout round 2026-12-03; replaces the RelicAdvisor bar on the Optimizer and the character page): the three slot cards in the
 * Save Data look, the shared Chaos world choice in the header, and a disclosure with the reasons and alternatives.
 * Display only (the owner: no "Use this"): no score, grade or optimizer result uses it. Rules: vault note "CZN - Relic Advisor Rules Proposal".
 */
export function SuggestedRelicsPanel(props: { characterId: string; testId?: string; compact?: boolean }) {
  // Keyed by character: the "another combatant already has it" ticks belong to one character (the Optimizer does not remount on a switch).
  return <PanelBody key={props.characterId} characterId={props.characterId} testId={props.testId ?? 'relic-advisor'} compact={props.compact ?? false} />;
}

function PanelBody({ characterId, testId, compact }: { characterId: string; testId: string; compact: boolean }) {
  const gd = useApp((s) => s.gd);
  const validStats = gd.gameTables?.growthGuide?.[characterId]?.validSubstats ?? null;
  const role = useApp((s) => buildRoleOf(s.gd, s.account, characterId));
  const build = useApp((s) => advisorBuildFor(s.gd, s.account, characterId));
  const countWeakness = useRelicCountWeakness();
  const epiphanies = useApp((s) => advisorEpiphaniesFor(s.account, characterId));
  const who = useMemo(() => advisorCharacter(characterId, validStats, role, build, countWeakness, epiphanies), [characterId, validStats, role, build, countWeakness, epiphanies]);
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const chaos = useRelicChaos();
  const slots = useMemo(() => (who ? adviseRelics(who, { taken, chaos }) : []), [who, taken, chaos]);
  const toggle = (id: string) => setTaken((t) => (t.has(id) ? new Set([...t].filter((x) => x !== id)) : new Set([...t, id])));
  const panelClass = compact ? 'card sugg-panel sugg-compact' : 'card sugg-panel';

  const head = (
    <div className="card-head sugg-head">
      <h2>Suggested relics</h2>
      {who && !compact && <span className="small muted">for {who.name}</span>}
      {who && (
        <div className="row wrap sugg-info">
          <span className="tiny faint">Not part of your build</span>
          <Popover
            label={<><Info size={13} aria-hidden="true" /> How these are picked</>}
            className="btn ghost sm"
            testId="relic-advisor-how"
            panelTestId="relic-advisor-why"
            panelStyle={{ maxWidth: 'min(360px, calc(100vw - 24px))' }}
            focusPanel
          >
            <div className="small sugg-why">
              <p>Only chosen relics can affect the combat score. Suggestions use General relics and relics from the selected world. Sortie relics apply in Sortie only.</p>
              <p><b>Fits if met</b> means the relic helps when its condition is met. Open the relic to see the condition and any estimated gain.</p>
              <p data-testid="relic-advisor-role">
                {who.role === 'support'
                  ? `${who.roleSource === 'build' ? 'This build is a support (its build recommendation)' : 'This looks like a support'}. Support: team damage first, counted on the characters ${who.name} is most often teamed with, then team AP and draw, then team survival, then ${who.name}'s own Shield and Heal. Each relic counts at its full size when ${who.name}'s own cards trigger it or it is always on, at half when teammates or the fight must trigger it, and not at all when ${who.name} doesn't innately trigger it (unless a divine epiphany adds it). A newer world's relic wins when two are about equal.`
                  : `${who.roleSource === 'build' ? 'This build deals damage (its build recommendation)' : 'This looks like a damage dealer'}: picks favor estimated damage for the wearer.`}
              </p>
              <p data-testid="relic-advisor-consistency">
                {who.role === 'support'
                  ? `Picks favor consistency over potential: a relic that works every fight is chosen over one that needs a condition, and one ${who.name} doesn't innately trigger is not suggested (a divine epiphany could add it).`
                  : 'Picks favor consistency over potential: a relic that works every fight is chosen over one with a bigger effect that needs a condition. Conditional relics that could beat the pick appear as Fits if met.'}
              </p>
              {who.role !== 'support' && damagingFocusCards(who.id).length > 0 && (
                <p data-testid="relic-advisor-focus">{`Estimates use the game's Save Data cards for ${who.name} (${damagingFocusCards(who.id).map((c) => cardLabel(c)).join(', ')}).`}</p>
              )}
              {slots[0]?.world && (
                <p data-testid="relic-advisor-world">
                  With All Chaos worlds, the one world that suits {who.name} best is used. These picks come from {chaosWorldName(slots[0].world)} and General.
                </p>
              )}
            </div>
          </Popover>
        </div>
      )}
      <span className="sugg-head-select">
        <RelicChaosSelect testId="relic-advisor-chaos" />
      </span>
    </div>
  );

  if (!who) {
    const ch = characterId ? gd.characterById[characterId] : undefined;
    return (
      <div className={panelClass} data-testid={testId}>
        {head}
        <p className="small muted" style={{ margin: 0 }} data-testid="suggested-relics-empty">
          {ch ? `No relic suggestions for ${ch.name} yet: the game data has no card kit for this character.` : 'Choose a character to see suggested relics.'}
        </p>
      </div>
    );
  }

  const pool = relicPoolLabel(chaos);
  return (
    <div className={panelClass} data-testid={testId}>
      {head}
      {!compact && <p className="small muted sugg-lead" data-testid="relic-advisor-hint">
        Click a relic for its effects and why it fits.
      </p>}
      <ul className="sd-slots rtile-slots" data-testid="suggested-relics-slots">
        {slots.map((s) => {
          const noStack = [s.pick, ...s.held].filter((v): v is RelicVerdict => !!v && v.noStack).filter((v, i, a) => a.findIndex((x) => x.item.id === v.item.id) === i);
          const extras = !!s.pick || noStack.length > 0 || s.alternatives.length > 0 || s.situational.length > 0;
          return (
            <li key={s.slot} className="sd-slot sugg-slot" data-testid={`advisor-slot-${s.slot}`}>
              {!s.pick && <span className="tiny muted sd-slot-label">{SLOT_LABEL[s.slot]}</span>}
              {s.pick ? (
                <div className="sugg-pick" data-testid={`advisor-pick-${s.slot}`}>
                  <RelicTile
                    item={s.pick.item}
                    world={resolveRelicChaos(chaos)}
                    effects="hidden"
                    wrapFace={(face) => (
                      <RelicPopover
                        verdict={s.pick!}
                        bis
                        chaos={chaos}
                        characterName={who.name}
                        className="rtile-facebtn"
                        title={s.pick!.fallback ? 'Click for its effects and why it was chosen' : 'Click for its effects and why it fits'}
                        testId={`advisor-pick-open-${s.slot}`}
                        trigger={face}
                      />
                    )}
                    badges={
                      <>
                        {s.pick.fallback ? (
                          <span className="badge" title={s.pick.fallbackNote} data-testid="fallback-chip">{s.pick.fallbackChip}</span>
                        ) : (
                          <BisBadge testId={`advisor-fit-${s.slot}`} />
                        )}
                        {s.pick.noStack && <span className="badge warn" title="The game marks this effect as not stacking">Does not stack</span>}
                      </>
                    }
                  />
                </div>
              ) : (
                <div className="sugg-none" data-testid={`advisor-none-${s.slot}`}>
                  <span className="small"><b>No good fit</b>{' '}<span className="muted">in {pool}</span></span>
                  <span className="small muted">No relic in this slot fits {who.name} in this world.</span>
                </div>
              )}
              {extras && (
                <details className="sugg-slot-choices" data-testid={`advisor-slot-choices-${s.slot}`}>
                  <summary className="small" aria-label={`${SLOT_LABEL[s.slot]} choices and conditions`}>Choices and conditions</summary>
                  <div className="sugg-slot-why" data-testid={`advisor-slot-why-${s.slot}`}>
                    {s.pick && (
                      <div className="row wrap" style={{ gap: 4 }} data-testid={`advisor-pick-badges-${s.slot}`}>
                        <span className="badge">{RARITY_LABEL[s.pick.item.rarity]}</span>
                        <SourceBadge item={s.pick.item} world={resolveRelicChaos(chaos)} />
                      </div>
                    )}
                    {s.pick?.fallbackNote && (
                      <div className="small muted" data-testid={`advisor-fallback-${s.slot}`}>
                        {s.pick.fallbackNote}
                      </div>
                    )}
                    {noStack.length > 0 && (
                      <div className="small">
                        {noStack.map((v) => (
                          <label key={v.item.id} className="row" style={{ gap: 6 }}>
                            <input type="checkbox" checked={taken.has(v.item.id)} onChange={() => toggle(v.item.id)} data-testid={`advisor-taken-${v.item.id}`} />
                            Another combatant already has {v.item.name} (it does not stack, so use an alternative)
                          </label>
                        ))}
                      </div>
                    )}
                    {s.alternatives.length > 0 && (
                      <div data-testid={`advisor-alternatives-${s.slot}`}>
                        <b className="small">Alternatives ({s.alternatives.length})</b>
                        <div className="stack tight" style={{ marginTop: 6 }}>
                          {s.alternatives.map((a) => (
                            <div key={a.item.id} data-testid="advisor-alternative" className="sugg-choice">
                              <RelicTile
                                item={a.item}
                                world={resolveRelicChaos(chaos)}
                                effects="hidden"
                                wrapFace={(face) => (
                                  <RelicPopover
                                    verdict={a}
                                    chaos={chaos}
                                    characterName={who.name}
                                    className="rtile-facebtn"
                                    title={a.fallback ? 'Click for its effects and why it was chosen' : 'Click for its effects and why it fits'}
                                    trigger={face}
                                  />
                                )}
                                badges={a.fallback ? <span className="badge">{a.fallbackChip}</span> : <span className={`badge ${FIT_BADGE[a.fit]}`}>{FIT_LABEL[a.fit]}</span>}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {s.situational.length > 0 && (
                      <div data-testid={`advisor-situational-${s.slot}`}>
                        <b className="small">{pickHasEstimate(s.pick) ? 'Better in some fights' : 'In some fights'} ({s.situational.length})</b>
                        <div className="stack tight" style={{ marginTop: 6 }}>
                          {s.situational.map((a) => (
                            <div key={a.item.id} data-testid="advisor-situational-row" className="stack tight">
                              <RelicTile
                                item={a.item}
                                world={resolveRelicChaos(chaos)}
                                effects="hidden"
                                wrapFace={(face) => (
                                  <RelicPopover
                                    verdict={a}
                                    chaos={chaos}
                                    characterName={who.name}
                                    className="rtile-facebtn"
                                    title="Click for its effects and when it fits"
                                    trigger={face}
                                  />
                                )}
                                badges={<span className={`badge ${FIT_BADGE[a.fit]}`}>{FIT_LABEL[a.fit]}</span>}
                              />
                              {a.ifCompare && (
                                <div className="small muted" data-testid="advisor-situational-line">
                                  {whenPhrase(a.conditions ?? []).replace(/^./, (ch) => ch.toUpperCase())}: about +{a.ifCompare.ifGain.toFixed(1)}% damage{a.ifCompare.pickName && a.ifCompare.pickGain !== null ? ` vs ${a.ifCompare.pickName} about +${a.ifCompare.pickGain.toFixed(1)}%` : ''}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      {slots.every((s) => !s.pick) && (
        <p className="small muted sugg-lead" data-testid="suggested-relics-none">
          Nothing in {pool} fits {who.name}. Try another Chaos world in the list above.
        </p>
      )}
      <div className="row wrap sugg-actions">
        <RelicWeaknessSwitch testId="relic-weakness" />
      </div>
    </div>
  );
}
