import { SectionTabs } from '../components/SectionTabs';
import { presetLabel, presetGroup } from '../../domain/buildPresets';
import { ArrowLeft, ChevronLeft, ChevronRight, Calculator, Copy, Image as ImageIcon, PenLine, Plus, Save, Star, Trash2, UserMinus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buildRank, statValueModel } from '../../domain/calc/buildRank';
import { switchPresetConfig } from '../../domain/calc/accountRanks';
import { checkedValue, effectValue, relicPctWorthOf, finalStatOfTarget, type Potential7Effect } from '../../domain/calc/kit';
import { checkConstraints, effectiveUptime, uptimeFor } from '../../domain/calc/objectives';
import { enabledConstraints, setOptionFromProfile } from '../../domain/optimizer/prepare';
import { SLOT_IDS, type FinalStatId, type SetOption, type SlotId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { SetsSummary, SlotGrid, StatsTable } from '../components/BuildPanel';
import { gradeName, nextStepText } from '../../domain/calc/gradeGoals';
import { PlayStylePicker } from '../components/PlayStylePicker';
import { SearchSelect } from '../components/SearchSelect';
import { kindForStyleGoal } from '../../domain/playStyles';
import { AttrDot, Avatar, BuildRankBadge, Callout, gameBarText, rollLuckText, usefulRollsTitle, ClassTag, Empty, ExternalLink, InfoTip, NumberInput, Stars, Toggle } from '../components/common';
import { GameGuide } from '../components/GameGuide';
import { SuggestedRelicsPanel } from '../components/SuggestedRelicsPanel';
import { CharacterRankHelp } from '../components/CharacterListExtras';
import { SaveDataCard } from '../components/SaveDataCard';
import { ScoreWhy, useRollRows } from '../components/ScoreWhy';
import { NeedsNext } from '../components/NeedsNext';
import { LockBuildButton } from '../components/LockBuildButton';
import { FragmentEditor } from '../components/FragmentEditor';
import { PortraitPicker } from '../components/PortraitPicker';
import { CurrentPartnerCard } from '../components/Partners';
import { ShowcaseDialog } from '../components/ShowcaseDialog';
import { ProfileEditor, ProfileView } from '../components/Profiles';
import { SlotPicker } from '../components/SlotPicker';
import { fmtScore, FINAL_LABEL } from '../format';
import { feedNote, sourceSite, sourcesFeeding } from '../../domain/teams/sourcesFeeding';
import { LoadoutCard } from './LoadoutsPage';
import { useActiveProfile, useBuild, useCharState, useOptimizerConfig, usePrepared, useProfiles } from '../hooks';
import { CharacterCards } from '../components/CharacterCards';
import { CharacterStrip } from '../components/CharacterStrip';
import { FoldRow } from '../components/FoldRow';
import { useStatView } from '../statView';

type Tab = 'build' | 'cards' | 'recs' | 'settings' | 'loadouts';

const SECTIONS: { value: Tab; label: string; testId?: string }[] = [
  { value: 'build', label: 'Build & stats', testId: 'tab-build' },
  { value: 'cards', label: 'Cards', testId: 'tab-cards' },
  { value: 'recs', label: 'Recommendations', testId: 'tab-recs' },
  { value: 'settings', label: 'Character settings', testId: 'tab-settings' },
  { value: 'loadouts', label: 'Saved builds', testId: 'tab-loadouts' },
];

export function CharacterPage() {
  const characterId = useUi((s) => s.characterId);
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  const [tab, setTab] = useState<Tab>('build');
  const ch = characterId ? gd.characterById[characterId] : null;
  if (!ch) {
    return (
      <div className="page">
        <Empty title="No character selected" actions={<button className="btn" onClick={() => go('characters')}>Choose a character</button>} />
      </div>
    );
  }
  return <CharacterView key={ch.id} characterId={ch.id} tab={tab} setTab={setTab} />;
}

function CharacterView({ characterId, tab, setTab }: { characterId: string; tab: Tab; setTab(tab: Tab): void }) {
  const gd = useApp((s) => s.gd);
  const ch = gd.characterById[characterId];
  const st = useCharState(characterId);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const markRecent = useApp((s) => s.markRecentCharacter);
  const go = useUi((s) => s.go);
  const browseOrder = useUi(s => s.characterBrowseOrder);
  const order = useMemo(() => {
    const known = [...new Set(browseOrder)].filter(id => gd.characterById[id]);
    return known.includes(characterId) ? known : [...gd.characters].sort((a, b) => a.name.localeCompare(b.name)).map(c => c.id);
  }, [browseOrder, gd, characterId]);
  const index = order.indexOf(characterId);
  const previous = gd.characterById[order[index - 1]];
  const next = gd.characterById[order[index + 1]];
  const [showcase, setShowcase] = useState(false);
  useEffect(() => markRecent(characterId), [characterId, markRecent]);
  useEffect(() => {
    const controls = 'input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"], [role="slider"], [role="spinbutton"], [role="tablist"], [role="listbox"], [role="menu"], [role="tree"], [role="grid"], summary, .seg';
    const inControl = (target: EventTarget | null) => target instanceof Element && !!target.closest(controls);
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (inControl(event.target) || inControl(document.activeElement)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open], [role="menu"], [role="listbox"], .popover-panel')) return;
      const target = event.key === 'ArrowLeft' ? previous : next;
      if (!target) return;
      event.preventDefault();
      go('character', { characterId: target.id, browseOrder: order });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previous, next, order, go]);

  return (
    <div className="page" data-testid="page-character">
      <CharacterStrip characterId={characterId} onSelect={(id) => go('character', { characterId: id, browseOrder: order })} />
      <div className="page-head character-page-head">
        {/* Back always returns to the Characters list (go('characters')), so its label says so. */}
        <button className="btn back-btn" onClick={() => go('characters')} title="Back to characters" aria-label="Characters" data-testid="char-back">
          <ArrowLeft size={16} /> Characters
        </button>
        <div className="character-navigation" role="group" aria-label="Browse characters">
          <button className="btn ghost icon" aria-label="Previous character" aria-keyshortcuts="ArrowLeft" title={previous ? `Previous character: ${previous.name} (Left arrow)` : 'First character in this list'} disabled={!previous} onClick={() => previous && go('character', { characterId: previous.id, browseOrder: order })} data-testid="char-previous">
            <ChevronLeft size={17} />
          </button>
          <PortraitPicker characterId={characterId}>
            <Avatar character={ch} size={64} />
          </PortraitPicker>
          <button className="btn ghost icon" aria-label="Next character" aria-keyshortcuts="ArrowRight" title={next ? `Next character: ${next.name} (Right arrow)` : 'Last character in this list'} disabled={!next} onClick={() => next && go('character', { characterId: next.id, browseOrder: order })} data-testid="char-next">
            <ChevronRight size={17} />
          </button>
        </div>
        <div className="character-identity">
          <div className="character-heading">
            <h1 className="row" style={{ gap: 10 }}>
              {ch.name} <Stars n={ch.rarity} />
            </h1>

          </div>
          <p className="row wrap" style={{ gap: 12 }}>
            <span className="row" style={{ gap: 5 }}>
              <AttrDot attr={ch.attribute} /> {gd.attributes.find((a) => a.id === ch.attribute)?.name}
            </span>
            <ClassTag cls={ch.class} />
            {ch.faction && <span>{ch.faction}</span>}
            {st.level !== null && (
              <span className="muted" title="Base stats follow this level and Promotion (from Sync from game or the Checker)" data-testid="char-level">
                Lv {st.level}
                {st.promotion !== null ? ` · Promotion ${st.promotion}` : ''}
              </span>
            )}
            {st.synchronized && (
              <span className="badge info" title="Protos Synchronization is on in the game: level and Potentials count at least at the synchronization stage (the game uses the higher of its own and the stage's values)." data-testid="char-synchronized">
                Synchronized
              </span>
            )}
          </p>
        </div>
        <div className="actions character-actions">
          <Toggle checked={st.owned} onChange={(v) => updateCharacter(characterId, { owned: v })} label="Owned" testId="owned-toggle" />
          <LockBuildButton characterId={characterId} />
          <EgoSelect characterId={characterId} />
          <button className="btn" onClick={() => updateCharacter(characterId, { favorite: !st.favorite })} title="Favorite">
            <Star size={15} fill={st.favorite ? 'currentColor' : 'none'} style={{ color: st.favorite ? 'var(--legendary)' : undefined }} />
          </button>
          <button className="btn" onClick={() => setShowcase(true)} data-testid="char-showcase">
            <ImageIcon size={15} /> Showcase PNG
          </button>
          <button className="btn primary" onClick={() => go('optimizer', { characterId })} data-testid="char-optimize">
            <Calculator size={15} /> Optimize
          </button>
        </div>
      </div>
      {ch.dataGaps && !ch.baseStats && !st.baseStats && (
        <div style={{ marginBottom: 14 }}>
          <Callout kind="warn" title="Missing published data">
            {ch.dataGaps.map((g) => (
              <div key={g}>{g}</div>
            ))}
            <a href="#" onClick={(e) => (e.preventDefault(), setTab('settings'))}>
              Enter base stats
            </a>
          </Callout>
        </div>
      )}
      <SectionTabs label="Character sections" value={tab} onChange={setTab} options={SECTIONS}>
        {tab === 'build' && <BuildTab characterId={characterId} />}
        {tab === 'cards' && <CharacterCards characterId={characterId} />}
        {tab === 'recs' && <RecsTab characterId={characterId} />}
        {tab === 'settings' && <SettingsTab characterId={characterId} />}
        {tab === 'loadouts' && <CharacterLoadouts characterId={characterId} />}
      </SectionTabs>
      {showcase && <ShowcaseDialog characterId={characterId} onClose={() => setShowcase(false)} />}
    </div>
  );
}

function BuildTab({ characterId }: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const ch = gd.characterById[characterId];
  const build = useBuild(characterId);
  const profile = useActiveProfile(characterId);
  const cfg = useOptimizerConfig(characterId);
  const unequipAll = useApp((s) => s.unequipAll);
  const saveLoadout = useApp((s) => s.saveLoadout);
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const go = useUi((s) => s.go);
  const [picker, setPicker] = useState<SlotId | null>(null);
  const [entry, setEntry] = useState<SlotId[] | null>(null);
  const statView = useStatView();
  const targets = useMemo(() => enabledConstraints(cfg, statView), [cfg, statView]);
  const cons = checkConstraints(build.stats.finals, targets, build.stats.screenFinals);
  const gdFull = useApp((s) => s.gd);
  // The stat-value model behind the build rank (its standard build).
  const valueModel = useMemo(() => statValueModel(gdFull, build.prepared, cfg.objective, profile), [gdFull, build.prepared, cfg.objective, profile]);
  const rank = useMemo(
    () => (build.frags.length ? buildRank(gdFull, build.prepared, cfg.objective, profile, targets, build.frags, valueModel) : null),
    [gdFull, build.prepared, build.frags, cfg, profile, valueModel, targets],
  );
  // The roll rows are worked out once and shared by "How this is scored" and "What this build needs next".
  const rollRows = useRollRows(gd, build.prepared, build.stats, cfg.objective);
  const emptySlots = SLOT_IDS.filter((s) => !build.equipped[s]);
  // Combat-only bonuses this build's score includes (goals that use them), with how often they apply.
  const combatCounted =
    cfg.objective.kind === 'shield' || cfg.objective.kind === 'hp'
      ? []
      : [
          ...build.stats.sets.active.flatMap((a) =>
            a.effects.flatMap((e, i) => {
              const u = e.kind === 'stat' ? 0 : uptimeFor(cfg.objective, a.setId, i, e.defaultUptime);
              return u > 0 && e.kind !== 'stat' ? [`${gd.setById[a.setId]?.name ?? a.setId} ${e.kind === 'conditionalStat' ? `+${e.value}% ${FINAL_LABEL[e.stat as FinalStatId] ?? e.stat}` : `+${e.value}% damage`} at ${Math.round(u * 100)}%`] : [];
            }),
          ),
          ...build.prepared.combatBonuses.flatMap((b) => {
            // Same rule as the score: Fully buffed counts a bonus that is on at 100%.
            const u = effectiveUptime(cfg.objective, cfg.objective.uptimes[b.key] ?? b.defaultUptime);
            return u > 0 ? [`${b.partnerName} +${b.value}% ${FINAL_LABEL[b.stat]} at ${Math.round(u * 100)}%`] : [];
          }),
        ];

  return (
    <>
    <div data-testid="char-build-rows">
      <FoldRow id="char.fragments" title="Fragments & partner" cols="wide-first">
        <div className="card">
          <div className="card-head">
            <h2>Equipped Memory Fragments</h2>
            <div className="actions">
              <button className="btn sm" onClick={() => setEntry(emptySlots.length ? emptySlots : [...SLOT_IDS])} data-testid="enter-build">
                <PenLine size={13} /> {emptySlots.length ? `Enter ${emptySlots.length} equipped fragment${emptySlots.length === 1 ? '' : 's'} from the game` : 'Re-enter all fragments'}
              </button>
              <button
                className="btn sm"
                disabled={build.frags.length === 0}
                onClick={() => {
                  const slots = Object.fromEntries(build.frags.map((f) => [f.slot, f.id]));
                  saveLoadout(characterId, `${ch.name} ${new Date().toLocaleDateString()}`, slots, 'snapshot');
                  toast('Current build saved (Saved builds tab).', 'success');
                }}
              >
                <Save size={13} /> Save build
              </button>
              <button
                className="btn sm"
                disabled={build.frags.length === 0}
                onClick={async () => {
                  if (await confirm({ title: `Unequip all of ${ch.name}'s fragments?`, body: 'The fragments stay in your inventory. You can undo with Ctrl+Z.', confirmLabel: 'Unequip all' })) unequipAll(characterId);
                }}
              >
                <UserMinus size={13} /> Unequip all
              </button>
            </div>
          </div>
          <p className="small muted" style={{ margin: '0 0 10px' }}>
            Choose a slot to pick a fragment from Inventory.{emptySlots.length > 0 && ' You can also enter missing pieces by hand from the game screen.'}
          </p>
          <SlotGrid equipped={build.equipped} onSlotClick={setPicker} rate={(f) => rank?.pieceRatings[f.id] ?? null} ratedFor={characterId} />
        </div>
        <CurrentPartnerCard characterId={characterId} />
      </FoldRow>
      <FoldRow id="char.relics" title="Relics & set effects" cols="wide-first">
        <div className="stack" style={{ gap: 14 }} data-testid="char-relics-stack">
          <SaveDataCard characterId={characterId} />
          <SuggestedRelicsPanel characterId={characterId} />
        </div>
        <div className="card">
          <h2>Set effects</h2>
          <SetsSummary sets={build.stats.sets} />
        </div>
      </FoldRow>
      <FoldRow id="char.stats" title="Stats & score" cols="even">
        <div className="card">
          <div className="card-head">
            <h2>Character-screen stats</h2>
            <InfoTip>Calculated from your base stats, potentials, partner, Affinity, other bonuses and equipped fragments (checked against the game's Stats tab). "Game screen" estimates that tab, with small rounding differences possible; "Before combat" (shown when Save Data relics count) adds those relics, and Potential 7 stat goals are checked there; "In combat" adds partner % passives and your manual bonuses, and is what scores and the optimizer use. Click a row to see how it was computed. Combat-only bonuses (set effects such as Sanguine Thorn's Crit DMG, and partner effects such as Emilie's Crit Chance) are not in these two columns: "Fully buffed" shows the stats with all of them switched on (ideal conditions), and scores add them at how often they apply (Optimizer → Combat-only bonuses).</InfoTip>
          </div>
          {build.stats.warnings.map((w) => (
            <Callout key={w} kind="warn">
              {w}
            </Callout>
          ))}
          <div className="tbl-scroll" data-testid="char-stats-scroll"><StatsTable stats={build.stats} attribute={ch.attribute} constraints={targets} partnerBonuses={build.prepared.combatBonuses} relicLines={build.prepared.relicLines} relicPctWorth={relicPctWorthOf(build.prepared)} characterId={ch.id} /></div>
        </div>
        <div className="card">
          <div className="card-head">
            <h2>Build score</h2>
          </div>
          <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
            <span style={{ fontSize: 26, fontWeight: 700 }} className="num" data-testid="build-score">
              {fmtScore(build.score, build.unit)}
            </span>
            <span className="muted">
              {build.unit}
            </span>
          </div>
          {rank && (
            <div className="row wrap" style={{ gap: 8, rowGap: 2, marginTop: 6 }} data-testid="char-build-rank">
              <span className="small">Build rank</span>
              <CharacterRankHelp characterId={characterId} rank={rank}>
                <BuildRankBadge r={rank} height={22} showPercent />
              </CharacterRankHelp>
              <span className="small muted">
                {/* 5.0.127 (the owner): no build-share wording, as on the Dashboard; only the next step. */}
                {rank.nextAt !== null ? `Next rank at ${rank.nextAt}%` : ''}
              </span>
              <span className="small muted" data-testid="char-grade-name">· {gradeName(rank)}</span>
              {rank.usefulRolls !== null && (
                <span className="small" data-testid="char-useful-rolls" title={usefulRollsTitle(rank)}>
                  · <b className="num">{rank.usefulRolls}</b> useful rolls
                  <span className="muted"> (recommended build: {rank.standardUsefulRolls})</span>
                </span>
              )}
              {rank.gameBar && (
                <span className={`small ${rank.gameBar.met ? '' : 'muted'}`} data-testid="char-game-bar">
                  · {rank.gameBar.met ? '✓ ' : ''}{gameBarText(rank)}
                </span>
              )}
            </div>
          )}
          {rank && (
            <p className="small" style={{ margin: '4px 0 0' }} data-testid="char-next-step">
              <b>Next:</b> {nextStepText(rank)}
            </p>
          )}
          {/* 5.0.133 calmer look: how the score is made is one click away instead of always on screen. */}
          <details className="calm-details" style={{ margin: '8px 0' }} data-testid="char-score-details">
            <summary className="small muted">How this is scored</summary>
            <p className="small muted" style={{ margin: '6px 0 0' }}>
              Optimize for: <b>{{ weighted: 'Weighted stats', damage: 'Damage', shield: 'Shield / Heal', hp: 'Max HP' }[cfg.objective.kind]}</b>. Change it in the optimizer; the score and rank here use the same settings.
            </p>
            <ScoreWhy stats={build.stats} objective={cfg.objective} rank={rank} profile={profile} name={ch.name} rows={rollRows} />
            {rank?.rollLuck && (
              <p className="small muted" style={{ margin: '4px 0 0' }} data-testid="char-roll-luck">
                {rollLuckText(rank)}
              </p>
            )}
            {combatCounted.length > 0 && (
              <p className="small muted" style={{ margin: '4px 0 0' }} data-testid="combat-counted">
                Combat-only bonuses counted: {combatCounted.join('; ')}.
              </p>
            )}
          </details>
          {build.frags.length > 0 && (
            <div data-testid="character-needs-next">
              <p className="small muted" style={{ margin: '0 0 4px' }}>For the pieces worn now</p>
              <NeedsNext rows={rollRows} objective={cfg.objective} rank={rank} goalCount={targets.length} profile={profile} />
            </div>
          )}
          {targets.length > 0 && (
            <div className="stack tight">
              {cons.details.map((d, i) => (
                <div key={`${d.stat}-${i}`} className="row small" data-testid={`goal-row-${i}`}>
                  <span className={`badge ${d.ok ? 'ok' : d.optional ? 'warn' : 'bad'}`}>{d.ok ? 'met' : 'not met'}</span>
                  {FINAL_LABEL[d.stat]} {d.min !== undefined ? `≥ ${d.min}` : ''} {d.max !== undefined ? `≤ ${d.max}` : ''} (now {d.value.toFixed(1)}{d.basis === 'screen' ? ', before combat' : ''})
                  {d.optional && <span className="tiny muted">optional, for S</span>}
                  {d.nearThreshold && <span className="badge warn">within 1 point - rounding in game may differ</span>}
                </div>
              ))}
            </div>
          )}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn sm" onClick={() => go('optimizer', { characterId })}>
              Find better builds
            </button>
            <button className="btn sm" onClick={() => go('compare', { characterId, compare: { characterId, left: 'current', right: 'current' } })}>
              Compare
            </button>
          </div>
        </div>
      </FoldRow>
      {picker && <SlotPicker characterId={characterId} slot={picker} onClose={() => setPicker(null)} />}
      {entry && <FragmentEditor sequence={entry} equipTo={characterId} onClose={() => setEntry(null)} />}
    </div>
    </>
  );
}

function RecsTab({ characterId }: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const profiles = useProfiles(characterId);
  const st = useCharState(characterId);
  const active = useActiveProfile(characterId);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const deleteCustomProfile = useApp((s) => s.deleteCustomProfile);
  const setOptimizerConfig = useApp((s) => s.setOptimizerConfig);
  const cfg = useOptimizerConfig(characterId);
  const statView = useStatView();
  const settings = useApp((s) => s.account.settings);
  const build = useBuild(characterId);
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const go = useUi((s) => s.go);
  const [viewId, setViewId] = useState<string | null>(active?.id ?? null);
  const [editor, setEditor] = useState<{ base: typeof active; existing: typeof active } | null>(null);
  const view = profiles.find((p) => p.id === viewId) ?? active;
  const previewCfg = useMemo(
    () => view?.id === active?.id ? cfg : switchPresetConfig(gd, characterId, view, settings, cfg, active),
    [gd, characterId, view, active, cfg, settings],
  );
  const ranks = useMemo(() => {
    if (!build.frags.length || !view) return null;
    const current = buildRank(gd, build.prepared, cfg.objective, active, enabledConstraints(cfg, statView), build.frags);
    const preview = view.id === active?.id ? current : buildRank(gd, build.prepared, previewCfg.objective, view, enabledConstraints(previewCfg, statView), build.frags);
    return { current, preview };
  }, [gd, build.prepared, build.frags, cfg, active, view, previewCfg, statView]);

  const useSetOption = (o: SetOption) => {
    setOptimizerConfig(characterId, {
      ...cfg,
      setRequirement: { mode: 'options', options: [setOptionFromProfile(o)], allowBroken: false },
    });
    toast('Set requirement applied to the optimizer.', 'success');
    go('optimizer', { characterId });
  };

  return (
    <>
    <GameGuide characterId={characterId} />
    <div className="grid" style={{ gridTemplateColumns: '260px minmax(0, 1fr)', gap: 16 }}>
      <div className="card tight stack tight" style={{ alignSelf: 'start' }}>
        <div className="label">Recommended and alternative builds</div>
        {profiles.map((p) => (
          <button key={p.id} className={`nav-item ${view?.id === p.id ? 'active' : ''}`} onClick={() => setViewId(p.id)} style={{ whiteSpace: 'normal' }} data-testid="profile-item" data-profile-id={p.id}>
            <span className="grow">
              {presetLabel(p, profiles)}
              <span className="tiny muted" style={{ display: 'block' }}>
                {p.custom ? 'Custom' : "From the game's recommendation"}{!p.custom && presetGroup(p, profiles) === 'Alternative builds' ? ' - alternative' : ''}
                {st.activeProfileId === p.id || (!st.activeProfileId && active?.id === p.id) ? ' · active' : ''}
              </span>
            </span>
          </button>
        ))}
        <PlayStylePicker characterId={characterId} onMix={(mix, style) => { if (!active?.custom) setOptimizerConfig(characterId, { ...cfg, objective: { ...cfg.objective, kind: kindForStyleGoal(style.goal, cfg.objective.kind, active?.supportGoal), damageMix: { ...cfg.objective.damageMix, ...mix } } }); }} />
        <button className="btn sm" onClick={() => setEditor({ base: null, existing: null })}>
          <Plus size={13} /> New custom build type
        </button>
        <Callout kind="info" dismissKey="character-presets">Choose a recommended DPS or Support preset, or browse alternative builds. Use this build type applies its priorities and goals to the optimizer.</Callout>
        <p className="tiny muted" style={{ margin: 0 }} data-testid="recommendation-selection-mode">
          {st.activeProfileId ? 'Optimize roster keeps your selected recommendation.' : 'Optimize roster uses the recommended preset.'}
        </p>
        {st.activeProfileId && <button className="btn sm" data-testid="recommendation-allow-auto" onClick={() => updateCharacter(characterId, { automaticProfileId: null, activeProfileId: null })}>Use recommended preset</button>}
      </div>
      <div className="stack">
        {view ? (
          <div className="card">
            <div className="card-head">
              <h2>{presetLabel(view, profiles)}</h2>
              <div className="actions">
                {(active?.id !== view.id || !st.activeProfileId) && (
                  <button className="btn sm primary" onClick={() => {
                    setOptimizerConfig(characterId, previewCfg);
                    updateCharacter(characterId, { activeProfileId: view.id });
                  }} data-testid="set-active-profile">
                    Use this build type
                  </button>
                )}
                <button className="btn sm" onClick={() => setEditor({ base: view, existing: view.custom ? view : null })}>
                  <Copy size={13} /> {view.custom ? 'Edit' : 'Customize a copy'}
                </button>
                {view.custom && (
                  <button
                    className="btn sm danger"
                    onClick={async () => {
                      if (await confirm({ title: 'Delete custom build type?', body: `"${view.name}" will be removed. Sourced build types are not affected.`, confirmLabel: 'Delete', danger: true })) {
                        deleteCustomProfile(view.id);
                        setViewId(null);
                      }
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
            <div className="stack" style={{ marginBottom: 16 }} data-testid="recommendation-rank-preview" aria-live="polite">
              {ranks ? (
                <div className="row wrap" style={{ gap: 16 }}>
                  <span className="row wrap" data-testid="recommendation-current-rank">Active build: <BuildRankBadge r={ranks.current} showPercent /></span>
                  <span className="row wrap" data-testid="recommendation-preview-rank">This recommendation: <BuildRankBadge r={ranks.preview} showPercent /></span>
                </div>
              ) : <p className="small muted">Equip fragments in the app to preview their grade for this recommendation.</p>}
              <p className="small muted" style={{ margin: 0 }}>
                {view.id === active?.id
                  ? 'This build type is active. The grade uses your current optimizer settings.'
                  : 'Preview of your equipped fragments with this recommendation\'s defaults. Use this build type applies those optimizer defaults; your equipment stays the same.'}
              </p>
            </div>
            <ProfileView profile={view} onUseSetOption={useSetOption} />
          </div>
        ) : (
          <Empty title="No build types" />
        )}
        {profiles.filter((p) => !p.custom).length > 1 && <SourceComparison characterId={characterId} />}
      </div>
      {editor && <ProfileEditor characterId={characterId} base={editor.base} existing={editor.existing} onClose={() => setEditor(null)} onSaved={(id) => setViewId(id)} />}
    </div>
    </>
  );
}

function SourceComparison({ characterId }: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const profiles = useProfiles(characterId).filter((p) => !p.custom);
  const text = (pr: (typeof profiles)[number]['mainStats']['ideal']) => pr?.tiers.map((t, i) => `${i ? ` ${t.rel ?? '>'} ` : ''}${t.stats.map((s) => gd.statById[s].label).join(' = ')}`).join('') ?? '-';
  return (
    <div className="card">
      <h2>Where the sources agree and disagree</h2>
      <div style={{ overflowX: 'auto' }}>
      <table className="tbl">
        <thead>
          <tr>
            <th>Build type</th>
            <th>Ideal (IV)</th>
            <th>Desire (V)</th>
            <th>Imagination (VI)</th>
            <th>Sub-stats</th>
          </tr>
        </thead>
        <tbody>
          {profiles.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td>{text(p.mainStats.ideal)}</td>
              <td>{text(p.mainStats.desire)}</td>
              <td>{text(p.mainStats.imagination)}</td>
              <td className="small">{p.substats?.tiers.map((t, i) => `${i ? ` ${t.rel ?? '>'} ` : ''}${t.stats.map((s) => gd.statById[s].label).join(' = ')}`).join('')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>
        Disagreements are kept as separate build types. Choose one on the left, then press "Use this build type", or customize a copy.
      </p>
    </div>
  );
}

function SettingsTab({ characterId }: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const ch = gd.characterById[characterId];
  const st = useCharState(characterId);
  const update = useApp((s) => s.updateCharacter);
  const portrait = useApp((s) => s.portraits[characterId]);
  const refreshPortraits = useApp((s) => s.refreshPortraits);
  const toast = useUi((s) => s.toast);
  const [calib, setCalib] = useState<{ atk: number | null; def: number | null; hp: number | null }>({ atk: null, def: null, hp: null });
  const base = st.baseStats ?? (ch.baseStats ? { atk: ch.baseStats.atk, def: ch.baseStats.def, hp: ch.baseStats.hp } : null);
  const potentials = ch.potentials.filter((p) => p.stat);
  const peers = gd.characters.filter((c) => c.id !== ch.id && c.rarity === ch.rarity && c.class === ch.class && c.baseStats);
  // The equipped partner's flat stats, as the calculator uses them (subtracted when calibrating).
  const partnerFlat = usePrepared(characterId).partner;
  const feeding = useMemo(() => sourcesFeeding(gd, characterId), [gd, characterId]);

  // Draft values: only committed when all three are positive (the save format requires it).
  const [draft, setDraft] = useState<{ atk: number | null; def: number | null; hp: number | null }>(() => ({
    atk: st.baseStats?.atk ?? null,
    def: st.baseStats?.def ?? null,
    hp: st.baseStats?.hp ?? null,
  }));
  useEffect(() => {
    setDraft({ atk: st.baseStats?.atk ?? null, def: st.baseStats?.def ?? null, hp: st.baseStats?.hp ?? null });
  }, [st.baseStats]);
  const setBase = (key: 'atk' | 'def' | 'hp', v: number | null) => {
    const next = { ...draft, [key]: v };
    setDraft(next);
    if (next.atk && next.atk > 0 && next.def && next.def > 0 && next.hp && next.hp > 0) {
      update(characterId, { baseStats: { atk: next.atk, def: next.def, hp: next.hp } });
    }
  };
  const draftIncomplete = (draft.atk !== null || draft.def !== null || draft.hp !== null) && !(draft.atk! > 0 && draft.def! > 0 && draft.hp! > 0);

  return (
    <div className="grid cols-2">
      <div className="stack">
        <div className="card">
          <div className="card-head">
            <h2>Base stats</h2>
            <InfoTip>Base ATK/DEF/HP come from level and promotion, without partner or Affinity bonuses. Defaults are the level-60 values, checked against the game's own data. If your character is not level 60, or the game shows different numbers, enter your own: on the character's Stats tab, remove the partner and subtract the Affinity bonus from the white numbers.</InfoTip>
          </div>
          {ch.baseStats ? (
            <>
              <p className="small muted" data-testid="base-stats-source">
                Game data (level {ch.baseStats.level}): ATK {ch.baseStats.atk}, DEF {ch.baseStats.def}, HP {ch.baseStats.hp} - {ch.baseStats.sources.map((s) => gd.sourceById[s]?.name.split(' - ')[0] ?? s).join(' + ')}
                {ch.baseStats.confidence === 'estimate'
                  ? ' (estimate)'
                  : ch.baseStats.confidence === 'verified'
                    ? ch.baseStats.sources.includes('game-screens')
                      ? ' (measured in game, sources agree)'
                      : ' (sources agree)'
                    : ch.baseStats.confidence === 'unverified'
                      ? ' (sources disagree, see below)'
                      : ''}
                .
                {ch.level1Stats ? ` Level 1: ATK ${ch.level1Stats.atk}, DEF ${ch.level1Stats.def}, HP ${ch.level1Stats.hp}.` : ''}
              </p>
              {ch.dataGaps?.map((g) => (
                <p key={g} className="tiny warn-text" style={{ margin: '0 0 6px' }}>
                  {g}
                </p>
              ))}
              {ch.archiveStats && (
                <p className="tiny faint" style={{ margin: 0 }}>
                  Combatant Archive: level 1 ATK {ch.archiveStats.level1.atk}, DEF {ch.archiveStats.level1.def}, HP {ch.archiveStats.level1.hp}; max growth (level {ch.archiveStats.max.level}, Potential included) ATK {ch.archiveStats.max.atk}, DEF {ch.archiveStats.max.def}, HP {ch.archiveStats.max.hp}.
                </p>
              )}
            </>
          ) : (
            <Callout kind="warn">No source has published level-60 stats for {ch.name}. Enter yours below{ch.level1Stats ? ` (level 1 is listed as ATK ${ch.level1Stats.atk}, DEF ${ch.level1Stats.def}, HP ${ch.level1Stats.hp})` : ''}.</Callout>
          )}
          <div className="row wrap" style={{ marginTop: 8 }}>
            {(['atk', 'def', 'hp'] as const).map((k) => (
              <div className="field" key={k}>
                <label>{k.toUpperCase()}</label>
                <NumberInput value={draft[k]} placeholder={base ? String(base[k]) : 'enter'} onChange={(v) => setBase(k, v)} testId={`base-${k}`} invalid={draftIncomplete && !(draft[k]! > 0)} />
              </div>
            ))}
            {(st.baseStats || draftIncomplete) && (
              <button
                className="btn sm"
                style={{ alignSelf: 'flex-end' }}
                onClick={() => {
                  setDraft({ atk: null, def: null, hp: null });
                  update(characterId, { baseStats: null });
                }}
              >
                {ch.baseStats ? 'Use game data' : 'Clear'}
              </button>
            )}
          </div>
          {draftIncomplete && <p className="small warn-text">Enter all three values (each above 0) to use your own base stats.</p>}
          {st.baseStats?.note && <p className="small warn-text">{st.baseStats.note}</p>}
          <div className="sep" />
          <div className="label">Calibrate from the character screen</div>
          <p className="small muted">
            In the game, open the character's Stats → Detailed Stats and type the white numbers (before the green +). Nothing needs unequipping: the white number is the base plus the partner's flat stats plus Affinity, so the app subtracts the partner equipped here
            {partnerFlat.atk || partnerFlat.def || partnerFlat.hp ? ` (${partnerFlat.name || 'partner'}: +${partnerFlat.atk} / +${partnerFlat.def} / +${partnerFlat.hp})` : ' (none equipped)'} and your Affinity bonus. Equip the same partner here as in the game first.
          </p>
          <div className="row wrap">
            {(['atk', 'def', 'hp'] as const).map((k) => (
              <div className="field" key={k}>
                <label>White {k.toUpperCase()}</label>
                <NumberInput size="sm" value={calib[k]} onChange={(v) => setCalib({ ...calib, [k]: v })} />
              </div>
            ))}
            <button
              className="btn sm"
              style={{ alignSelf: 'flex-end' }}
              disabled={!calib.atk || !calib.def || !calib.hp}
              onClick={() => {
                const solve = (white: number, k: 'atk' | 'def' | 'hp') => white - st.affection[k] - partnerFlat[k];
                const next = { atk: solve(calib.atk!, 'atk'), def: solve(calib.def!, 'def'), hp: solve(calib.hp!, 'hp') };
                if (!(next.atk > 0 && next.def > 0 && next.hp > 0)) {
                  toast('Those values give a base stat of 0 or less; check the numbers, the partner and your Affinity bonuses.', 'error');
                  return;
                }
                update(characterId, { baseStats: { ...next, note: 'Calibrated from the character screen.' } });
                toast('Base stats calibrated.', 'success');
              }}
            >
              Calculate base stats
            </button>
          </div>
          {!ch.baseStats && peers.length > 0 && (
            <>
              <div className="sep" />
              <div className="label">Estimate from similar characters (not verified)</div>
              <p className="small muted">Other {ch.rarity}★ {ch.class}s with published level-60 stats. Characters of the same rarity and class often share stats, but not always.</p>
              <div className="stack tight">
                {peers.map((p) => (
                  <div key={p.id} className="row small">
                    <span className="grow">
                      {p.name}: ATK {p.baseStats!.atk}, DEF {p.baseStats!.def}, HP {p.baseStats!.hp}
                    </span>
                    <button
                      className="btn sm"
                      onClick={() => update(characterId, { baseStats: { atk: p.baseStats!.atk, def: p.baseStats!.def, hp: p.baseStats!.hp, note: `Estimated from ${p.name}. Check ${ch.name}'s stats in your game.` } })}
                    >
                      Use as estimate
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="card">
          <h2>Potential stat nodes</h2>
          {potentials.length === 0 && <p className="small muted">No stat-granting potentials are published for {ch.name}. Use "Other bonuses" if you know them.</p>}
          <div className="stack tight">
            {potentials.map((p) => (
              <div key={p.rank} className="row">
                <span className="grow">
                  {p.rank}: {p.name} <span className="muted small">({p.description})</span>
                </span>
                <select className="select sm" value={st.potentialLevels[p.rank] ?? 0} onChange={(e) => update(characterId, { potentialLevels: { ...st.potentialLevels, [p.rank]: Number(e.target.value) } })}>
                  {Array.from({ length: p.stat!.levels + 1 }, (_, i) => (
                    <option key={i} value={i}>
                      Lv {i} (+{(p.stat!.perLevel * i).toFixed(1)}%)
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <Potential7Row characterId={characterId} />
        </div>
      </div>
      <div className="stack">
        <div className="card">
          <h2>Affinity and other bonuses</h2>
          <p className="small muted">
            Affinity: pick the level on the character's heart (Affinity Bonus) screen and the bonus is filled in from the game's own table, or type the totals. They are added flat and are not multiplied by %.
          </p>
          <div className="row wrap">
            {gd.gameTables && (
              <div className="field">
                <label>Affinity level</label>
                <SearchSelect
                  size="sm"
                  ariaLabel="Affinity level"
                  testId="affinity-level"
                  value={String(gd.gameTables.affinity.findIndex((b) => b[0] === st.affection.atk && b[1] === st.affection.def && b[2] === st.affection.hp))}
                  onChange={(v) => {
                    const b = gd.gameTables!.affinity[Number(v)];
                    if (b) update(characterId, { affection: { atk: b[0], def: b[1], hp: b[2] } });
                  }}
                  options={[
                    { value: '-1', label: 'Custom' },
                    // Level 1 adds nothing yet, like level 0: one option for both.
                    ...gd.gameTables.affinity.flatMap((b, lvl) => (lvl === 1 ? [] : [{ value: String(lvl), label: lvl === 0 ? 'None (Lv 0–1)' : `Lv ${lvl}  (+${b[0]} / +${b[1]} / +${b[2]})` }])),
                  ]}
                />
              </div>
            )}
            {(['atk', 'def', 'hp'] as const).map((k) => (
              <div className="field" key={k}>
                <label>Affinity {k.toUpperCase()}</label>
                <NumberInput size="sm" width={86} value={st.affection[k]} onChange={(v) => update(characterId, { affection: { ...st.affection, [k]: v ?? 0 } })} />
              </div>
            ))}
          </div>
          <div className="sep" />
          <p className="small muted">
            Other permanent bonuses (applied like partner % bonuses). Leave at 0 unless you know a bonus the app does not model.
          </p>
          <div className="row wrap">
            {(
              [
                ['atkPct', 'ATK %'],
                ['defPct', 'DEF %'],
                ['hpPct', 'HP %'],
                ['atkFlat', 'Flat ATK'],
                ['defFlat', 'Flat DEF'],
                ['hpFlat', 'Flat HP'],
                ['critRate', 'Crit Chance %'],
                ['critDmg', 'Crit DMG %'],
                ['egoRecovery', 'Ego Recovery'],
                ['extraDmg', 'Extra DMG %'],
                ['dotDmg', 'DoT %'],
                ['elementDmg', `${gd.attributes.find((a) => a.id === ch.attribute)?.name} DMG %`],
              ] as [keyof typeof st.extra, string][]
            ).map(([k, label]) => (
              <div className="field" key={k}>
                <label>{label}</label>
                <NumberInput size="sm" width={86} value={st.extra[k]} onChange={(v) => update(characterId, { extra: { ...st.extra, [k]: v ?? 0 } })} />
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h2>Portrait</h2>
          <div className="row">
            <Avatar character={ch} size={72} />
            <div className="stack tight">
              <span className="small muted">{portrait ? 'Using your image.' : 'Using the game\'s portrait.'}</span>
              {window.czno && (
                <div className="row">
                  <button
                    className="btn sm"
                    onClick={async () => {
                      const res = await window.czno!.files.openImages(false);
                      if (res.canceled || !res.files[0]) return;
                      const r = await window.czno!.portraits.set(characterId, res.files[0].dataUrl);
                      if (r.ok) {
                        await refreshPortraits();
                        toast('Portrait updated.', 'success');
                      } else toast(r.error ?? 'Could not save image.', 'error');
                    }}
                  >
                    <ImageIcon size={13} /> Choose image
                  </button>
                  {portrait && (
                    <button
                      className="btn sm"
                      onClick={async () => {
                        await window.czno!.portraits.remove(characterId);
                        await refreshPortraits();
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="card" data-testid="ego-card">
          <div className="card-head">
            <h2>Ego Manifestation</h2>
            <EgoSelect characterId={characterId} />
            <InfoTip>Ego Manifestation levels (E1-E6) unlock card and combat effects. They are shown here so you can plan around them. Sync from game or a compatible import fills this in.</InfoTip>
          </div>
          {ch.egoManifest.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>No Ego Manifestation data for this character yet.</p>
          ) : (
            <div className="stack tight">
              {ch.egoManifest.map((e, i) => {
                const unlocked = i < (st.ego ?? 0);
                return (
                  <div key={e.rank} className={`small ego-row ${unlocked ? 'unlocked' : ''}`}>
                    <b>{e.rank}</b> <span className={unlocked ? '' : 'muted'}>{e.name}</span>
                    {unlocked && <span className="badge ok" style={{ marginLeft: 6 }}>unlocked</span>}
                    <div className={unlocked ? 'muted' : 'faint'}>{e.description}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="card">
          <h2>Notes</h2>
          <textarea className="input" style={{ width: '100%' }} rows={4} value={st.notes} onChange={(e) => update(characterId, { notes: e.target.value })} placeholder="Anything you want to remember about this character…" />
        </div>
        <div className="card">
          <h2>Sources</h2>
          <div className="stack tight small">
            <div className="character-source">
              <strong>Game files</strong>
              <span className="muted">Recommended sets, main stats and play style come from the game's own data; the app's math ranks the options.</span>
            </div>
            {ch.sources.filter((s) => feeding.some((f) => f.site === sourceSite(s.source))).map((s, i) => (
              <div key={i} className="character-source">
                {s.url ? <ExternalLink href={s.url}>{gd.sourceById[s.source]?.name ?? s.source}</ExternalLink> : gd.sourceById[s.source]?.name}
                <span className="muted">{feedNote(feeding.find((f) => f.site === sourceSite(s.source))!)}</span>
                {s.pageUpdated ? <span className="muted">Page updated {s.pageUpdated}</span> : null}
                {s.archived ? <span className="muted">Archived {s.archived.slice(0, 8)}</span> : null}
                {s.tab ? <span className="muted"> - tab "{s.tab}"</span> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** E0-E6 selector for a character's Ego Manifestation level. */
const CHECK_LABEL: Record<NonNullable<Potential7Effect['check']>, string> = { atk: 'ATK', def: 'DEF', hp: 'HP', critRate: 'Crit Chance', critDmg: 'Crit DMG', egoRecovery: 'Ego Recovery', extraDmg: 'Extra DMG%', dotDmg: 'DoT DMG%' };

/**
 * Potential 7 from the game's own tables: whether it is unlocked, and what it gives at the equipped
 * build's Details-page stats. Scores (Weighted on kit damage, Damage) count it; the character-screen
 * columns do not, like other combat-only effects.
 */
function Potential7Row({ characterId }: { characterId: string }) {
  const gd = useApp((s) => s.gd);
  const st = useCharState(characterId);
  const update = useApp((s) => s.updateCharacter);
  const build = useBuild(characterId);
  const p7 = gd.gameTables?.potential7[characterId];
  if (!p7) return null;
  const on = st.potentialLevels['7'] !== 0;
  const f = build.stats.finals;
  const lines = p7.effects.map((e) => {
    const target = e.target;
    const where =
      target.kind === 'stat'
        ? (FINAL_LABEL[finalStatOfTarget(target.stat) ?? 'atk'] ?? target.stat)
        : target.kind === 'skill'
          ? target.extraAttack
            ? 'its Extra Attack cards (counted on the Extra Attack share)'
            : 'one card (not counted in scores: its share of the damage is not known)'
          : 'a card effect (not modelled)';
    if (target.kind === 'card' || target.kind === 'unsupported') return { key: e.id, text: `Changes ${where}.` };
    const v = e.check ? checkedValue(build.prepared, f, e.check) : 0;
    const got = effectValue(e, v);
    const reached = got > 0;
    // "Not reached" is said once: either in the lead or in the bracket, never both.
    const need = e.check ? `${CHECK_LABEL[e.check]} ${Math.round(v * 10) / 10}, needs ${e.threshold}${v >= e.threshold ? ': reached' : ''}` : 'always';
    return { key: e.id, text: `${reached ? `+${Math.round(got * 10) / 10}%` : 'Not reached'} to ${where} (${need})` };
  });
  return (
    <div className="stack tight" style={{ marginTop: 10 }}>
      <div className="row">
        <span className="grow">
          7: Potential 7 <InfoTip>From the game's own data. The check uses the Stats tab values (before partner % passives), and growth comes in the steps the game text names ("for every 50 ATK"). Weighted stats (kit damage) and Damage count it; the stat columns above do not, like other combat-only effects.</InfoTip>{' '}
          <span className="muted small">({p7.text.replace(/\n/g, ' ')})</span>
        </span>
        <Toggle checked={on} onChange={(v) => update(characterId, { potentialLevels: { ...st.potentialLevels, '7': v ? 1 : 0 } })} label="Unlocked" />
      </div>
      {on && lines.map((l) => <span key={l.key} className="small muted">{l.text}</span>)}
    </div>
  );
}

export function EgoSelect({ characterId }: { characterId: string }) {
  const level = useApp((s) => s.account.characters[characterId]?.ego ?? 0);
  const updateCharacter = useApp((s) => s.updateCharacter);
  return (
    <select className="select sm" value={level} onChange={(e) => updateCharacter(characterId, { ego: Number(e.target.value) })} title="Ego Manifestation level" data-testid="ego-select">
      {[0, 1, 2, 3, 4, 5, 6].map((n) => (
        <option key={n} value={n}>
          E{n}
        </option>
      ))}
    </select>
  );
}

export function CharacterLoadouts({ characterId }: { characterId: string }) {
  const loadouts = useApp((s) => s.account.loadouts).filter((l) => l.characterId === characterId);
  const go = useUi((s) => s.go);
  if (loadouts.length === 0)
    return (
      <Empty title="No saved builds yet" actions={<button className="btn" onClick={() => go('optimizer', { characterId })}>Run the optimizer</button>}>
        A saved build remembers a set of six pieces for this character, for example one for bosses and one for farming, so you can switch back to it later. Save the current build from the Build &amp; stats tab, or save an optimizer result.
      </Empty>
    );
  return (
    <div className="grid cols-2">
      {loadouts.map((l) => (
        <LoadoutCard key={l.id} loadout={l} />
      ))}
    </div>
  );
}
