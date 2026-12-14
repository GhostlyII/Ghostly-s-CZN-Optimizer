import { matches } from '../keybinds';
import { OptimizerStart } from '../components/OptimizerPicker';
import { TeamQueueBar } from '../components/TeamQueueBar';
import { PlayStylePicker } from '../components/PlayStylePicker';
import { activePlayStyle, kindForStyleGoal, playStyleNote, styledProfile, withPlayStyle } from '../../domain/playStyles';
import { pushRecent, readRecents } from '../../domain/optimizer/pickerInfo';
import { dataDatesText } from '../../domain/gameData/dataDates';
import { uncountedSets, type UncountedSet } from '../../domain/calc/uncounted';
import { equivalentBuilds } from '../../domain/calc/variants';
import { modelCoverageNotes, saveDataNotes } from '../../domain/calc/modelCoverage';
import { presetGroup, presetLabel } from '../../domain/buildPresets';
import { ChevronDown, ChevronRight, Copy, Eraser, Play, Plus, Repeat, RotateCcw, Search, Square, Trash2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { checkConstraints, makeEvaluator, weightedBasis, type ObjectiveConfig } from '../../domain/calc/objectives';
import { planCopySettings, settingsSummary } from '../../domain/optimizer/copySettings';
import { diagnosticGoals, startGoalDiagnostic, type DiagnosticSearch, type GoalRow } from '../../domain/optimizer/goalDiagnostic';
import { searchRunLine, searchTimeLeftText } from '../../domain/optimizer/runSummary';
import { searchInputsKey, searchRunKey } from '../searchInputs';
import { useStatView, setStatView } from '../statView';
import { hasManualPartnerStats, withPartnerChoice } from '../../domain/calc/partners';
import { computeBuildStats, prepareCharacter, type PreparedCharacter } from '../../domain/calc/stats';
import { relicCfgOf, RELIC_LINE_STAT_LABEL } from '../../domain/relics/relicCombat';
import { countSets, multiplicityFor, uptimeKey } from '../../domain/calc/sets';
import { TEAM_BUFF_STAT_LABEL, TEAM_BUFFS, teamBuffOptions, teamBuffSourceText, teamBuffStatusText } from '../../domain/calc/teamBuffs';
import { useTeamBuffSelection } from '../../state/teamBuffSelection';
import { newId } from '../../domain/io/importer';
import { optimizerClient, type RunningSearch } from '../../domain/optimizer/client';
import { autoThreads } from '../../domain/optimizer/parallel';
import { buildCandidatePool, buildSearchRequest, defaultOptimizerConfig, goalBasis, setOptionFromProfile, takeFromOf, type ConstraintEntry, type OptimizerConfig, type TakeFrom } from '../../domain/optimizer/prepare';
import { accountBuildRanks, recommendationConfig, selectedPreset, switchPresetConfig } from '../../domain/calc/accountRanks';
import { accountPriority } from '../../domain/calc/priority';
import { scorableSetEffects } from '../../domain/optimizer/combatEligible';
import { explainSetRequirement, optionLabel, optionSlots } from '../../domain/optimizer/setRules';
import type { CandidateItem, SearchProgress, SetOptionRequirement, SetRequirement } from '../../domain/optimizer/types';
import type { GameData } from '../../domain/gameData';
import { FINAL_STAT_IDS, RARITY_IDS, SLOT_IDS, type BuildProfile, type FinalStatId, type Fragment, type ObjectiveKind, type SetEffect, type StatId } from '../../domain/types';
import { useApp } from '../../state/store';
import { LAST_RUN_RESULTS, useResults, type StoredRun } from '../../state/results';
import { useUi } from '../../state/ui';
import { applyCopiedSettings } from '../copySettingsUndo';
import { Avatar, Callout, Empty, InfoTip, Modal, NumberInput, PartnerAvatar, Seg, SetBadge, Toggle } from '../components/common';
import { SearchSelect } from '../components/SearchSelect';
import { resetAllBuilds } from '../resetBuilds';
import { FINAL_IS_PCT, FINAL_LABEL, fmtFinal, fmtScore, plural } from '../format';
import { useBuild, useCharState, useObjective, useOptimizerConfig, usePrepared, useProfiles, useRatingContext } from '../hooks';
import { resultRows, hasHitNumbers } from '../../domain/optimizer/resultRows';
import { DEFAULT_SORT, ResultsGrid, nextSort, resultColumns, sortedRows, type GridSort } from '../components/ResultsGrid';
import { SelectedBuild } from '../components/SelectedBuild';
import { BuildDetails } from '../components/BuildDetails';
import { critChanceCounts } from '../../domain/calc/scoreExplain';
export { EquipDialog } from '../components/BuildDialogs';
import { SaveDataCard } from '../components/SaveDataCard';
import { SuggestedRelicsPanel } from '../components/SuggestedRelicsPanel';
import { FoldRow } from '../components/FoldRow';
import { CharacterStrip } from '../components/CharacterStrip';
import { shortGoalNote } from '../goalNote';
import { useAdvanced } from '../advanced';

export function OptimizerPage({ navigation }: { navigation?: ReactNode } = {}) {
  const gd = useApp((s) => s.gd);
  const uiChar = useUi((s) => s.characterId);
  const go = useUi((s) => s.go);
  // "Choose a character…" shows the portrait picker here instead of the last character.
  const [picking, setPicking] = useState(false);
  // The picker shows unless a character was chosen (here, from the character page, or from a team).
  const characterId = picking ? null : uiChar && gd.characterById[uiChar] ? uiChar : null;
  const pick = (id: string) => {
    setPicking(false);
    go('optimizer', { characterId: id });
  };
  // OP4: the dropdown is a Recents menu; any character opened here is remembered (on this PC only).
  const [recents, setRecents] = useState<string[]>(() => readRecents());
  useEffect(() => {
    if (characterId) setRecents(pushRecent(characterId));
  }, [characterId]);
  const hasOwned = useApp((s) => Object.values(s.account.characters).some((c) => c.owned));
  const hasFragments = useApp((s) => s.account.inventory.length > 0);
  // Sticky offsets (pinned build, compare bar, Details jump) sit below whatever is stuck at the top of the page scroller:
  // the route row (Optimizer | Compare builds) and the character strip, each only while it is position: sticky (narrow layout).
  // --route-h is their summed measured height (0 in the wide layout, where .opt-main scrolls on its own).
  const pageRef = useRef<HTMLDivElement>(null);
  const hasCompare = useUi((s) => !!s.compare);
  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const els = [page.querySelector<HTMLElement>('.section-nav[data-testid^="tabs-"]'), page.querySelector<HTMLElement>('.cstrip')].filter((e): e is HTMLElement => !!e);
    const set = () => {
      const h = els.reduce((sum, e) => sum + (getComputedStyle(e).position === 'sticky' ? Math.ceil(e.getBoundingClientRect().height) : 0), 0);
      page.style.setProperty('--route-h', `${h}px`);
    };
    set();
    window.addEventListener('resize', set);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(set);
    els.forEach((e) => ro?.observe(e));
    return () => { ro?.disconnect(); window.removeEventListener('resize', set); };
  }, [hasOwned, hasFragments, characterId, hasCompare]);
  if (!hasOwned && !hasFragments) return <div className="page" data-testid="page-optimizer"><h1>Optimizer</h1>{navigation}<Empty title={!hasOwned ? 'No owned characters yet' : 'No fragments yet'} actions={<button className="btn primary" onClick={() => go('import')}>Import / Sync from game</button>}>Import your account or sync from game to bring in your roster and fragments. You can also add fragments in Inventory and mark characters owned on Characters.</Empty></div>;
  return (
    <div ref={pageRef} className="page opt-page" data-testid="page-optimizer">
      <div className="page-head">
        <div>
          <h1>Optimizer</h1>
          <p>Find builds from your Memory Fragments for one character, using your chosen goal and requirements.</p>
        </div>
        {characterId && (
          <div className="actions">
            <SearchSelect
              ariaLabel="Character"
              testId="opt-character"
              chevron
              placeholder="Choose a character…"
              value={characterId ?? ''}
              onChange={(v) => (v ? pick(v) : setPicking(true))}
              options={[
                { value: '', label: 'Choose a character…' },
                // Recent characters are listed first in their own group (they also appear under All characters, so the list keeps two rows for them).
                ...recents.filter((id) => gd.characterById[id]).map((id) => ({ value: id, label: gd.characterById[id].name, group: 'Recent' })),
                ...gd.characters.map((c) => ({ value: c.id, label: c.name, group: 'All characters' })),
              ]}
            />
          </div>
        )}
      </div>
      {navigation}
      {characterId && <CharacterStrip characterId={characterId} onSelect={pick} />}
      {characterId && <TeamQueueBar characterId={characterId} onOpen={pick} />}
      {characterId ? <OptimizerView key={characterId} characterId={characterId} /> : <OptimizerStart onPick={pick} />}
    </div>
  );
}

/** "Alternative: Sproot - DoT focused - Sproot" read twice; the source is added only when the label does not name it already (5.0.135). */
export function withSource(label: string, source: string | undefined): string {
  return !source || label.toLowerCase().includes(source.toLowerCase()) ? label : `${label} - ${source}`;
}

/** True while the control column is the narrow bottom bar (window width up to 1099px, see laneA.css). */
function useNarrowBar(): boolean {
  const query = '(max-width: 1099px)';
  const [narrow, setNarrow] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

function Section(props: { title: ReactNode; children: ReactNode; open?: boolean; hint?: ReactNode; notice?: ReactNode; onReset?(): void; forceOpen?: boolean }) {
  const [open, setOpen] = useState(props.open ?? true);
  // A warning inside opens the section whenever it appears (also after a later settings change).
  useEffect(() => {
    if (props.forceOpen) setOpen(true);
  }, [props.forceOpen]);
  return (
    <div className="card tight opt-panel">
      <div className="row opt-panel-head" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <b className="opt-panel-title" role="button" tabIndex={0} aria-expanded={open} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(!open); } }}>{props.title}</b>
        {props.hint && <span className="small muted" style={{ marginLeft: 'auto' }}>{props.hint}</span>}
        {props.onReset && (
          <button
            className="btn ghost sm"
            style={{ marginLeft: props.hint ? 4 : 'auto' }}
            title="Put this section back to the build type's defaults"
            onClick={(e) => {
              e.stopPropagation();
              props.onReset!();
            }}
          >
            <RotateCcw size={12} /> Reset
          </button>
        )}
      </div>
      {props.notice}
      {open && <div className="stack" style={{ marginTop: 12 }}>{props.children}</div>}
    </div>
  );
}

/** "Not counted in scores: Starlight 4pc, Dreams 2pc. Their effects need a condition this character's deck does not use in the model; the pieces still count for set requirements." */
function uncountedSentence(sets: UncountedSet[]): string {
  const names = sets.map((s) => `${s.name} ${s.pieces}pc`).join(', ');
  return `Not counted in scores: ${names}. ${sets.length === 1 ? 'Its effect needs' : 'Their effects need'} a condition this character's deck does not use in the model (the pieces still count for the set requirement).`;
}

function effectText(e: Exclude<SetEffect, { kind: 'stat' }>): string {
  if (e.kind === 'conditionalStat') return `+${e.value}% ${FINAL_LABEL[e.stat as FinalStatId] ?? e.stat}${e.appliesTo === 'dot' ? ' on DoT damage' : ''}`;
  return `+${e.value}% damage${e.appliesTo === 'extraAttack' ? ' to Extra Attacks' : e.appliesTo === 'dot' ? ' to DoT' : ''}`;
}

/**
 * Switches for combat-only bonuses (set effects and the partner's passive): each counts in scores at
 * how often it applies; off = not counted. Shows the partner, sets the requirement names and sets the
 * character wears; "Show all sets" lists the rest.
 */
/**
 * "Team buffs that would help" (display only, default none ticked). Lists the Crit Chance / Crit DMG buffs other combatants give
 * this character, read from the game's own Ego and Potential texts, with what each needs (Ego level you do not have yet, not in
 * the collection, Potential 7 off). Ticked, available ones appear as their own line in the stats ledger (expand Crit Chance or Crit
 * DMG in "Stats vs. current build"); scores, grades and the search never count them.
 */
