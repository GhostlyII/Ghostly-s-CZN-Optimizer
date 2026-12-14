import { useMemo, useState } from 'react';
import '../styles/relicsBeta2.css';
import '../styles/laneA.css';
import { isRelicListed, RARITY_LABEL, RELIC_SLOTS, relicData, SLOT_LABEL, sortRelics, starLabel, type RelicSlot } from '../../domain/relics/relics';
import { preCombatRelics, saveLabel, sortSaves, type RelicStatPart } from '../../domain/relics/saveData';
import type { SaveDataRelic, StatId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useCharState } from '../hooks';
import { RelicPicture } from './RelicPicture';
import { SearchSelect, type SearchOption } from './SearchSelect';
import { FIT_BADGE, FIT_LABEL } from './RelicPopover';
import { RelicTile } from './RelicTile';
import { advisorCharacter, buildRoleOf, judgeRelic, resolveRelicChaos } from '../../domain/relics/advisor';
import { advisorBuildFor, advisorEpiphaniesFor } from '../../domain/relics/advisorBuild';
import { useRelicChaos, useRelicCountWeakness } from '../relicChaos';

const PART_LABEL: Partial<Record<StatId, string>> = {
  atkFlat: 'Attack',
  defFlat: 'Defense',
  hpFlat: 'Health',
  atkPct: 'Attack',
  defPct: 'Defense',
  hpPct: 'Health',
  critRate: 'Crit Chance',
  critDmg: 'Crit DMG',
};

function partText(p: RelicStatPart): string {
  const pct = p.stat.endsWith('Pct') || p.stat === 'critRate' || p.stat === 'critDmg';
  return `${p.value > 0 ? '+' : ''}${p.value}${pct ? '%' : ''} ${PART_LABEL[p.stat] ?? p.stat}`;
}

/** 0-3 favorite marks as stars, the way the save list shows them. */
function marks(n: number): string {
  return n > 0 ? '★'.repeat(Math.min(3, n)) : '';
}

const slotOfRelic = (id: string): RelicSlot | undefined => relicData.items.find((i) => i.id === id)?.slot;

/**
 * Save Data relics before combat (5.0.133): which save counts for the stat goals and the optimizer, what its relics add, and (in the
 * Optimizer) relics entered by hand for players without account sync. The game applies these before combat; the character screen
 * does not show them, so Potential 7 goals are checked against base + fragments + these relics.
 * Round beta 3: one card per slot (weapon / armor / accessory) side by side; in the Optimizer a click on a slot opens its editor right
 * there (a search box of the slot's relics and the stars), so there is no second list.
 */