function TeamBuffsSection(props: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const roster = useApp((s) => s.account.characters);
  const selected = useTeamBuffSelection((s) => s.selected);
  const toggle = useTeamBuffSelection((s) => s.toggle);
  const clear = useTeamBuffSelection((s) => s.clear);
  const receiver = gd.characterById[props.characterId];
  const options = useMemo(() => teamBuffOptions({ characterId: props.characterId, attribute: receiver.attribute }, roster), [props.characterId, receiver.attribute, roster]);
  const own = TEAM_BUFFS.filter((b) => b.characterId === props.characterId && b.counted === 'listOnly');
  const ticked = options.filter((o) => o.status.kind === 'available' && selected.includes(o.buff.id)).length;
  return (
    <Section title="Team buffs" hint={`${ticked} ticked · display only`} open={false} onReset={clear}>
      <p className="small muted" style={{ margin: 0 }}>
        Preview Crit Chance and Crit DMG buffs that teammates can give {receiver.name}. Tick a buff, then open Crit Chance or Crit DMG in Stats vs. current build to see it. Preview only: these buffs don't change the search, scores or grades. Damage Amount buffs aren't listed here.
      </p>
      {options.length === 0 && <span className="small faint">No team buff in the game data reaches this character's attribute.</span>}
      <div className="opt-buff-grid">
      {options.map(({ buff, status }) => (
        <div key={buff.id} className="stack tight" data-testid="team-buff">
          <div className="row small" style={{ gap: 4, flexWrap: 'wrap' }}>
            <input type="checkbox" checked={selected.includes(buff.id) && status.kind === 'available'} disabled={status.kind !== 'available'} aria-label={`Count ${gd.characterById[buff.characterId]?.name} ${teamBuffSourceText(buff)}`} onChange={() => toggle(buff.id)} />
            <b>{gd.characterById[buff.characterId]?.name ?? buff.characterId} ({teamBuffSourceText(buff)})</b>
            <span className="grow" style={{ minWidth: 120 }}>+{buff.value}% {TEAM_BUFF_STAT_LABEL[buff.stat]}{buff.to === 'attribute' ? ` to ${buff.attribute} combatants` : ' to allies'}</span>
            {status.kind !== 'available' && <span className="badge warn" data-testid="team-buff-status">{teamBuffStatusText(status)}</span>}
          </div>
          <div className="tiny faint" style={{ paddingLeft: 26 }}>{buff.condition} <span title={buff.quote}>Game text: "{buff.quote}"</span></div>
        </div>
      ))}
      </div>
      {own.length > 0 && (
        <div className="stack tight">
          <span className="small muted">{receiver.name}'s own conditional stat effects (listed, not counted):</span>
          {own.map((b) => (
            <div key={b.id} className="tiny faint" style={{ paddingLeft: 12 }}>{teamBuffSourceText(b)}: +{b.value}% {TEAM_BUFF_STAT_LABEL[b.stat]}. {b.condition}</div>
          ))}
        </div>
      )}
    </Section>
  );
}

function CombatBonusesSection(props: { characterId: string; candidates: Pick<CandidateItem, 'slot' | 'setId'>[]; cfg: OptimizerConfig; defaults(): OptimizerConfig; prepared: PreparedCharacter; onChange(uptimes: Record<string, number>): void; onObjective(o: Partial<ObjectiveConfig>): void }) {
  const gd = useApp((s) => s.gd);
  const obj = props.cfg.objective;
  const uptimeOf = (r: { key: string; fallback: number }) => obj.uptimes[r.key] ?? r.fallback;
  // Which effects are listed is decided from the defaults, not the live share, so unticking a listed effect does not move it away.
  const defaultUptimes = props.defaults().objective.uptimes;
  const notCounted = uncountedSets(gd, props.cfg, props.characterId);
  // The Details "Now" comparison scores the worn build with these shares, so a set worn as an active set effect is listed too.
  const wornFrags = useBuild(props.characterId).frags;
  const wornActive = Object.entries(countSets(wornFrags)).filter(([id, n]) => { const d = gd.setById[id]; return !!d && multiplicityFor(n, d.pieces, 'once') > 0; }).map(([id]) => id);
  // Round 1.0 C3 (#424): list only the set effects this run can score (a share, enough pool slots, allowed by the set rules); see combatEligible.ts.
  const listed = scorableSetEffects({ sets: gd.sets, requirement: props.cfg.setRequirement, candidates: props.candidates, uptimes: obj.uptimes, defaultUptimes, alwaysList: new Set([...notCounted.map((u) => u.setId), ...wornActive]) });
  const shown = [
    ...props.prepared.combatBonuses.map((b) => ({ key: b.key, title: `${b.partnerName} (partner)`, effect: `+${Math.round(b.value * 10) / 10}% ${FINAL_LABEL[b.stat]}${b.known ? '' : ' (estimate: the bonus from a lower Ego Manifestation is used)'}`, condition: b.condition, fallback: b.defaultUptime })),
    ...gd.sets.flatMap((s) =>
      s.effects.flatMap((e, i) => (e.kind === 'stat' || !listed.has(uptimeKey(s.id, i)) ? [] : [{ key: uptimeKey(s.id, i), title: `${s.name} ${s.pieces}pc`, effect: effectText(e), condition: e.condition, fallback: e.defaultUptime }])),
    ),
  ];
  const set = (key: string, v: number) => props.onChange({ ...obj.uptimes, [key]: Math.max(0, Math.min(1, v)) });
  const elem = `${gd.characterById[props.characterId].attribute}Dmg` as FinalStatId;
  // 5.0.141: the chosen relics' in-combat lines (relicCombat.ts), already resolved with the settings above (PreparedCharacter.relicLines).
  const relicLines = props.prepared.relicLines ?? [];
  const setLine = (key: string, patch: { on?: boolean; stacks?: number }) => props.onObjective({ relicLines: { ...(obj.relicLines ?? {}), [key]: { ...(obj.relicLines?.[key] ?? {}), ...patch } } });
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const counted = shown.filter((r) => uptimeOf(r) > 0).length + relicLines.filter((l) => l.counted).length;
  const renderRow = (r: (typeof shown)[number]) => {
    const u = uptimeOf(r);
    return (
      <div key={r.key} className="stack tight" data-testid="combat-bonus">
        <div className="row small" style={{ gap: 6 }}>
          <input
            type="checkbox"
            checked={u > 0}
            aria-label={`Count ${r.title}`}
            onChange={(e) => {
              const d = props.defaults().objective.uptimes[r.key] ?? r.fallback;
              set(r.key, e.target.checked ? (d > 0 ? d : 0.5) : 0);
            }}
          />
          <b className="ellipsis" style={{ maxWidth: 170 }} title={r.title}>{r.title}</b>
          <span className="grow ellipsis">{r.effect}</span>
          {u > 0 && <span className="num" style={{ width: 36, textAlign: 'right' }}>{Math.round(u * 100)}%</span>}
        </div>
        <span className="tiny faint" style={{ paddingLeft: 22 }}>{r.condition}</span>
        {u > 0 && <input type="range" style={{ marginLeft: 22 }} min={0.05} max={1} step={0.05} value={u} onChange={(e) => set(r.key, Number(e.target.value))} aria-label={`How often ${r.title} applies`} />}
      </div>
    );
  };
  return (
    // Calmer Optimizer (5.0.135): folded by default with its "N counted" summary; it opens by itself when a worn or required set is not counted, so that warning is never hidden.
    <Section
      title="Combat-only bonuses"
      open={notCounted.length > 0}
      forceOpen={notCounted.length > 0}
      hint={`${counted} counted${notCounted.length > 0 ? ' · check' : ''}`}
      onReset={() => props.onObjective({ uptimes: props.defaults().objective.uptimes, relicLines: undefined })}
    >
      <p className="small muted" style={{ margin: 0 }}>
        Bonuses that only apply in combat. Each counts at how often it applies.{' '}
        <InfoTip>
          These effects do not show on the character screen. Each one counts in the In combat score at the share you set; switch one off to ignore it. The percentages are assumptions you can change. Relics you chose (from Save Data or by hand) do count in the In combat score; suggested relics do not. Conditions, stack counts and card limits apply, so a relic line only counts when its condition is met for the cards it reaches.
          {obj.kind === 'weighted' && weightedBasis(obj) === 'guide' && ` With the build's stat order, damage bonuses count like ${FINAL_LABEL[elem]}${(obj.weights[elem] ?? 0) > 0 ? '' : ' (which has no weight now, so they add nothing)'}.`}
          {obj.kind === 'damage' && ' Damage (one hit) counts every effect that can be on in full; set one to 0% if it cannot be on for that hit.'}
          {(obj.kind === 'shield' || obj.kind === 'hp') && ' The Shield / Heal and Max HP goals do not use them.'}
        </InfoTip>
        {/* An estimate for a character without a read-off deck shows its own saved explanation (review 5.0.98 F4). */}
        {gd.characterFocus?.[props.characterId] && (
          <span data-testid="combat-focus-note">
            {gd.characterFocus[props.characterId].estimate
              ? ` Set defaults are the share of this character's damage each effect applies to: ${gd.characterFocus[props.characterId].estimate}`
              : " Set defaults are the typical share of this character's damage each effect applies to (sets this character does not use start at 0; Cursed Corpse depends on the team)."}
          </span>
        )}
      </p>
      {shown.length === 0 && <span className="small faint">None for the current partner and sets.</span>}
      {shown.map(renderRow)}
      {relicLines.length > 0 && (
        <div className="stack tight" data-testid="relic-lines">
          <b className="small">Relics</b>
          <span className="tiny faint">These bonuses come from your selected relics (Save Data or chosen by hand). If a bonus only works on certain cards, the estimate counts it in proportion to how many of {gd.characterById[props.characterId].name}'s main cards it affects.</span>
          {relicLines.map((l) => (
            <div key={l.key} className="stack tight" data-testid={`relic-line-${l.kind}`}>
              <div className="row small" style={{ gap: 6 }}>
                {l.kind === 'condition' && (
                  <input type="checkbox" checked={l.on} disabled={!!l.never} aria-label={`Count ${l.relicName} ${l.effectText}`} onChange={(e) => setLine(l.key, { on: e.target.checked })} />
                )}
                <b className="ellipsis" style={{ maxWidth: 170 }} title={l.relicName}>{l.relicName}</b>
                <span className="grow">
                  {l.kind === 'stacks' ? (
                    <>
                      <button type="button" className="btn ghost sm" aria-label={`Fewer ${l.relicName} stacks`} disabled={l.stacks <= 0} onClick={() => setLine(l.key, { stacks: l.stacks - 1 })}>-</button>{' '}
                      <span className="num" data-testid="relic-line-count">{l.stacks} of {l.maxStacks}</span>{' '}
                      <button type="button" className="btn ghost sm" aria-label={`More ${l.relicName} stacks`} disabled={l.stacks >= (l.maxStacks ?? 0)} onClick={() => setLine(l.key, { stacks: l.stacks + 1 })}>+</button>{' '}
                      +{l.value}% x {l.stacks} = +{r1(l.value * l.stacks)}% {RELIC_LINE_STAT_LABEL[l.stat]}{l.cardsText ? ` on ${l.cardsText}` : ''}{l.share < 1 && l.share > 0 ? ` (counted at ${Math.round(l.share * 100)}%)` : ''}
                    </>
                  ) : (
                    <>{l.effectText}{l.cardsText ? ` on ${l.cardsText}` : ''}{l.qualifyText ? ` (${l.qualifyText})` : ''}</>
                  )}
                </span>
                {l.counted && <span className="num" style={{ textAlign: 'right' }}>+{r1(l.amount)}%</span>}
              </div>
              {l.never ? (
                <span className="tiny faint" style={{ paddingLeft: 22 }}>Not counted: {l.never}</span>
              ) : (
                <span className="tiny faint" style={{ paddingLeft: 22 }}>
                  {l.kind === 'stacks' ? `Default ${l.defaultStacks} (${l.stackNote}). ` : ''}
                  {l.kind === 'condition' ? (l.when ?? 'Needs a condition') : l.kind === 'cards' ? 'Always on; counted automatically.' : ''}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

/** Where the default damage mix comes from (shown under the sliders). */
export function focusNote(gd: GameData, characterId: string, profile: BuildProfile | null, chosenStyle?: string | null): string {
  const f = gd.characterFocus?.[characterId];
  // A play style that applies (built-in builds) explains the mix: its summary and Ego notes replace the character-focus note.
  const style = profile?.custom ? null : activePlayStyle(characterId, chosenStyle);
  if (style) return `Default: ${playStyleNote(style)} Press Reset above to go back to it.`;
  if (profile?.custom) return 'Default: the mix saved in your custom build type.';
  if (!f) return profile ? `Default: this app's estimate for "${profile.name}". ${profile.damageMix.why}` : 'Default: no estimate for this character.';
  const dot = f.dot > 0 ? ` DoT ${Math.round(f.dot * 100)}% = Agony ${Math.round(f.agony * 100)}% + Fracture/Scorched ${Math.round(f.fracture * 100)}%.` : '';
  if (f.estimate) return `Default: ${f.estimate}${dot} Press Reset above to go back to it.`;
  return `Default: the typical share of this character's damage of each type (the rest is direct card damage).${dot} Press Reset above to go back to it.`;
}

/** Searches that took longer than this are not re-run by themselves when settings change. */
const AUTO_UPDATE_MAX_MS = 3000;

const OBJECTIVES: { value: ObjectiveKind; label: string }[] = [
  { value: 'damage', label: 'Damage' },
  { value: 'weighted', label: 'Weighted stats' },
  { value: 'shield', label: 'Shield / Heal' },
  { value: 'hp', label: 'Max HP' },
];

/** A guide (Potential 7) goal: always checked Before combat (prepare.ts isGuideGoal is not exported; same test as searchRunKey). */
const isGuideEntry = (c: ConstraintEntry) => goalBasis(c, 'combat') === 'screen';
const hasBound = (c: ConstraintEntry) => c.min != null || c.max != null;

/** One row of the Stat goals table (layout round, beta-next). */
export interface GoalRowView {
  stat: FinalStatId;
  /** Index in constraints of the required (non-optional) entry the Min / Max boxes edit; -1 when the stat has none. */
  target: number;
  /** The row counts: a required entry for this stat is enabled and has a bound. Off rows show blank boxes. */
  on: boolean;
  /** Shown values (largest min / smallest max of the live required entries); null = blank. */
  min: number | null;
  max: number | null;
  /** An off target's saved values, shown faded as placeholders. */
  hintMin: number | null;
  hintMax: number | null;
  /** Indexes of this stat's optional (for S) entries: one chip each. */
  optional: number[];
}

export function goalRowsOf(constraints: ConstraintEntry[]): GoalRowView[] {
  return FINAL_STAT_IDS.map((stat) => {
    const idx = constraints.map((_, i) => i).filter((i) => constraints[i].stat === stat);
    const req = idx.filter((i) => !constraints[i].optional);
    const live = req.filter((i) => constraints[i].enabled && hasBound(constraints[i]));
    const pick = (list: number[]) => list.find((i) => isGuideEntry(constraints[i])) ?? list[0] ?? -1;
    const optional = idx.filter((i) => !!constraints[i].optional);
    if (live.length) {
      const mins = live.map((i) => constraints[i].min).filter((v): v is number => v != null);
      const maxs = live.map((i) => constraints[i].max).filter((v): v is number => v != null);
      return { stat, target: pick(live), on: true, min: mins.length ? Math.max(...mins) : null, max: maxs.length ? Math.min(...maxs) : null, hintMin: null, hintMax: null, optional };
    }
    const target = pick(req);
    const t = target >= 0 ? constraints[target] : undefined;
    return { stat, target, on: false, min: null, max: null, hintMin: t?.min ?? null, hintMax: t?.max ?? null, optional };
  });
}

/** The largest value a stat goal box accepts. Crit Chance cannot pass 100; the others are generous ceilings (no known game cap). */
export function goalLimit(stat: FinalStatId): number {
  if (stat === 'critRate') return 100;
  if (FINAL_IS_PCT[stat]) return 1000;
  if (stat === 'hp') return 99999;
  if (stat === 'egoRecovery') return 999;
  return 9999;
}

/** A stat goal value cleaned up when the box loses focus: no negatives, none above the stat's limit, whole numbers for flat stats and one decimal for percent stats. */
export function clampGoalValue(stat: FinalStatId, v: number, bound?: 'min' | 'max'): number {
  if (!Number.isFinite(v)) return 0;
  // Rounding only ever tightens a goal (a minimum rounds up, a maximum down), never loosens what was typed.
  const k = FINAL_IS_PCT[stat] ? 10 : 1;
  const scaled = v * k;
  const n = (bound === 'min' ? Math.ceil(scaled - 1e-9) : bound === 'max' ? Math.floor(scaled + 1e-9) : Math.round(scaled)) / k;
  return Math.max(0, Math.min(goalLimit(stat), n));
}

/**
 * Typing into one stat's Min or Max box. Creates the required goal when the stat has none, edits it otherwise (several merge into
 * one), and when both boxes end up blank puts the build type's default for that stat back switched off (or removes the goal when
 * there is none). Optional goals and other stats are never touched.
 */
export function setGoalBound(constraints: ConstraintEntry[], stat: FinalStatId, bound: 'min' | 'max', value: number | null, defaults: ConstraintEntry[]): ConstraintEntry[] {
  const row = goalRowsOf(constraints).find((r) => r.stat === stat)!;
  const min = bound === 'min' ? value : row.min;
  const max = bound === 'max' ? value : row.max;
  const bounds = { ...(min != null ? { min } : {}), ...(max != null ? { max } : {}) };
  if (row.target < 0) return min == null && max == null ? constraints : [...constraints, { stat, ...bounds, enabled: true }];
  const { min: _min, max: _max, ...base } = constraints[row.target];
  let next: ConstraintEntry | null;
  if (min != null || max != null) next = { ...base, ...bounds, enabled: true };
  else if (isGuideEntry(constraints[row.target])) {
    // A cleared guide (Potential 7) goal goes back to the build type's default, switched off, so it does not return on reload.
    const fits = (d: ConstraintEntry) => d.stat === stat && !d.optional && hasBound(d);
    const d = defaults.find((x) => fits(x) && x.note === base.note) ?? defaults.find(fits);
    next = d ? { ...d, enabled: false } : null;
  } else {
    // A cleared own goal never turns into a guide goal when typed again (review finding 1). When the build type has a guide goal for
    // this stat, the own goal stays switched off (so the guide goal is not re-added on reload); otherwise it is removed.
    const guideDefault = defaults.some((d) => d.stat === stat && !d.optional && hasBound(d));
    next = guideDefault ? { ...constraints[row.target], enabled: false } : null;
  }
  // Merge: other live required goals on this stat fold into the edited one; switched-off ones are kept (review finding 2).
  const live = (c: ConstraintEntry) => c.stat === stat && !c.optional && c.enabled && hasBound(c);
  return constraints.flatMap((c, i) => (i === row.target ? (next ? [next] : []) : live(c) ? [] : [c]));
}

function OptimizerView({ characterId }: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const advanced = useAdvanced();
  // Reset all builds moved from the page header into the folded Search section (5.0.135): a destructive button no longer sits next to the character menu.
  const anyEquipped = useApp((s) => s.account.loadouts.length > 0 || s.account.inventory.some((f) => f.equippedBy) || Object.values(s.account.characters).some((c) => c.partnerInstanceId));
  const ch = gd.characterById[characterId];
  const inventory = useApp((s) => s.account.inventory);
  const settings = useApp((s) => s.account.settings);
  const setOptimizerConfig = useApp((s) => s.setOptimizerConfig);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const charState = useCharState(characterId);
  const profiles = useProfiles(characterId);
  const saved = useOptimizerConfig(characterId);
  const toast = useUi((s) => s.toast);
  const go = useUi((s) => s.go);
  const [cfg, setCfgState] = useState<OptimizerConfig>(saved);
  const setCfg = (next: OptimizerConfig) => {
    setCfgState(next);
    setOptimizerConfig(characterId, next);
  };
  const playStyleId = useApp((s) => s.account.characters[characterId]?.playStyle);
  const profile = styledProfile(profiles.find((p) => p.id === cfg.profileId) ?? null, characterId, playStyleId);
  const uncounted = useMemo(() => uncountedSets(gd, cfg, characterId), [gd, cfg, characterId]);
  const sameModel = useMemo(() => equivalentBuilds(gd, characterId, profiles, settings), [gd, characterId, profiles, settings]);
  const sameAs = (profile ? sameModel.get(profile.id) : undefined) ?? [];
  const coverage = modelCoverageNotes(gd, characterId, weightedBasis(cfg.objective));
  const saveData = saveDataNotes(characterId, uncounted);
  /** The profile's default settings, for the per-section Reset buttons. */
  const defaults = () => defaultOptimizerConfig(withPlayStyle(gd, characterId, playStyleId), characterId, styledProfile(profile, characterId, playStyleId), settings);
  const current = useBuild(characterId);
  const run = useResults((s) => s.byCharacter[characterId]);
  const setRun = useResults((s) => s.setRun);
  const [running, setRunning] = useState<RunningSearch | null>(null);
  const [progress, setProgress] = useState<SearchProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Priority (Characters → List) and build locks decide whose pieces may be taken.
  const account = useApp((s) => s.account);
  // 5.0.141: the stat view (session only): your own stat goals, the account's grades and the run key read it. One subscription for the whole page.
  const statView = useStatView();
  const owners = useMemo(() => {
    const priority = accountPriority(gd, account, accountBuildRanks(gd, account, statView));
    const locked = new Set(Object.entries(account.characters).filter(([, st]) => st?.locked).map(([id]) => id));
    return { priority, locked };
  }, [gd, account, statView]);
  const pool = useMemo(() => buildCandidatePool(inventory, characterId, cfg.pool, new Set(), owners), [inventory, characterId, cfg.pool, owners]);
  const combos = SLOT_IDS.reduce((p, s) => p * Math.max(1, pool.perSlot[s]), 1);
  const ownedPartners = useApp((s) => s.account.partners);
  // 'current' keeps (locks) the equipped partner; an instance id evaluates builds as if that partner were equipped.
  const [partnerChoice, setPartnerChoice] = useState<string>('current');
  const partnerOverride = partnerChoice === 'current' ? {} : { partnerInstanceId: partnerChoice === 'none' ? null : partnerChoice };

  // Results remember the settings they were found with; when these change the results are out of
  // date, and quick searches simply run again.
  const inputKey = useMemo(() => searchInputsKey(gd, account), [gd, account]);
  const cfgKey = useMemo(() => searchRunKey(cfg, partnerChoice, inputKey, statView), [cfg, partnerChoice, inputKey, statView]);
  const outdated = !!run && run.cfgKey !== cfgKey;
  const [autoUpdate, setAutoUpdate] = useState(true);
  const lastAttempt = useRef<string | null>(null);
  const [diag, setDiag] = useState<{ ranAt: string; rows: GoalRow[]; done: boolean } | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);
  const diagHandle = useRef<{ cancel(): void } | null>(null);

  // Round 1.0 C3: after an explicit run, bring the results column into view once (never after an automatic update).
  const resultsRef = useRef<HTMLDivElement>(null);
  const characterRef = useRef(characterId);
  characterRef.current = characterId;
  const scrollToResults = () => {
    const el = resultsRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const top = el.getBoundingClientRect().top;
    const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    if (top >= margin && top < window.innerHeight) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  };

  const start = async (origin: 'explicit' | 'auto' = 'explicit') => {
    const key = cfgKey;
    const startedFor = characterId;
    const afterRun = () => {
      if (origin === 'explicit' && characterRef.current === startedFor) scrollToResults();
    };
    lastAttempt.current = key;
    setError(null);
    setProgress(null);
    const req = buildSearchRequest(gd, characterId, charState, settings, cfg, pool, newId('run'), { partners: ownedPartners, layer: statView, ...partnerOverride });
    try {
      const threads = settings.optimizerThreads || autoThreads(navigator.hardwareConcurrency);
      const r = optimizerClient().runParallel(req, threads, setProgress);
      setRunning(r);
      let report = await r.promise;
      let closest = false;
      if (report.status === 'infeasible' && cfg.fallbackToClosest && req.constraints.length > 0) {
        const soft = optimizerClient().runParallel({ ...buildSearchRequest(gd, characterId, charState, settings, cfg, pool, newId('run'), { soft: true, partners: ownedPartners, layer: statView, ...partnerOverride }) }, threads, setProgress);
        setRunning(soft);
        const softReport = await soft.promise;
        if (softReport.results.length) {
          report = { ...softReport, notes: ['No build meets every enabled stat goal, so these are the closest builds (smallest total shortfall first).', ...softReport.notes] };
          closest = true;
        }
      }
      // Required sets are never relaxed behind your back: if no build has them, say why instead.
      const setExplain = !report.results.length && cfg.setRequirement.mode === 'options' ? explainSetRequirement(gd, pool.candidates, cfg.setRequirement) : undefined;
      const stored: StoredRun = {
        report,
        closest,
        pool: { excluded: pool.excluded, perSlot: pool.perSlot, emptySlots: pool.emptySlots },
        ranAt: new Date().toISOString(),
        partnerInstanceId: partnerChoice === 'current' ? undefined : partnerChoice === 'none' ? null : partnerChoice,
        cfgKey: key,
        setExplain,
        topN: cfg.topN,
      };
      setRun(characterId, stored);
      setTimeout(afterRun, 0);
    } catch (err) {
      setError((err as Error).message);
      setTimeout(afterRun, 0);
    } finally {
      setRunning(null);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matches(e, 'optRun') && !running && !diagRunning) {
        e.preventDefault();
        void start();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // After a change of settings, run again by itself when the last search was quick (once per change).
  useEffect(() => {
    if (!autoUpdate || !outdated || running || diagRunning || !run || run.restored || run.report.elapsedMs > AUTO_UPDATE_MAX_MS || lastAttempt.current === cfgKey) return;
    const t = setTimeout(() => void start('auto'), 500);
    return () => clearTimeout(t);
  }, [autoUpdate, outdated, running, diagRunning, run, cfgKey]);

  // Q31: "Which stat goal holds this back?" (button only; re-searches with each goal dropped and never changes the shown results).
  useEffect(() => () => diagHandle.current?.cancel(), []);
  const diagSearch: DiagnosticSearch = (c) => {
    const req = buildSearchRequest(gd, characterId, charState, settings, c, pool, newId('diag'), { topN: 1, partners: ownedPartners, layer: statView, ...partnerOverride });
    return optimizerClient().runParallel(req, settings.optimizerThreads || autoThreads(navigator.hardwareConcurrency), () => undefined);
  };
  const runDiagnostic = async () => {
    if (!run || running || diagRunning) return;
    const ranAt = run.ranAt;
    // "Closest" results carry a shortfall penalty and an empty result list has no score: neither is a score to beat.
    const shownBest = run.closest || !run.report.results.length ? null : run.report.results[0].score;
    setDiag({ ranAt, rows: [], done: false });
    setDiagRunning(true);
    const h = startGoalDiagnostic({ cfg, shownBest, search: diagSearch, onRow: (row) => setDiag((d) => (d && d.ranAt === ranAt ? { ...d, rows: [...d.rows, row] } : d)) });
    diagHandle.current = h;
    try {
      const rows = await h.promise;
      setDiag({ ranAt, rows, done: true });
    } catch (err) {
      setError((err as Error).message);
      setDiag(null);
    } finally {
      diagHandle.current = null;
      setDiagRunning(false);
    }
  };
  const [copyOpen, setCopyOpen] = useState(false);

  const setReq = (r: SetRequirement) => setCfg({ ...cfg, setRequirement: r });
  /** The last "Require set effects" settings, restored when switching back from "Any sets". */
  const lastOptions = useRef<SetRequirement | null>(cfg.setRequirement.mode === 'options' ? cfg.setRequirement : null);
  const requireSets = () => {
    const d = defaults().setRequirement;
    return lastOptions.current ?? (d.mode === 'options' ? d : { mode: 'options' as const, options: [], allowBroken: false });
  };
  const toAnySets = () => {
    if (cfg.setRequirement.mode === 'options') lastOptions.current = cfg.setRequirement;
    setReq({ mode: 'any', noBroken: true });
  };

  const obj = cfg.objective;
  const setObj = (o: Partial<ObjectiveConfig>) => setCfg({ ...cfg, objective: { ...cfg.objective, ...o } });
  const evalDesc = useMemo(() => makeEvaluator(gd.formulas, current.prepared, obj).description, [gd, current.prepared, obj]);
  // The character as the search scores it: with the partner chosen above (its combat bonuses differ).
  const scorePrepared = useMemo(
    () => (partnerChoice === 'current' ? current.prepared : prepareCharacter(gd, characterId, withPartnerChoice(charState, partnerChoice === 'none' ? null : partnerChoice), settings, ownedPartners, relicCfgOf(obj))),
    [partnerChoice, current.prepared, gd, characterId, charState, settings, ownedPartners, obj],
  );

  const goalRows = goalRowsOf(cfg.constraints);
  // Optional goals always count (a saved off-state on an optional goal is ignored, the owner 2026-12-04).
  const activeGoals = cfg.constraints.filter((goal) => (goal.optional || goal.enabled) && hasBound(goal));
  const requiredGoals = activeGoals.filter((goal) => !goal.optional);
  const optionalCount = activeGoals.length - requiredGoals.length;
  const restrictions = [
    cfg.setRequirement.mode === 'options'
      ? cfg.setRequirement.options.map((option) => optionLabel(gd, option)).join(' or ') || 'Required sets'
      : cfg.setRequirement.noBroken ? 'Complete sets only' : 'Any sets',
    { lowerPriority: 'Can take from lower priority', anyone: 'Can take from anyone unlocked', none: 'Only unused pieces' }[takeFromOf(cfg.pool)],
    cfg.pool.minLevel > 0 && `+${cfg.pool.minLevel} minimum`,
    cfg.pool.lock !== 'any' && (cfg.pool.lock === 'lockedOnly' ? 'Locked pieces only' : 'Unlocked pieces only'),
    cfg.pool.rarities.length < RARITY_IDS.length && (cfg.pool.rarities.map((rarity) => gd.rarityById[rarity].name).join(', ') || 'No rarities allowed'),
    cfg.pool.allowedSets !== null && `${cfg.pool.allowedSets.length} allowed sets`,
    Object.values(cfg.pool.mainStats).some((stats) => stats.length > 0) && 'Main stat filters',
    Object.values(cfg.pool.slotLocks).some(Boolean) && 'Pinned pieces',
  ].filter(Boolean);
  const viewLabel = statView === 'screen' ? 'Before combat' : 'In combat';
  // Round 1.0 C3: the Search settings sit under the Optimize button (right column); see the aside below.
  const narrowBar = useNarrowBar();
  const searchSection = (
  <Section title="Search" hint={`top ${cfg.topN}, ${cfg.timeLimitSec}s`} onReset={() => { const d = defaults(); setCfg({ ...cfg, topN: d.topN, diversityMinDiff: d.diversityMinDiff, timeLimitSec: d.timeLimitSec, useDominance: d.useDominance, maxCandidatesPerSlot: d.maxCandidatesPerSlot }); }}>
    <div className="row">
      <span className="small" style={{ width: 110 }}>Results</span>
      <Seg size="sm" value={[10, 50, 200].includes(cfg.topN) ? cfg.topN : 0} onChange={(v) => v && setCfg({ ...cfg, topN: v })} options={[10, 50, 200].map((n) => ({ value: n, label: String(n) }))} />
      <NumberInput size="sm" width={60} min={1} max={200} value={cfg.topN} onChange={(v) => setCfg({ ...cfg, topN: Math.max(1, Math.min(200, Math.round(v ?? 50))) })} />
    </div>
    <div className="row">
      <span className="small" style={{ width: 110 }}>
        Differ by <InfoTip>Each result uses at least this many different slots than every higher result in the list, so you see real alternatives. A slot that is empty in one result and filled in the other counts as different. Off skips this comparison.</InfoTip>
      </span>
      <Seg size="sm" value={cfg.diversityMinDiff} onChange={(v) => setCfg({ ...cfg, diversityMinDiff: v })} options={[{ value: 0, label: 'Off' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }]} />
      <span className="small muted">pieces</span>
    </div>
    <div className="row">
      <span className="small" style={{ width: 110 }}>Time limit (s)</span>
      <NumberInput size="sm" width={70} min={1} max={3600} value={cfg.timeLimitSec} onChange={(v) => setCfg({ ...cfg, timeLimitSec: Math.max(1, Math.min(3600, Math.round(v ?? 30))) })} />
    </div>
    <details>
      <summary className="small" style={{ cursor: 'pointer' }}>Advanced</summary>
      <div className="stack tight" style={{ marginTop: 8 }}>
        <Toggle checked={cfg.useDominance} onChange={(v) => setCfg({ ...cfg, useDominance: v })} label="Skip provably dominated pieces (exact, faster)" />
        <div className="row">
          <span className="small" style={{ width: 170 }}>Fragment limit per slot (0 = off)</span>
          <NumberInput size="sm" width={70} min={0} value={cfg.maxCandidatesPerSlot} onChange={(v) => setCfg({ ...cfg, maxCandidatesPerSlot: Math.max(0, Math.round(v ?? 0)) })} />
        </div>
        <span className="tiny faint">A limit can make searches faster. Some eligible fragments may be left out, so a better build may exist.</span>
      </div>
    </details>
  </Section>
  );
  return (
    <div className="opt-layout" data-testid="opt-layout">
      <div className="opt-main">
      <div className="stack opt-config-col" data-testid="opt-config">
        <FoldRow id="opt.character" title="Character & build" left={<>
        <div className="card tight">
          <div className="row">
            <Avatar character={ch} size={40} />
            <div className="grow">
              <b>{ch.name}</b>
              <div className="small muted" data-testid="current-build-score">
                Current Build Score: {fmtScore(current.score, current.unit)} {current.unit}{' '}
                <InfoTip>
                  How the pieces this character wears now score under the <b>Optimize for</b> below, in the same units as the results, so you can see how much a result improves on it. {evalDesc}
                </InfoTip>
              </div>
            </div>
            <button className="btn sm" onClick={() => go('character', { characterId })}>
              Character
            </button>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <SearchSelect
              className="grow"
              ariaLabel="Build preset"
              value={cfg.profileId ?? ''}
              testId="opt-profile"
              onChange={(v) => {
                if (v === (cfg.profileId ?? '')) return; // re-picking the current preset must not reset the settings
                const p = profiles.find((x) => x.id === v) ?? null;
                setCfg(switchPresetConfig(gd, characterId, p, settings, cfg, profile));
                if (p) updateCharacter(characterId, { activeProfileId: p.id });
              }}
              options={[
                ...(cfg.profileId === null ? [{ value: '', label: 'Custom settings' }] : []),
                ...(['Recommended', 'Alternative builds', 'Custom builds'] as const).flatMap(group =>
                  profiles.filter(p => presetGroup(p, profiles) === group).map(p => ({ value: p.id, label: withSource(presetLabel(p, profiles), p.custom ? 'Custom' : undefined), group })),
                ),
              ]}
            />
          </div>
          <div className="stack tight opt-run-decisions">
            <div className="small" data-testid="opt-active-goals">
              <b>{requiredGoals.length ? plural(requiredGoals.length, 'required goal') : 'No required stat goals'}</b>
              {optionalCount > 0 && <> · {plural(optionalCount, 'optional goal')}</>}
              {activeGoals.map((goal, index) => (
                <span key={index}>
                  {' · '}{goal.min != null && <>≥{goal.min}{FINAL_IS_PCT[goal.stat] && '%'} </>}
                  {goal.max != null && <>≤{goal.max}{FINAL_IS_PCT[goal.stat] && '%'} </>}
                  {FINAL_LABEL[goal.stat].replace(/%$/, '')}{goal.optional && ' (optional)'}
                </span>
              ))}
            </div>
            <div className="small muted" data-testid="opt-active-restrictions">{restrictions.join(' · ')}</div>
            <details className="calm-details" data-testid="opt-edit-stat-goals">
              <summary className="small">Edit stat goals</summary>
              <div className="stack tight">
                <p className="tiny muted" style={{ margin: 0 }} data-testid="goal-basis">
                  Blank = no limit. Your own goals check <b>{viewLabel}</b> stats (the Stats switch by the results); Potential 7 goals always check Before combat.
                </p>
                <div className="sg-table-wrap">
                  <table className="sg-table" data-testid="goal-table">
                    <thead>
                      <tr><th scope="col">Stat</th><th scope="col">Min</th><th scope="col">Max</th></tr>
                    </thead>
                    <tbody>
                      {goalRows.map((r) => {
                        const t = r.target >= 0 ? cfg.constraints[r.target] : undefined;
                        const label = FINAL_LABEL[r.stat];
                        const pct = FINAL_IS_PCT[r.stat] ? '%' : undefined;
                        // Old saved configs can hold several live goals on one stat checked differently: then no single basis label fits (review finding 3).
                        const liveBases = new Set(cfg.constraints.filter((c) => c.stat === r.stat && !c.optional && c.enabled && (c.min != null || c.max != null)).map((c) => goalBasis(c, statView)));
                        const mixed = r.on && liveBases.size > 1;
                        const basis = t ? goalBasis(t, statView) : statView;
                        const short = t?.note ? shortGoalNote(t.note) : '';
                        const forA = !!t?.note?.startsWith('Potential 7 stat goal');
                        // the owner 2026-12-11: how to reach S lives in the (i) hover, not as a small line under the Min box.
                        const sTip = r.optional.map((i) => {
                          const c = cfg.constraints[i];
                          const v = c.min ?? c.max;
                          return v == null ? '' : `For S: ${c.min != null ? 'at least' : 'up to'} ${v}${pct ?? ''} ${label}. Builds that also reach it rank higher; the search does not require it.`;
                        }).filter(Boolean).join(' ');
                        const edit = (bound: 'min' | 'max', v: number | null) => setCfg({ ...cfg, constraints: setGoalBound(cfg.constraints, r.stat, bound, v, defaults().constraints) });
                        // On blur a typed value is pulled into the stat's valid range (the boxes keep what is typed until then).
                        const tidy = (bound: 'min' | 'max') => {
                          const v = bound === 'min' ? r.min : r.max;
                          if (v != null && clampGoalValue(r.stat, v, bound) !== v) edit(bound, clampGoalValue(r.stat, v, bound));
                        };
                        const crossed = r.min != null && r.max != null && r.min > r.max;
                        return (
                          <tr key={r.stat} className={r.on ? 'on' : ''} data-testid={`goal-row-${r.stat}`}>
                            <th scope="row">
                              {label}
                              {mixed ? (
                                <span className="tiny faint goal-layer" data-testid="goal-layer" title="Goals saved for this stat are checked both before and in combat; the next edit merges them into one."> Before + in combat</span>
                              ) : (
                                basis !== statView && <span className="tiny faint goal-layer" data-testid="goal-layer"> {basis === 'screen' ? 'Before combat' : 'In combat'}</span>
                              )}
                              {/* The guide tag and optional chips sit under the stat name (no separate Goal column), so nothing is cut off in a narrow column. */}
                              <div className="goal-cell">
                                {t && (forA || short) ? (
                                  <span className="goal-tag" data-testid={`goal-tag-${r.stat}`}>
                                    {forA && <b>Required for A</b>}
                                    {forA && short ? ' · ' : ''}
                                    {short}
                                    {!r.on && <span className="faint"> · off</span>}
                                    {((t.note && t.note !== short) || sTip) && <> <InfoTip>{[t.note && t.note !== short ? t.note : '', sTip].filter(Boolean).join(' ')}</InfoTip></>}
                                  </span>
                                ) : sTip ? (
                                  <span className="goal-tag" data-testid={`goal-tag-${r.stat}`}>
                                    <span className="faint">Goal for S</span> <InfoTip>{sTip}</InfoTip>
                                  </span>
                                ) : null}
                              </div>
                            </th>
                            <td className="sg-num" onBlur={() => tidy('min')}>
                              <NumberInput size="sm" width={78} min={0} max={goalLimit(r.stat)} invalid={crossed} ariaLabel={`${label} minimum`} testId={`goal-min-${r.stat}`} value={r.min} placeholder={r.hintMin != null ? String(r.hintMin) : undefined} suffix={pct} onChange={(v) => edit('min', v)} />
                            </td>
                            <td className="sg-num" onBlur={() => tidy('max')}>
                              <NumberInput size="sm" width={78} min={0} max={goalLimit(r.stat)} invalid={crossed} ariaLabel={`${label} maximum`} testId={`goal-max-${r.stat}`} value={r.max} placeholder={r.hintMax != null ? String(r.hintMax) : undefined} suffix={pct} onChange={(v) => edit('max', v)} />
                              {crossed && <div className="tiny" role="alert" style={{ color: 'var(--danger)', marginTop: 2 }} data-testid={`goal-crossed-${r.stat}`}>Minimum is higher than maximum</div>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Toggle checked={cfg.fallbackToClosest} onChange={(v) => setCfg({ ...cfg, fallbackToClosest: v })} label="If impossible, show closest" />
                <span className="tiny faint">Optional goals (for S) always count toward the grade; the search does not chase them.</span>
                <button className="btn sm ghost opt-goals-reset" title="Restore the preset stat goals" onClick={() => setCfg({ ...cfg, constraints: defaults().constraints, fallbackToClosest: defaults().fallbackToClosest })}>Reset stat goals</button>
              </div>
            </details>
          </div>
          <div style={{ marginTop: 8 }}>
            <PlayStylePicker characterId={characterId} onMix={(mix, style) => { if (!profile?.custom) setCfg({ ...cfg, objective: { ...cfg.objective, kind: kindForStyleGoal(style.goal, cfg.objective.kind, profile?.supportGoal), damageMix: { ...cfg.objective.damageMix, ...mix } } }); }} />
          </div>
          <details className="calm-details" style={{ marginTop: 6 }} data-testid="opt-about">
            <summary className="small muted">About this build type</summary>
            <div className="tiny muted" style={{ marginTop: 4 }}>
              <b>{cfg.profileId === null ? 'Custom settings' : profile ? presetLabel(profile, profiles) : 'Custom build'}:</b> Optimize finds the strongest build for this preset in your eligible inventory, respecting stat goals, set requirements and locks. Damage builds favour estimated damage; support builds favour the recommended stats. Team roles stay independent of your gear choice.
            </div>
            <div className="tiny muted" style={{ marginTop: 4 }}>Estimated damage comes from the character's typical damage mix. Neither score simulates every card or Ego effect. Character progression and the partner bonuses the app supports still affect your stats and goals.</div>
            <div className="tiny muted" style={{ marginTop: 4 }} data-testid="opt-data-dates">{dataDatesText(gd)}</div>
            {sameAs.length > 0 && <div className="tiny muted" style={{ marginTop: 4 }} data-testid="opt-same-model">Same optimizer results as {sameAs.map((p) => presetLabel(p, profiles)).join(', ')}: these builds differ in their notes, not in how this app scores or searches. Change the sets, stat goals or weights to tell them apart.</div>}
            {saveData.length > 0 && (
              <div className="tiny muted" style={{ marginTop: 4 }} data-testid="opt-save-data">
                Your fragments are the baseline here. A build could be better with the right Save Data: {saveData.join('; ')}.
              </div>
            )}
          </details>
          {/* Kept visible: the only notice that the score leaves part of this kit out. */}
          {coverage.length > 0 && <div className="tiny muted" style={{ marginTop: 4 }} data-testid="opt-coverage">Not in the score for this character: {coverage.join('; ')}.</div>}
          {current.prepared.warnings.map((w) => (
            <div key={w} style={{ marginTop: 8 }}>
              <Callout kind="warn">{w}</Callout>
            </div>
          ))}
          <div className="row" style={{ marginTop: 10 }}>
            <span className="small" style={{ width: 70 }}>
              Partner <InfoTip>Builds are scored with the partner this character has equipped. Picking another owned partner scores builds as if it were equipped; nothing changes until you equip it on the character page.</InfoTip>
            </span>
            <SearchSelect
              size="sm"
              className="grow"
              ariaLabel="Partner"
              value={partnerChoice}
              onChange={setPartnerChoice}
              testId="opt-partner"
              options={[
                { value: 'current', label: current.prepared.partner.name ? `${current.prepared.partner.name} (equipped)` : 'No partner (none equipped)' },
                { value: 'none', label: 'Without a partner' },
                ...ownedPartners
                  .filter((p) => p.id !== charState.partnerInstanceId && gd.partnerById[p.partnerId])
                  .map((p) => ({ value: p.id, label: `Try ${gd.partnerById[p.partnerId].name} (Lv ${p.level}, E${p.limitBreak})` })),
              ]}
            />
          </div>
        </div>
        <Section title="Customize build" open={false} hint={OBJECTIVES.find((o) => o.value === obj.kind)?.label} onReset={() => setCfg({ ...cfg, objective: defaults().objective })}>
          <Seg value={obj.kind} onChange={(k) => setObj({ kind: k })} options={OBJECTIVES} size="sm" testId="opt-objective" />
          <p className="small muted" style={{ margin: 0 }}>
            {obj.kind === 'weighted' ? "Damage builds are scored by estimated damage, support builds by their recommended stat priorities. You can switch the basis, adjust stat priorities or choose an advanced reference objective." : obj.kind === 'damage' ? 'Damage: the critical hit of a basic 100% damage card, before enemy damage reduction.' : evalDesc}
            {' '}<InfoTip>{evalDesc}</InfoTip>
          </p>
          {obj.kind === 'weighted' && (
            <div className="row">
              <span className="small" style={{ width: 120 }}>
                Score by <InfoTip>Estimated damage ranks builds by the character's usual mix of damage. Stat priorities ranks builds by the stats the build values most. Offensive builds start with estimated damage; support builds start with stat priorities.</InfoTip>
              </span>
              <Seg size="sm" value={weightedBasis(obj)} onChange={(v) => setObj({ basis: v })} options={[{ value: 'kit', label: 'Estimated damage' }, { value: 'guide', label: 'Stat priorities' }]} testId="opt-basis" />
            </div>
          )}
          {(obj.kind === 'damage' || obj.kind === 'weighted') && (
            <>
              {(obj.kind === 'damage' || weightedBasis(obj) === 'kit') && (
                <div className="row">
                  <span className="small" style={{ width: 120 }}>Card scaling</span>
                  <Seg size="sm" value={obj.scaling} onChange={(v) => setObj({ scaling: v })} options={[{ value: 'atk', label: 'ATK' }, { value: 'def', label: 'DEF (0.3×ATK + 2.1×DEF)' }]} />
                </div>
              )}
              {obj.kind === 'weighted' && weightedBasis(obj) === 'guide' && <span className="tiny faint">Set how much damage normally comes from damage over time (DoT). This changes how strongly the app values bonuses that affect only that damage. <InfoTip>With the build's stat priorities, the mix decides how much Crit DMG and damage bonuses that apply only to damage over time (DoT) count, and how much damage bonuses that skip Agony count. Recommended stat priorities decide the rest.</InfoTip></span>}
              {obj.kind === 'damage' && <span className="tiny faint">Damage uses a direct hit; Extra Attack and DoT bonuses do not apply. <InfoTip>The mix below sets defaults for Weighted stats and relevant set effects.</InfoTip></span>}
              <div className="row">
                <span className="small" style={{ width: 120 }}>
                  Extra Attacks {Math.round(obj.damageMix.extraAttack * 100)}% <InfoTip>Share of this character's damage dealt by Extra Attacks. Only that share benefits from Extra DMG%.</InfoTip>
                </span>
                <input type="range" className="grow" min={0} max={1} step={0.01} value={obj.damageMix.extraAttack} onChange={(e) => setObj({ damageMix: { ...obj.damageMix, extraAttack: Number(e.target.value) } })} />
              </div>
              <div className="row">
                <span className="small" style={{ width: 120 }}>
                  Damage over time (DoT) {Math.round(obj.damageMix.dot * 100)}% <InfoTip>Share of this character's damage dealt as damage over time (Agony, Fracture, Scorched). Only that share benefits from DoT DMG%, so setting it higher than the deck really deals over-values DoT DMG% against ATK and crit.</InfoTip>
                </span>
                <input type="range" className="grow" min={0} max={1} step={0.01} value={obj.damageMix.dot} onChange={(e) => setObj({ damageMix: { ...obj.damageMix, dot: Number(e.target.value), agony: Math.min(Number(e.target.value), obj.damageMix.agony ?? 0) } })} />
              </div>
              {obj.damageMix.dot > 0 && (
                <div className="row">
                  <span className="small" style={{ width: 120, paddingLeft: 10 }}>
                    of which Agony {Math.round(Math.min(obj.damageMix.dot, obj.damageMix.agony ?? 0) * 100)}% <InfoTip>Agony takes no "+X% damage" bonuses from sets, so those bonuses lift only the rest of the damage. DoT DMG%, attribute DMG% and crit improve Agony like any other damage. The rest of the DoT share is Fracture and Scorched.</InfoTip>
                  </span>
                  <input type="range" className="grow" min={0} max={obj.damageMix.dot} step={0.01} value={Math.min(obj.damageMix.dot, obj.damageMix.agony ?? 0)} onChange={(e) => setObj({ damageMix: { ...obj.damageMix, agony: Number(e.target.value) } })} aria-label="Agony share" />
                </div>
              )}
              <span className="tiny faint">
                Damage mix: how much damage comes from each attack type. <InfoTip>{focusNote(gd, ch.id, profile, useApp.getState().account.characters[ch.id]?.playStyle)}</InfoTip>
              </span>
            </>
          )}
          {obj.kind === 'weighted' && weightedBasis(obj) === 'guide' && (
            <div className="grid cols-2" style={{ gap: 6 }}>
              {FINAL_STAT_IDS.filter((s) => !s.endsWith('Dmg') || s === 'extraDmg' || s === 'dotDmg' || s === 'critDmg' || s === `${ch.attribute}Dmg`).map((s) => (
                <div key={s} className="row between">
                  <span className="small">{FINAL_LABEL[s]}</span>
                  <NumberInput size="sm" width={64} min={0} step={0.1} value={obj.weights[s] ?? 0} onChange={(v) => setObj({ weights: { ...obj.weights, [s]: Math.max(0, v ?? 0) } })} />
                </div>
              ))}
            </div>
          )}
        </Section>
        </>}
        right={
        <CombatBonusesSection characterId={characterId} candidates={pool.candidates} cfg={cfg} defaults={defaults} prepared={scorePrepared} onChange={(uptimes) => setObj({ uptimes })} onObjective={(o) => setObj(o)} />
        } />

        <FoldRow id="opt.filters" title="Fragment & stat filters" left={<>
        <Section title="Main stats" hint="slots IV - VI" onReset={() => setCfg({ ...cfg, pool: { ...cfg.pool, mainStats: defaults().pool.mainStats } })}>
          {(['ideal', 'desire', 'imagination'] as const).map((slot) => {
            const chosen = cfg.pool.mainStats[slot] ?? [];
            return (
              <div key={slot} className="stack tight">
                <span className="small">
                  {gd.slotById[slot].name} ({gd.slotById[slot].numeral}) {chosen.length === 0 && <span className="faint">- any</span>}
                </span>
                <div className="row wrap" style={{ gap: 4 }}>
                  {gd.slotById[slot].mainStats.map((st) => (
                    <button
                      key={st}
                      className={`chip ${chosen.includes(st) ? 'on' : ''}`}
                      onClick={() => setCfg({ ...cfg, pool: { ...cfg.pool, mainStats: { ...cfg.pool.mainStats, [slot]: chosen.includes(st) ? chosen.filter((x) => x !== st) : [...chosen, st as StatId] } } })}
                    >
                      {gd.statById[st].label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </Section>
        </>} right={<>
        <Section
          title="Sets"
          notice={uncounted.length > 0 && <div className="tiny" style={{ color: 'var(--warning-text)' }} data-testid="opt-uncounted">{uncountedSentence(uncounted)} See Combat-only bonuses.</div>}
          hint={cfg.setRequirement.mode === 'any' ? 'any' : `${cfg.setRequirement.options.length} option(s)`}
          onReset={() => setCfg({ ...cfg, setRequirement: defaults().setRequirement, pool: { ...cfg.pool, allowedSets: defaults().pool.allowedSets } })}
        >
          <Seg
            size="sm"
            value={cfg.setRequirement.mode}
            onChange={(m) => (m === 'any' ? toAnySets() : setReq(requireSets()))}
            options={[
              { value: 'any', label: 'Any sets' },
              { value: 'options', label: 'Require set effects' },
            ]}
            testId="opt-set-mode"
          />
          {cfg.setRequirement.mode === 'any' && (
            <Toggle
              checked={cfg.setRequirement.noBroken === true}
              onChange={(v) => setReq({ mode: 'any', noBroken: v })}
              label="No broken sets: every piece counts toward a set effect (4+2 or 2+2+2)"
              testId="opt-any-no-broken"
            />
          )}
          {cfg.setRequirement.mode === 'options' && (() => {
            const req = cfg.setRequirement;
            const setOption = (i: number, o: SetOptionRequirement | null) => setReq({ ...req, options: o ? req.options.map((x, j) => (j === i ? o : x)) : req.options.filter((_, j) => j !== i) });
            return (
              <>
                <Toggle checked={!req.allowBroken} onChange={(v) => setReq({ ...req, allowBroken: !v })} label="No broken sets: every piece counts toward a set effect" testId="opt-no-broken" />
                {req.options.map((o, i) => (
                  <div key={i} className="card tight" style={{ background: 'var(--surface-2)' }} data-testid="opt-set-option">
                    <div className="row wrap">
                      {i > 0 && <span className="badge">OR</span>}
                      {o.sets.map((s, k) => (
                        <span key={k} className="row" style={{ gap: 4 }}>
                          <SearchSelect
                            size="sm"
                            ariaLabel="Set"
                            testId="opt-set-pick"
                            value={s.setId}
                            onChange={(v) => setOption(i, { ...o, sets: o.sets.map((y, m) => (m === k ? { setId: v, pieces: gd.setById[v].pieces } : y)) })}
                            options={gd.sets.map((st) => ({ value: st.id, label: `${st.name} (${st.pieces}pc)` }))}
                          />
                          <button className="btn ghost sm icon" title="Remove this set" onClick={() => setOption(i, { ...o, sets: o.sets.filter((_, m) => m !== k) })}>
                            <Trash2 size={12} />
                          </button>
                        </span>
                      ))}
                      {Array.from({ length: o.flexPairs ?? 0 }, (_, k) => (
                        <span key={`flex${k}`} className="row" style={{ gap: 4 }}>
                          <span className="chip on" title={'Any 2-piece set effect'}>Any 2pc set</span>
                          <button className="btn ghost sm icon" title="Remove" onClick={() => setOption(i, { ...o, flexPairs: (o.flexPairs ?? 0) - 1 })}>
                            <Trash2 size={12} />
                          </button>
                        </span>
                      ))}
                      <button className="btn sm" disabled={optionSlots(o) >= 6} onClick={() => setOption(i, { ...o, sets: [...o.sets, { setId: 'executioners-tool', pieces: 2 }] })}>
                        + set
                      </button>
                      <button className="btn sm" disabled={optionSlots(o) + 2 > 6} onClick={() => setOption(i, { ...o, flexPairs: (o.flexPairs ?? 0) + 1 })} title="Any 2-piece set">
                        + any 2pc
                      </button>
                      <button className="btn ghost sm icon" style={{ marginLeft: 'auto' }} title="Remove this option" onClick={() => setOption(i, null)}>
                        <XCircle size={13} />
                      </button>
                    </div>
                    {optionSlots(o) < 6 && (
                      <span className="tiny muted">
                        {6 - optionSlots(o)} slot{6 - optionSlots(o) === 1 ? '' : 's'} not named: {req.allowBroken ? 'any pieces may go there, including ones that give no set effect.' : 'those pieces must complete set effects too (any set).'}
                      </span>
                    )}
                  </div>
                ))}
                {req.options.length === 0 && <span className="small warn-text">No option yet: until you add one, any sets are allowed.</span>}
                <div className="row wrap">
                  <button className="btn sm" onClick={() => setReq({ ...req, options: [...req.options, { label: 'Custom', sets: [{ setId: 'black-wing', pieces: 2 }] }] })}>
                    <Plus size={13} /> Add option
                  </button>
                  {profile && profile.setOptions.length > 0 && (
                    <SearchSelect
                      size="sm"
                      ariaLabel={`Add from ${profile.name}`}
                      testId="opt-add-profile-set"
                      placeholder={`Add from ${profile.name}…`}
                      value=""
                      onChange={(v) => {
                        const o = profile.setOptions[Number(v)];
                        if (o) setReq({ ...req, options: [...req.options, setOptionFromProfile(o)] });
                      }}
                      options={profile.setOptions.map((o, i) => ({ value: String(i), label: optionLabel(gd, setOptionFromProfile(o)) }))}
                    />
                  )}
                </div>
                <span className="tiny faint">Every result has all the set effects of one of these options{req.allowBroken ? '' : ' and every piece counts toward a set effect'}. If no build can, the results say why instead of showing other sets.</span>
              </>
            );
          })()}
          <details>
            <summary className="small" style={{ cursor: 'pointer' }}>
              Allowed sets {cfg.pool.allowedSets ? `(${cfg.pool.allowedSets.length} of ${gd.sets.length})` : '(all)'}
            </summary>
            <div className="grid cols-2" style={{ gap: 4, marginTop: 6 }}>
              {gd.sets.map((s) => {
                const allowed = cfg.pool.allowedSets === null || cfg.pool.allowedSets.includes(s.id);
                return (
                  <label key={s.id} className="check small">
                    <input
                      type="checkbox"
                      checked={allowed}
                      onChange={(e) => {
                        const all = cfg.pool.allowedSets ?? gd.sets.map((x) => x.id);
                        const next = e.target.checked ? [...all, s.id] : all.filter((x) => x !== s.id);
                        setCfg({ ...cfg, pool: { ...cfg.pool, allowedSets: next.length === gd.sets.length ? null : next } });
                      }}
                    />
                    <SetBadge setId={s.id} />
                  </label>
                );
              })}
            </div>
          </details>
        </Section>

        <Section title="Which fragments may be used" open={false} hint={`${pool.candidates.length} eligible`} onReset={() => setCfg({ ...cfg, pool: { ...defaults().pool, mainStats: cfg.pool.mainStats, allowedSets: cfg.pool.allowedSets } })}>
          {/* Whose pieces may be taken: priority (Characters → List) and build locks (the owner, 2026-10-22). */}
          <div className="field">
            <label>Take pieces from</label>
            <Seg<TakeFrom>
              size="sm"
              value={takeFromOf(cfg.pool)}
              onChange={(v) => setCfg({ ...cfg, pool: { ...cfg.pool, takeFrom: v } })}
              options={[
                { value: 'lowerPriority', label: 'Lower priority', title: 'Recommended: pieces worn by or reserved for characters below this one in your priority list, unless they are locked' },
                { value: 'anyone', label: 'Anyone', title: 'Pieces of any character who is not locked' },
                { value: 'none', label: 'No one', title: 'Only pieces nobody wears or has reserved' },
              ]}
              testId="opt-take-from"
            />
            <p className="tiny muted" style={{ margin: '4px 0 0' }}>
              Your priority is the order in Characters → List (drag to change; it starts by build rank). Characters above this one keep their pieces, and so does any character whose build is locked (the lock button on the Characters page or character page). Results say when a piece comes from someone else.
            </p>
          </div>
          <div className="row">
            <span className="small" style={{ width: 90 }}>Locked</span>
            <Seg size="sm" value={cfg.pool.lock} onChange={(v) => setCfg({ ...cfg, pool: { ...cfg.pool, lock: v } })} options={[{ value: 'any', label: 'Any' }, { value: 'lockedOnly', label: 'Only locked' }, { value: 'unlockedOnly', label: 'Only unlocked' }]} />
          </div>
          <div className="row">
            <span className="small" style={{ width: 90 }}>Min level</span>
            <Seg size="sm" value={cfg.pool.minLevel} onChange={(v) => setCfg({ ...cfg, pool: { ...cfg.pool, minLevel: v } })} options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: `+${n}` }))} />
          </div>
          <div className="row">
            <span className="small" style={{ width: 90 }}>Rarities</span>
            {RARITY_IDS.map((r) => (
              <label key={r} className="check small">
                <input type="checkbox" checked={cfg.pool.rarities.includes(r)} onChange={(e) => setCfg({ ...cfg, pool: { ...cfg.pool, rarities: e.target.checked ? [...cfg.pool.rarities, r] : cfg.pool.rarities.filter((x) => x !== r) } })} />
                {gd.rarityById[r].name}
              </label>
            ))}
          </div>
          <div className="field">
            <label>Keep current piece in slot</label>
            <div className="row wrap" style={{ gap: 4 }}>
              {SLOT_IDS.map((s) => {
                const cur = current.equipped[s];
                const pinned = !!cfg.pool.slotLocks[s];
                return (
                  <button
                    key={s}
                    className={`chip ${pinned ? 'on' : ''}`}
                    disabled={!cur}
                    title={cur ? 'Keep the currently equipped piece in this slot' : 'Nothing equipped'}
                    onClick={() => {
                      const locks = { ...cfg.pool.slotLocks };
                      if (pinned) delete locks[s];
                      else if (cur) locks[s] = cur.id;
                      setCfg({ ...cfg, pool: { ...cfg.pool, slotLocks: locks } });
                    }}
                  >
                    {gd.slotById[s].numeral}
                  </button>
                );
              })}
            </div>
          </div>
        </Section>

        </>} />

        <FoldRow
          id="opt.relics"
          title="Relics & team"
        >
          <div className="opt-relics-stack">
            <div className="opt-relics-pair" data-testid="opt-relics-pair">
              <SaveDataCard characterId={characterId} manual />
              <SuggestedRelicsPanel characterId={characterId} testId="opt-suggested-relics" />
            </div>
            <TeamBuffsSection characterId={characterId} />
          </div>
        </FoldRow>
      </div>

      <div className="stack opt-results-col" data-testid="opt-results" ref={resultsRef}>
        <StatViewSwitch />
        {!run ? (
          <div className="card">
            <Empty title="No results yet" icon={<Play size={28} />}>
              Set your goal on the left and press "Optimize". The search runs in the background; you can keep using the app.
            </Empty>
          </div>
        ) : (
          <>
            {outdated && (
              <Callout kind="warn" title={running ? 'Updating the results…' : 'These results are from earlier settings'}>
                {running ? (
                  'Searching again with your new settings.'
                ) : (
                  <span className="row wrap" style={{ gap: 8 }}>
                    <span>Settings, character stats, partners, game data or eligible fragments changed after this search. Update results before applying a build.</span>
                    <button className="btn sm primary" disabled={diagRunning} onClick={() => void start()} data-testid="opt-update">
                      Update results
                    </button>
                  </span>
                )}
              </Callout>
            )}
            {!outdated && (
              <div className="row wrap" style={{ gap: 8 }} data-testid="opt-run-tools">
                <button className="btn sm" disabled={!!running || diagRunning || pool.candidates.length === 0} onClick={() => void start()} data-testid="opt-run-again" title="Search again with exactly the settings shown on the left (Ctrl+Enter does the same)">
                  <Repeat size={13} /> Run again with the same settings
                </button>
                {diagnosticGoals(cfg).length > 0 && (
                  diagRunning ? (
                    <button className="btn sm" onClick={() => diagHandle.current?.cancel()} data-testid="opt-diag-stop">
                      <Square size={13} /> Stop checking
                    </button>
                  ) : (
                    <button className="btn sm" disabled={!!running} onClick={() => void runDiagnostic()} data-testid="opt-diag" title="Searches again once per stat goal with that goal left out, to show which goal keeps a better build away. It only reports; your results and settings do not change.">
                      <Search size={13} /> Which stat goal holds this back?
                    </button>
                  )
                )}
              </div>
            )}
            {!outdated && diag && diag.ranAt === run.ranAt && <GoalDiagnosticPanel rows={diag.rows} done={diag.done} total={diagnosticGoals(cfg).length} unit={current.unit} prepared={scorePrepared} shownScore={run.closest || !run.report.results.length ? null : run.report.results[0].score} />}
            <div className="opt-results-body" style={outdated ? { opacity: 0.5 } : undefined} data-testid={outdated ? 'opt-results-outdated' : undefined}>
              <Results
                outdated={outdated}
                characterId={characterId}
                run={run}
                onCompare={(i) => go('compare', { characterId, compare: { characterId, left: 'current', right: `result:${i}` } })}
                onCompareKeys={(left, right) => go('compare', { characterId, compare: { characterId, left, right } })}
                toast={toast}
                onAnySets={cfg.setRequirement.mode === 'options' ? toAnySets : undefined}
                onAllowBroken={cfg.setRequirement.mode === 'options' && !cfg.setRequirement.allowBroken ? () => cfg.setRequirement.mode === 'options' && setReq({ ...cfg.setRequirement, allowBroken: true }) : undefined}
              />
            </div>
          </>
        )}
      </div>
      </div>
      <aside className="opt-control" data-testid="opt-control" aria-label="Search controls">
        <div className="opt-control-head">
        <div className="stack tight opt-run-main">
          {pool.emptySlots.length > 0 && <Callout kind="warn">No eligible fragment for slot {pool.emptySlots.map((s) => gd.slotById[s].numeral).join(', ')}; results will leave it empty.</Callout>}
          {running ? (
            <button className="btn danger" onClick={() => running.cancel()} data-testid="opt-cancel" title="Stop searching and keep the best builds found so far (they are then not proven optimal)">
              <Square size={14} /> Finish now
            </button>
          ) : (
            <button className="btn primary" disabled={pool.candidates.length === 0 || diagRunning} onClick={() => void start()} data-testid="opt-run">
              <Play size={15} /> Optimize <span className="kbd" style={{ color: '#fff', borderColor: 'rgba(255,255,255,.4)' }}>Ctrl+Enter</span>
            </button>
          )}
          <Toggle checked={autoUpdate} onChange={setAutoUpdate} label="Update the results when I change a setting" testId="opt-auto-update" />
          {running && progress && (
            <div className="stack tight">
              <div className="progress">
                <div style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
              </div>
              <span className="small muted">
                ~{Math.round(progress.fraction * 100)}% · {progress.nodes.toLocaleString()} partial builds checked · {(progress.elapsedMs / 1000).toFixed(1)} s
                {progress.bestScore !== null ? ` · best ${fmtScore(progress.bestScore, current.unit)}` : ''}
                {searchTimeLeftText(progress.elapsedMs, progress.fraction, cfg.timeLimitSec * 1000) ? <span data-testid="opt-time-left"> · {searchTimeLeftText(progress.elapsedMs, progress.fraction, cfg.timeLimitSec * 1000)}</span> : null}
              </span>
            </div>
          )}
          {error && <Callout kind="bad">{error}</Callout>}
        </div>
        </div>
        <div className="opt-control-scroll">
        <div className="stack tight opt-control-info">
          <div className="tiny muted opt-count" data-testid="opt-count">
            {plural(pool.candidates.length, 'fragment')} eligible · {combos.toLocaleString(undefined, { maximumFractionDigits: 0 })} combinations
          </div>
          <details key={String(advanced)} className="small opt-search-details" open={advanced} data-testid="opt-search-details">
            <summary style={{ cursor: 'pointer' }} className="muted">Search details</summary>
            <div className="stack tight" style={{ marginTop: 4 }}>
              <div className="small muted">
                Eligible: {SLOT_IDS.map((s) => `${gd.slotById[s].numeral} ${pool.perSlot[s]}`).join(' · ')} - {combos.toLocaleString(undefined, { maximumFractionDigits: 0 })} combinations
              </div>
              {pool.excluded.length > 0 && (
                <details>
                  <summary className="small" style={{ cursor: 'pointer' }}>
                    {plural(pool.excluded.reduce((n, e) => n + e.count, 0), 'fragment')} excluded
                  </summary>
                  <div className="small muted">
                    {pool.excluded.map((e) => (
                      <div key={e.reason}>
                        {e.count} - {e.reason}
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <div className="tiny muted" data-testid="opt-run-line">{searchRunLine({ characterName: ch.name, combinations: combos, eligible: pool.candidates.length, timeLimitSec: cfg.timeLimitSec, topN: cfg.topN })}</div>
            </div>
          </details>
        </div>
        {/* Round 1.0 C3: Search lives under the Optimize button. Narrow window: it sits in a collapsed drawer of the bottom bar. */}
        {narrowBar ? (
          <details className="opt-search-drawer" data-testid="opt-search-drawer">
            <summary className="small muted">Search settings</summary>
            {searchSection}
          </details>
        ) : (
          searchSection
        )}
        <div className="opt-control-actions">
          <button className="btn sm" title="Reset all settings to this build type's defaults" onClick={() => setCfg(defaultOptimizerConfig(gd, characterId, profile, settings))} data-testid="opt-defaults">
            <RotateCcw size={13} /> Defaults
          </button>
          <details className="opt-more" data-testid="opt-more">
            <summary className="btn sm" aria-label="More">More</summary>
            <div className="opt-more-menu">
              <button className="btn ghost sm" onClick={() => setCopyOpen(true)} data-testid="opt-copy-settings" title={`Copy ${ch.name}'s Optimizer settings (sets, stat goals, weights, search options) to another character`}>
                <Copy size={13} /> Copy settings to…
              </button>
              <button className="btn ghost sm" onClick={() => void resetAllBuilds()} disabled={!anyEquipped} title="Unequip all fragments and partners and delete saved builds in this profile (three confirmations and typing “I accept”; a backup is saved first)" data-testid="opt-reset-all-builds">
                <Eraser size={13} /> Reset all builds
              </button>
              <span className="tiny faint">Every character in this profile (also on the Characters page).</span>
            </div>
          </details>
        </div>
        </div>
      </aside>
      {copyOpen && <CopySettingsDialog characterId={characterId} cfg={cfg} onClose={() => setCopyOpen(false)} />}
    </div>
  );
}

/**
 * The model the "suggestions" note names (5.0.141 review): true for the goal in use. Kit damage is the average hit of a 100% damage card; a one-hit
 * goal, a Shield / Heal or Max HP goal and the guide's priorities (Support) are not, so each says what it really ranks by.
 */
function suggestionsModel(obj: ObjectiveConfig): string {
  if (obj.kind === 'damage') return 'its damage model: the critical hit of a basic 100% damage card';
  if (obj.kind === 'shield') return 'its Shield / Heal model: the Shield and Heal of the cards';
  if (obj.kind === 'hp') return 'its Max HP model: the most Max HP';
  if (weightedBasis(obj) === 'guide') return "the build's stat priorities";
  return 'its damage model: the average hit of a 100% damage card';
}

/** 5.0.141 (review fix 2): the Stats view switch is always on the Optimizer (it also decides what your own stat goals check), with or without results. */
function StatViewSwitch() {
  const statView = useStatView();
  return (
    <div className="row wrap" style={{ gap: 8, alignItems: 'center' }} data-testid="opt-stat-view">
      <span className="small muted">Stats:</span>
      <Seg size="sm" value={statView} onChange={setStatView} testId="opt-stat-view-seg" options={[{ value: 'screen', label: 'Before combat', title: 'The stats on the character screen: no partner or combat-only bonuses.' }, { value: 'combat', label: 'In combat', title: 'The stats in a fight: partner bonuses and the combat bonuses you count are included.' }]} />
      <span className="tiny muted">Changes the stat columns and what your own stat goals check. The score is always In combat.</span>
    </div>
  );
}

/** Q31: what each stat goal costs. Display only; the rows come from searches that never touch the shown results. */
function GoalDiagnosticPanel(props: { rows: GoalRow[]; done: boolean; total: number; unit: string; prepared: PreparedCharacter; shownScore: number | null }) {
  const gd = useApp((s) => s.gd);
  const statView = useStatView();
  const inventory = useApp((s) => s.account.inventory);
  const byId = useMemo(() => new Map(inventory.map((f) => [f.id, f])), [inventory]);
  const goalText = (c: GoalRow['goal']) => `${FINAL_LABEL[c.stat]}${c.min !== undefined ? ` ≥ ${c.min}` : ''}${c.max !== undefined ? ` ≤ ${c.max}` : ''} (${goalBasis(c, statView) === 'screen' ? 'before combat' : 'in combat'})`;
  const valueText = (r: GoalRow) => {
    if (!r.best) return '';
    const frags = SLOT_IDS.map((s) => (r.best!.itemIds[s] ? byId.get(r.best!.itemIds[s]!) : undefined)).filter((f): f is Fragment => !!f);
    const st = computeBuildStats(gd, props.prepared, frags);
    const d = checkConstraints(st.finals, [{ stat: r.goal.stat, basis: goalBasis(r.goal, statView), min: r.goal.min, max: r.goal.max }], st.screenFinals).details[0];
    return ` That build has ${FINAL_LABEL[r.goal.stat]} ${fmtFinal(r.goal.stat, d.value)} against the goal.`;
  };
  const line = (r: GoalRow): string => {
    if (r.state === 'skipped') return 'The search stopped before testing this goal.';
    if (r.bestScore === null) return `Without it there is still no build${r.proven ? '' : ' found before the time limit'}: another goal or the sets are in the way too.`;
    if (props.shownScore === null) return `Without it builds exist: the best scores ${fmtScore(r.bestScore, props.unit)}.${valueText(r)} This goal is part of what blocks every build.`;
    if (r.blocks) return `Without it the best build scores ${fmtScore(r.bestScore, props.unit)} (+${fmtScore(r.gain!, props.unit)}${props.shownScore > 0 ? `, +${((r.gain! / props.shownScore) * 100).toFixed(1)}%` : ''}).${valueText(r)}`;
    return r.proven ? 'Without it there is no better build: this goal costs nothing.' : 'No better build was found before the time limit.';
  };
  return (
    <Callout kind="info" title={props.done ? 'Which stat goal holds this back' : `Checking stat goals (${props.rows.length} of ${props.total})…`}>
      <div className="stack tight" data-testid="opt-diag-result">
        <span className="tiny muted">Each goal was left out on its own and the search run again (short time cap per goal). This only reports: your results and settings are unchanged.</span>
        {props.rows.map((r) => (
          <div key={r.index} className="small" data-testid="opt-diag-row">
            <b>{goalText(r.goal)}:</b> {line(r)}
          </div>
        ))}
        {props.done && props.rows.length > 0 && !props.rows.some((r) => r.blocks) && <span className="small">No single goal is holding back a better build.</span>}
      </div>
    </Callout>
  );
}

function CopySettingsDialog(props: { characterId: string; cfg: OptimizerConfig; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const toast = useUi((s) => s.toast);
  const confirm = useUi((s) => s.confirm);
  const from = gd.characterById[props.characterId];
  const ownedOthers = gd.characters.filter((c) => c.id !== props.characterId && account.characters[c.id]?.owned);
  const choices = ownedOthers.length ? ownedOthers : gd.characters.filter((c) => c.id !== props.characterId);
  const [target, setTarget] = useState('');
  /** The target's settings as the Optimizer would use them now (its saved ones, or the recommended defaults). */
  const old = useMemo(() => {
    if (!target) return null;
    const profiles = [...(gd.profilesByCharacter[target] ?? []), ...account.customProfiles.filter((p) => p.characterId === target)];
    const active = account.characters[target]?.activeProfileId ?? null;
    const saved = account.optimizerConfigs[target] as OptimizerConfig | undefined;
    const cfg = recommendationConfig(gd, target, selectedPreset(gd, target, profiles, active), account.settings, saved, !!active, profiles, account.characters[target]?.playStyle);
    const prof = cfg.profileId ? profiles.find((p) => p.id === cfg.profileId) ?? null : null;
    return { cfg, summary: settingsSummary(gd, cfg, prof ? presetLabel(prof, profiles) : null, !!saved) };
  }, [gd, account, target]);
  const plan = useMemo(() => (target ? planCopySettings(gd, props.cfg, props.characterId, target, old?.cfg.profileId ?? null) : null), [gd, props.cfg, props.characterId, target, old]);
  const tname = target ? gd.characterById[target].name : '';
  const apply = async () => {
    if (!plan?.config || !old) return;
    const ok = await confirm({
      title: `Replace ${tname}'s Optimizer settings?`,
      body: `${tname}'s settings now are: ${old.summary}. They will be replaced by ${from.name}'s: ${settingsSummary(gd, plan.config, null, true)}. Nothing else changes, and Undo on the message that follows puts ${tname}'s old settings back.`,
      confirmLabel: 'Replace settings',
      danger: true,
    });
    if (!ok) return;
    const before = old.cfg;
    const undoCopy = applyCopiedSettings(target, plan.config, before);
    toast(`Copied ${from.name}'s settings to ${tname}.`, 'success', undefined, {
      label: 'Undo',
      run: () => { if (!undoCopy()) toast(`${tname}'s settings changed after the copy, so Undo left them as they are.`, 'info'); },
    });
    props.onClose();
  };
  return (
    <Modal title={`Copy ${from.name}'s settings to…`} onClose={props.onClose} testId="copy-settings-dialog" footer={
      <>
        <button className="btn" onClick={props.onClose}>Cancel</button>
        <button className="btn primary" disabled={!plan?.config} onClick={() => void apply()} data-testid="copy-settings-apply">Copy settings…</button>
      </>
    }>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Copies the sets, stat goals, weights, damage mix and search options. It copies all of them or none: if something does not fit the other character it is not applied, and you see what did not fit.</p>
        <SearchSelect value={target} onChange={setTarget} ariaLabel="Copy to character" testId="copy-settings-target" placeholder="Choose a character…" options={[{ value: '', label: 'Choose a character…' }, ...choices.map((c) => ({ value: c.id, label: c.name }))]} />
        {plan && plan.blockers.length > 0 && (
          <Callout kind="bad" title="Nothing was copied: some settings do not fit">
            <ul style={{ margin: 0, paddingLeft: 18 }} data-testid="copy-settings-blockers">{plan.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            <span className="small">Change those on {from.name} (or remove them) and try again.</span>
          </Callout>
        )}
        {plan?.config && old && (
          <div className="stack tight" data-testid="copy-settings-ready">
            <span className="small">{tname}'s settings now: {old.summary}. They will be replaced when you copy.</span>
            {plan.notes.map((n) => <span key={n} className="tiny muted">{n}</span>)}
          </div>
        )}
      </div>
    </Modal>
  );
}

function StatusBanner({ run, onAnySets, onAllowBroken }: { run: StoredRun; onAnySets?(): void; onAllowBroken?(): void }) {
  const r = run.report;
  const advanced = useAdvanced();
  const skipped = Object.values(r.skippedBySlot ?? {}).reduce((a, b) => a + (b ?? 0), 0);
  const empty = r.emptySlots?.length ? ` No eligible ${r.emptySlots.join(', ')} fragment, so that slot is empty in every result.` : '';
  const s = `${r.nodes.toLocaleString()} partial builds checked of ${r.combinations.toLocaleString(undefined, { maximumFractionDigits: 0 })} combinations in ${(r.elapsedMs / 1000).toFixed(2)} s${skipped ? `; ${skipped.toLocaleString()} fragments skipped because enough others are at least as good in every stat that matters (this cannot change the top results)` : ''}`;
  const searchDetails = (
    <details key={String(advanced)} className="calm-details small" open={advanced} data-testid="opt-result-search-details">
      <summary>Search details</summary>
      <div>{s}.</div>
    </details>
  );
  if (run.closest) return <Callout kind="warn" title="No build reached every stat goal">Builds that miss your stat goals by the least come first. If two are equally close, the higher score comes first. Required sets are still included. Loosen the stat goals to see builds that meet them.{searchDetails}</Callout>;
  // Calmer Optimizer (5.0.135): one plain sentence; the search counts follow only with Show advanced details.
  // the owner 2026-12-11: no "Proven optimal" box; the count and Finished in the progress line say enough. Only an empty slot is worth a note.
  if (r.status === 'complete' && r.proven) return empty ? <Callout kind="info" title="Empty slot">{empty.trim()}</Callout> : null;
  if (r.status === 'complete') return <Callout kind="info" title="Finished searching the limited selection">The search skipped some eligible fragments to run faster. Set the fragment limit per slot to 0 (Search, Advanced) to search all eligible fragments.{searchDetails}</Callout>;
  if (r.status === 'infeasible')
    return (
      <Callout kind="bad" title={run.setExplain?.length ? 'No build has the required set effects' : 'No build satisfies the settings'}>
        <div className="stack tight" data-testid="opt-infeasible">
          <span>{r.proven ? 'None of the fragments allowed by your filters can make a build that meets all these requirements.' : ''} {run.setExplain?.length ? 'Nothing else is shown in their place.' : 'Loosen stat goals or set requirements, or allow more fragments.'}</span>
          {run.setExplain?.length ? (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {run.setExplain.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : null}
          {(onAnySets || onAllowBroken) && (
            <span className="row wrap" style={{ gap: 8 }}>
              {onAllowBroken && (
                <button className="btn sm" onClick={onAllowBroken}>
                  Allow broken sets
                </button>
              )}
              {onAnySets && (
                <button className="btn sm" onClick={onAnySets} data-testid="opt-try-any-sets">
                  Search with any sets instead
                </button>
              )}
            </span>
          )}
        </div>
      </Callout>
    );
  const why = r.status === 'time-limit' ? 'Stopped at the time limit' : r.status === 'node-limit' ? 'Stopped at the search limit' : 'Stopped by you';
  return (
    <Callout kind="warn" title={`${why} - best found so far`}>
      These are the best builds found so far. Others may be better. {r.status === 'time-limit' ? 'Allow more time, or search ' : 'Try searching '}fewer pieces by adding filters (main stats, sets, min level) or setting a fragment limit per slot.{searchDetails}
    </Callout>
  );
}

/** Whether the Details below the results grid are open (5.0.137: open by default; kept for the session). */
let detailsOpenMemory = true;

function Results(props: { outdated: boolean; characterId: string; run: StoredRun; onCompare(i: number): void; onCompareKeys(left: string, right: string): void; toast: (t: string, k?: 'info' | 'success' | 'warning' | 'error') => void; onAnySets?(): void; onAllowBroken?(): void }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const equipPartner = useApp((s) => s.equipPartner);
  const confirm = useUi((s) => s.confirm);
  const current = useBuild(props.characterId);
  const rating = useRatingContext(props.characterId);
  const cfg = useOptimizerConfig(props.characterId);
  const objective = useObjective(props.characterId);
  const inventory = useApp((s) => s.account.inventory);
  const r = props.run.report;
  // 5.0.141: the stat view (session only, opens on In combat): the stat columns and the player's own stat goals read this layer; the score is always In combat.
  const statView = useStatView();
  const prepared = usePrepared(props.characterId, props.run.partnerInstanceId);
  const ch = gd.characterById[props.characterId];
  // 5.0.137: one flat row per result, computed once per run (see resultRows), shown in a sortable grid; the selected row is pinned on top.
  const rows = useMemo(
    () => resultRows(r, { gd, characterId: props.characterId, prepared, objective, cfg, inventory, equipped: current.equipped, currentScore: current.score, layer: statView }, current.unit),
    [r, gd, props.characterId, prepared, objective, cfg, inventory, current.equipped, current.score, current.unit, statView],
  );
  const showHits = hasHitNumbers(objective);
  // 5.0.138: the Build CV column only where Crit Chance counts by an average (same condition as the Crit balance tile and the crit line of the roll table).
  const showCv = critChanceCounts(objective);
  const columns = useMemo(() => resultColumns(ch.attribute, showHits, current.unit, showCv, statView), [ch.attribute, showHits, current.unit, showCv, statView]);
  // Sort is for this session only (memory, not saved).
  const [sort, setSort] = useState<GridSort>(DEFAULT_SORT);
  const shown = useMemo(() => sortedRows(rows, columns, sort), [rows, columns, sort]);
  // The selected row (by search index); the first one is selected after a run. Up/Down move it through the rows as shown.
  const [sel, setSel] = useState<number | null>(0);
  // Compare checkboxes (the owner, 2026-11-27): tick one result = against your current build, tick two = against each other (a third tick drops the oldest).
  const [ticked, setTicked] = useState<number[]>([]);
  useEffect(() => { setSel(0); setTicked([]); }, [props.run]);
  const tick = (i: number) => setTicked((t) => (t.includes(i) ? t.filter((x) => x !== i) : [...t, i].slice(-2)));
  // Details below the grid: open by default, and the player's choice is remembered until the app closes (not saved).
  const [detailsOpen, setDetailsOpen] = useState(detailsOpenMemory);
  const setDetails = (open: boolean) => { detailsOpenMemory = open; setDetailsOpen(open); };
  const detailsRef = useRef<HTMLDivElement>(null);
  const [scrollTick, setScrollTick] = useState(0);
  useEffect(() => {
    // The "i" cell of a row: bring the Details into view (the grid itself keeps its size).
    if (scrollTick > 0) detailsRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [scrollTick]);
  const selRow = sel !== null ? rows[sel] ?? null : null;
  const sortCol = columns.find((c) => c.key === sort.key);
  const tried = props.run.partnerInstanceId;
  const triedInst = tried ? account.partners.find((p) => p.id === tried) ?? null : null;
  const triedDef = triedInst ? gd.partnerById[triedInst.partnerId] : null;
  const equippedId = account.characters[props.characterId]?.partnerInstanceId ?? null;
  // Without a partner also leaves out manual partner stats, so it differs from a character that has only those.
  const manualOnly = equippedId === null && hasManualPartnerStats(account.characters[props.characterId]?.partner ?? { name: '', atk: 0, def: 0, hp: 0, atkPct: 0, defPct: 0, hpPct: 0, critRate: 0, critDmg: 0 });
  return (
    <>
      {!props.outdated && <StatusBanner run={props.run} onAnySets={props.onAnySets} onAllowBroken={props.onAllowBroken} />}
      {tried !== undefined && (tried !== equippedId || (tried === null && manualOnly)) && (
        <Callout kind="info" title="Scored with a different partner">
          <span className="row wrap" style={{ gap: 8 }}>
            <PartnerAvatar partnerId={triedDef?.id ?? null} size={28} />
            <span>
              These builds (and the score differences) assume {triedDef ? `${triedDef.name} (Lv ${triedInst!.level}, E${triedInst!.limitBreak})` : 'no partner'} instead of {manualOnly && !triedDef ? 'the manual partner stats' : 'the partner'} {gd.characterById[props.characterId].name} has now. Equipping a build does not change the partner.
            </span>
            {triedInst && (
              <button
                className="btn sm"
                data-testid="result-equip-partner"
                disabled={props.outdated}
                onClick={async () => {
                  if (await confirm({ title: `Equip ${triedDef!.name} on ${gd.characterById[props.characterId].name}?`, body: 'Changes the equipped partner. Your fragments are not changed.', confirmLabel: 'Equip partner' })) {
                    equipPartner(props.characterId, triedInst.id, true);
                    props.toast(`${triedDef!.name} equipped.`, 'success');
                  }
                }}
              >
                Equip {triedDef?.name} too
              </button>
            )}
          </span>
        </Callout>
      )}
      {/* The pinned strip is sticky only inside this wrapper (strip + grid), so it never covers the Details below. */}
      <div className="opt-results-main">
      {selRow && (
        <SelectedBuild row={selRow} characterId={props.characterId} outdated={props.outdated} closest={props.run.closest} partnerOverride={props.run.partnerInstanceId} unit={current.unit} currentScore={current.score} rating={rating} onCompare={() => props.onCompare(selRow.index)} detailsOpen={detailsOpen} onToggleDetails={() => setDetails(!detailsOpen)} />
      )}
      {/* Q19: Up/Down moves the selected row through the grid as shown; Enter compares it with the current build. */}
      <div
        tabIndex={0}
        role="group"
        aria-label="Results. Use Up and Down to move, Enter to compare with your current build."
        className="kb-results opt-kb"
        data-testid="opt-results-kb"
        onKeyDown={(e) => {
          const el = e.target as HTMLElement;
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (el !== e.currentTarget && el.closest('button, input, select, textarea, a')) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!shown.length) return;
            const at = sel === null ? -1 : shown.findIndex((x) => x.index === sel);
            const next = e.key === 'ArrowDown' ? Math.min(shown.length - 1, at + 1) : Math.max(0, (at < 0 ? 1 : at) - 1);
            setSel(shown[next].index);
          } else if (e.key === 'Enter' && sel !== null && sel < rows.length && !props.outdated) {
            e.preventDefault();
            props.onCompare(sel);
          }
        }}
      >
      {ticked.length > 0 && (
        <div className="row opt-compare-bar" data-testid="opt-compare-bar">
          <span className="small">
            {ticked.length === 1 ? `Result #${ticked[0] + 1} against your current build` : `Result #${ticked[0] + 1} against result #${ticked[1] + 1}`}
          </span>
          <button
            className="btn sm primary"
            disabled={props.outdated}
            onClick={() => (ticked.length === 1 ? props.onCompare(ticked[0]) : props.onCompareKeys(`result:${ticked[0]}`, `result:${ticked[1]}`))}
            data-testid="opt-compare-go"
          >
            Compare
          </button>
          <button className="btn sm ghost" onClick={() => setTicked([])}>Clear</button>
        </div>
      )}
      {rows.length > 0 && (
        <>
          <div className="tiny muted rg-note" data-testid="opt-suggestions-note">
            These builds are suggestions. The Optimizer ranks them by {suggestionsModel(objective)}, with the bonuses you count. Real fights add card order, stacks, enemy mechanics and team buffs, so a build a little lower in the list can play better. Treat the top results as a strong starting point and use your own judgement for the final pick.{' '}
            <InfoTip>Count your relics and combat bonuses (In combat) so crit is judged at its real value; near 100% Crit Chance, Crit DMG is worth more.</InfoTip>
          </div>
          <div className="tiny muted rg-note" data-testid="opt-grid-count">
            {rows.length === 1 ? '1 build' : `${rows.length} builds`}. Click a row to pin it on top. Click a heading to sort.
            {props.run.restored && rows.length >= LAST_RUN_RESULTS && (props.run.topN ?? 0) > rows.length ? ' After a restart the last run shows its top 10.' : ''}
          </div>
          {sort.key !== 'rank' && sortCol && (
            <div className="tiny muted rg-note" data-testid="opt-sort-note">
              Sorted by {sortCol.label}. {props.run.closest ? "# is the search's rank (it counts how far each build is from your stat goals)." : "# is the search's rank by Score."}
            </div>
          )}
          <ResultsGrid rows={shown} allRows={rows} columns={columns} sort={sort} onSort={(k) => setSort((s) => nextSort(s, k))} selected={sel} onSelect={setSel} ticked={ticked} onTick={tick} unit={current.unit} closest={props.run.closest} resetKey={props.run.ranAt} onDetails={(i) => { setSel(i); setDetails(true); setScrollTick((t) => t + 1); }} />
        </>
      )}
      </div>
      </div>
      {/* 5.0.137: Details of the selected build sit below the grid (open by default; the choice is kept for the session). The grid keeps its height; the results column scrolls to them. */}
      {selRow && detailsOpen && (
        <div ref={detailsRef} className="opt-details" data-testid="opt-details-area">
          <BuildDetails row={selRow} characterId={props.characterId} partnerOverride={props.run.partnerInstanceId} stale={props.outdated || selRow.missing} />
        </div>
      )}
      <p className="tiny faint" data-testid="opt-results-kept">
        {props.run.restored
          ? `Last run from ${new Date(props.run.ranAt).toLocaleString()}, kept from an earlier session (best ${LAST_RUN_RESULTS} shown at most). Save the ones you like with Save build. Character: ${gd.characterById[props.characterId].name}.`
          : `Your last run is kept for this profile until you run again (best ${LAST_RUN_RESULTS}); save the ones you like with Save build. Character: ${gd.characterById[props.characterId].name}.`}
      </p>
    </>
  );
}