export function SaveDataCard({ characterId, manual = false }: { characterId: string; manual?: boolean }) {
  const st = useCharState(characterId);
  const updateCharacter = useApp((s) => s.updateCharacter);
  const saves = useMemo(() => sortSaves(st.saveData ?? []), [st.saveData]);
  const current = useMemo(() => preCombatRelics(st), [st]);
  const pick = st.saveDataPick ?? '';
  const setPick = (v: string) => updateCharacter(characterId, { saveDataPick: v || null });
  const manualRelics = st.manualRelics ?? [];
  // A relic card opens its effects and why it fits, like the Suggested relics cards (the owner 2026-12-11).
  const gd = useApp((s) => s.gd);
  const role = useApp((s) => buildRoleOf(s.gd, s.account, characterId));
  const build = useApp((s) => advisorBuildFor(s.gd, s.account, characterId));
  const epiphanies = useApp((s) => advisorEpiphaniesFor(s.account, characterId));
  const countWeakness = useRelicCountWeakness();
  const chaos = useRelicChaos();
  const who = useMemo(() => advisorCharacter(characterId, gd.gameTables?.growthGuide?.[characterId]?.validSubstats ?? null, role, build, countWeakness, epiphanies), [gd, characterId, role, build, countWeakness, epiphanies]);
  const relicName = (id: string) => relicData.items.find((i) => i.id === id)?.name ?? id;
  // The relics each slot offers (Joint and Sortie pieces are not Save Data relics), as search options with the game's picture.
  const bySlot = useMemo(() => {
    const out = {} as Record<RelicSlot, SearchOption[]>;
    for (const s of RELIC_SLOTS)
      out[s] = sortRelics(relicData.items.filter((i) => i.slot === s && !i.sortieOnly && !i.jointOnly && isRelicListed(i)))
        .map((i) => ({ value: i.id, label: i.name, hint: RARITY_LABEL[i.rarity], icon: <RelicPicture item={i} size={20} /> }));
    return out;
  }, []);
  // A slot that holds a relic the list hides (a tutorial / event / story piece) still offers it, so Change shows it selected.
  const optionsFor = (slot: RelicSlot, id: string | undefined): SearchOption[] => {
    if (!id || bySlot[slot].some((o) => o.value === id)) return bySlot[slot];
    const it = relicData.items.find((i) => i.id === id);
    if (!it || it.slot !== slot) return bySlot[slot];
    return [{ value: it.id, label: it.name, hint: RARITY_LABEL[it.rarity], icon: <RelicPicture item={it} size={20} /> }, ...bySlot[slot]];
  };
  const manualFor = (slot: RelicSlot) => manualRelics.find((r) => slotOfRelic(r.id) === slot);
  const setManual = (slot: RelicSlot, next: SaveDataRelic | null) => {
    const rest = manualRelics.filter((r) => slotOfRelic(r.id) !== slot);
    const list = next ? [...rest, next] : rest;
    updateCharacter(characterId, { manualRelics: list });
  };
  const [editing, setEditing] = useState<RelicSlot | null>(null);
  const [switchedNote, setSwitchedNote] = useState(false);
  /** A slot was clicked: count relics by hand from here on (filled from the save that counted, other slots kept) and open that slot's editor. */
  const changeSlot = (slot: RelicSlot) => {
    if (current.source === 'save') {
      const fromSave = current.relics.map((r) => ({ id: r.id, star: r.star }));
      const kept = manualRelics.filter((r) => !fromSave.some((f) => slotOfRelic(f.id) === slotOfRelic(r.id)));
      updateCharacter(characterId, { manualRelics: [...kept, ...fromSave], saveDataPick: 'manual' });
      setSwitchedNote(true);
    }
    setEditing(slot);
    setTimeout(() => document.querySelector<HTMLInputElement>(`[data-testid="savedata-manual-${slot}"]`)?.focus(), 0);
  };
  const sourceText =
    current.source === 'save' && current.save
      ? `${saveLabel(current.save, saves.indexOf(current.save))}${current.isDefault ? ', the default (favorite mark 1 first, then score)' : ''}`
      : current.source === 'manual'
        ? 'Relics entered by hand'
        : 'No relics';
  const shownSlots = manual ? RELIC_SLOTS : RELIC_SLOTS.filter((s) => current.relics.some((r) => slotOfRelic(r.id) === s));

  return (
    <div className="card rtile-cont" data-testid="savedata-card">
      <div className="card-head">
        <h2>Save Data relics</h2>
        <span className="small muted" style={{ marginLeft: 'auto' }}>before combat</span>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Save Data relics are applied by the game before combat, so the character screen does not show them. The app includes them when checking Potential 7 stat goals.
      </p>
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <span className="small">Before-combat Save Data</span>
        <SearchSelect
          size="sm"
          chevron
          options={[
            { value: '', label: `Default${saves.length ? ' (favorite mark 1 first, then score)' : manualRelics.length ? ' (relics entered by hand)' : ' (none yet)'}` },
            ...saves.map((s, i) => ({ value: s.id, label: [marks(s.favorite), saveLabel(s, i), s.locked ? 'locked' : '', s.relics.map((r) => relicName(r.id)).join(', ')].filter(Boolean).join(' · ') })),
            ...(manual || manualRelics.length > 0 || pick === 'manual' ? [{ value: 'manual', label: 'Relics entered by hand' }] : []),
            { value: 'none', label: 'No relics' },
          ]}
          value={pick}
          onChange={setPick}
          placeholder="Choose Save Data"
          ariaLabel="Before-combat Save Data"
          testId="savedata-pick"
        />
      </div>
      <p className="small" style={{ margin: '8px 0 6px' }} data-testid="savedata-source">
        <b>{sourceText}</b>
      </p>
      {shownSlots.length > 0 ? (
        <ul className="sd-slots rtile-slots" data-testid="savedata-relics">
          {shownSlots.map((slot) => {
            const r = current.relics.find((x) => slotOfRelic(x.id) === slot);
            const item = r ? relicData.items.find((x) => x.id === r.id) : undefined;
            const parts = r ? current.parts.filter((p) => p.relicId === r.id) : [];
            const isEditing = manual && editing === slot;
            const cur = manualFor(slot);
            const fromSave = current.source === 'save';
            const changeButton = manual ? (
              <button
                type="button"
                className={`btn sm ${fromSave ? 'ghost' : ''} savedata-change`}
                onClick={() => (isEditing ? setEditing(null) : changeSlot(slot))}
                aria-label={item ? `Change ${SLOT_LABEL[slot]} relic (${item.name})` : `Add ${SLOT_LABEL[slot]} relic`}
                aria-expanded={isEditing}
                data-testid={`savedata-change-${slot}`}
                title={fromSave ? 'Count a relic entered by hand in this slot instead of the synced save' : undefined}
              >
                {item ? 'Change' : 'Add'}
              </button>
            ) : null;
            const verdict = item && who ? judgeRelic(item, who) : null;
            return (
              <li key={slot} className={`sd-slot ${isEditing ? 'editing' : ''}`} data-testid={`savedata-slot-${slot}`}>
                {item && r ? (
                  <RelicTile
                    item={item}
                    world={resolveRelicChaos(chaos)}
                    testId={`savedata-open-${slot}`}
                    star={r.star}
                    effects="toggle"
                    title="Click for its effects"
                    statNote={<span className="tiny muted">{starLabel(r.star)}★</span>}
                    actions={changeButton}
                    badges={verdict ? <span className={`badge ${FIT_BADGE[verdict.fit]}`} title={`How it fits ${who?.name ?? 'this character'}`}>{FIT_LABEL[verdict.fit]}</span> : null}
                    footer={
                      <div className="rtile-foot tiny" data-testid={`savedata-parts-${slot}`}>
                        {parts.length ? <span className="muted">Before combat: {parts.map(partText).join(', ')}</span> : <span className="faint">no stat before combat</span>}
                      </div>
                    }
                  />
                ) : r ? (
                  <div className="sd-slot-empty">
                    <span className="tiny muted sd-slot-label">{SLOT_LABEL[slot]}</span>{' '}
                    <span className="small sd-slot-text"><b>{r.id}</b> <span className="muted">{starLabel(r.star)}★</span></span>
                    {changeButton}
                  </div>
                ) : (
                  <div className="sd-slot-empty">
                    <span className="tiny muted sd-slot-label">{SLOT_LABEL[slot]}</span>
                    <div className="small faint">None yet</div>
                    {changeButton}
                  </div>
                )}
                {isEditing && (
                  <div className="sd-slot-edit" data-testid={`savedata-edit-${slot}`}>
                    <SearchSelect
                      options={optionsFor(slot, cur?.id)}
                      value={cur?.id ?? ''}
                      onChange={(v) => setManual(slot, v ? { id: v, star: cur?.star ?? 5 } : null)}
                      placeholder={`Search ${SLOT_LABEL[slot].toLowerCase()} relics`}
                      ariaLabel={`${SLOT_LABEL[slot]} relic`}
                      testId={`savedata-manual-${slot}`}
                      clearable
                      size="sm"
                    />
                    <div className="sd-slot-edit-row">
                      <select
                        className="select sm"
                        value={cur?.star ?? 5}
                        disabled={!cur}
                        onChange={(e) => cur && setManual(slot, { id: cur.id, star: Number(e.target.value) })}
                        data-testid={`savedata-manual-star-${slot}`}
                        aria-label={`${SLOT_LABEL[slot]} relic stars`}
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {starLabel(n)}★
                          </option>
                        ))}
                      </select>
                      <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}>
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="small muted" style={{ margin: 0 }} data-testid="savedata-empty">
          {saves.length || manualRelics.length ? 'No relics count right now.' : 'No Save Data synced. Sync your account, or enter relics in the Optimizer.'}
        </p>
      )}
      {manual && current.relics.length === 0 && (
        <p className="tiny faint" style={{ margin: '6px 0 0' }} data-testid="savedata-empty-manual">
          {saves.length || manualRelics.length ? 'No relics count right now.' : 'No Save Data synced. Add a relic to each slot, or sync your account.'}
        </p>
      )}
      {manual && switchedNote && (
        <p className="small muted" style={{ margin: '6px 0 0' }} data-testid="savedata-switched-note">
          Now counting relics entered by hand, filled from the save that counted. The other slots are as they were.
        </p>
      )}
      {manual && current.relics.length > 0 && (
        <p className="tiny faint" style={{ margin: '6px 0 0' }}>
          {saves.length ? 'Click a relic for its effects. Change a slot to count relics entered by hand instead of a synced save; pick the save above to go back.' : 'With no synced Save Data, the relics you pick here count by default.'}
        </p>
      )}
    </div>
  );
}
