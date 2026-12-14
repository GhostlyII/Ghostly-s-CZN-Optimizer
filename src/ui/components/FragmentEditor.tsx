import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { analyzeRolls, substatCountRange, mainStatRange, mainStatValueAt, maxRollsPerSubstat, smallestRollCountFor, substatLineProblem, usualValueForRolls, validateFragment, type FragmentDraft } from '../../domain/calc/rolls';
import { newId } from '../../domain/io/importer';
import { RARITY_IDS, SLOT_IDS, type Fragment, type RarityId, type SlotId, type StatId } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { Callout, Modal, NumberInput, Seg, Toggle } from './common';
import { SearchSelect } from './SearchSelect';
import '../styles/miscBeta2.css';

interface SubRow {
  stat: StatId | '';
  value: number | null;
  /** Rolls this line had; linked to the value (picking fills the usual value, typing finds the smallest count). */
  rolls: number | null;
  /** True when the player chose the count (or it was saved with the piece): only then is it saved. */
  picked?: boolean;
}

export interface EditorProps {
  initial?: Fragment | null;
  /** Pre-filled values for a new fragment. */
  preset?: Partial<Pick<Fragment, 'slot' | 'setId' | 'rarity' | 'level'>>;
  /** Equip new fragments on this character (whole-character entry). */
  equipTo?: string | null;
  /** Walk through these slots one after another ("Enter a full build"). */
  sequence?: SlotId[];
  /** Values read from text/OCR; shown for review with the uncertain fields listed. */
  draft?: { slot?: SlotId | null; setId?: string | null; rarity?: RarityId | null; level?: number | null; mainStat?: { stat: StatId; value: number } | null; substats?: { stat: StatId; value: number }[]; uncertain?: string[] };
  onClose(): void;
  onSaved?(id: string): void;
}

export function FragmentEditor(props: EditorProps) {
  const gd = useApp((s) => s.gd);
  const addFragments = useApp((s) => s.addFragments);
  const updateFragment = useApp((s) => s.updateFragment);
  const equip = useApp((s) => s.equip);
  const toast = useUi((s) => s.toast);
  const editing = !!props.initial;
  const init = props.initial;
  const [seqIndex, setSeqIndex] = useState(0);
  const dr = props.draft;
  const firstSlot: SlotId = init?.slot ?? props.sequence?.[0] ?? dr?.slot ?? props.preset?.slot ?? 'shock';

  const [slot, setSlot] = useState<SlotId>(firstSlot);
  const [setId, setSetId] = useState<string>(init?.setId ?? dr?.setId ?? props.preset?.setId ?? gd.sets[0].id);
  const [rarity, setRarity] = useState<RarityId>(init?.rarity ?? dr?.rarity ?? props.preset?.rarity ?? 'legendary');
  const [level, setLevel] = useState<number>(init?.level ?? dr?.level ?? props.preset?.level ?? gd.rarityById.legendary.maxLevel);
  const [mainStat, setMainStat] = useState<StatId>(init?.mainStat.stat ?? dr?.mainStat?.stat ?? gd.slotById[firstSlot].mainStats[0]);
  const [mainValue, setMainValue] = useState<number | null>(init?.mainStat.value ?? dr?.mainStat?.value ?? null);
  const [subs, setSubs] = useState<SubRow[]>(() => {
    const src = init?.substats ?? dr?.substats ?? [];
    const known = src.length ? analyzeRolls(gd, { rarity: init?.rarity ?? dr?.rarity ?? props.preset?.rarity ?? 'legendary', level: init?.level ?? dr?.level ?? props.preset?.level ?? gd.rarityById.legendary.maxLevel, substats: src }) : null;
    const rows: SubRow[] = src.map((s, i) => ({
      stat: s.stat,
      value: s.value,
      rolls: (s as { rolls?: number }).rolls ?? known?.perSubstat[i]?.inferred ?? known?.perSubstat[i]?.possible[0] ?? null,
      picked: (s as { rolls?: number }).rolls !== undefined,
    }));
    while (rows.length < 4) rows.push({ stat: '', value: null, rolls: null, picked: false });
    return rows;
  });
  const [locked, setLocked] = useState(init?.locked ?? false);
  const [favorite, setFavorite] = useState(init?.favorite ?? false);
  const [equippedBy, setEquippedBy] = useState<string | null>(init?.equippedBy ?? props.equipTo ?? null);
  const [reservedFor, setReservedFor] = useState<string | null>(init?.reservedFor ?? null);
  const [tags, setTags] = useState((init?.tags ?? []).join(', '));
  const [notes, setNotes] = useState(init?.notes ?? '');
  const [touched, setTouched] = useState(false);

  const slotDef = gd.slotById[slot];
  const rarityDef = gd.rarityById[rarity];
  const allowedMain = slotDef.mainStats;
  const charOptions = useMemo(() => [{ value: '', label: 'Nobody' }, ...gd.characters.map((c) => ({ value: c.id, label: c.name }))], [gd]);
  const effectiveMain = allowedMain.includes(mainStat) ? mainStat : allowedMain[0];
  const range = mainStatRange(gd, effectiveMain, rarity);
  const atLevel = mainStatValueAt(gd, effectiveMain, rarity, level);
  const [minSubs, maxSubs] = substatCountRange(gd, rarity, level);
  const expectedSubs = minSubs === maxSubs ? `${minSubs}` : `${minSubs} or ${maxSubs}`;

  const draft: FragmentDraft = {
    slot,
    setId,
    rarity,
    level,
    mainStat: { stat: effectiveMain, value: mainValue ?? NaN },
    substats: subs.filter((s) => s.stat !== '').map((s) => ({ stat: s.stat as StatId, value: s.value ?? NaN, ...(s.rolls ? { rolls: s.rolls } : {}) })),
  };
  const validation = useMemo(() => validateFragment(gd, draft), [gd, JSON.stringify(draft)]); // eslint-disable-line react-hooks/exhaustive-deps
  const missingValues = mainValue === null || subs.some((s) => s.stat !== '' && s.value === null);
  const canSave = !missingValues && validation.errors.length === 0;
  // Errors about fields the user has not filled in yet are only shown after a save attempt.
  const lineProblem = (row: SubRow): string | null =>
    row.stat !== '' && row.value !== null ? substatLineProblem(gd, row.stat, rarity, row.value, row.rolls) : null;
  const lineProblems = new Set(subs.map(lineProblem).filter((p): p is string => !!p));
  const shownErrors = (touched ? validation.errors : validation.errors.filter((e) => !/greater than 0/.test(e))).filter((e) => !lineProblems.has(e));
  const setRow = (i: number, patch: Partial<SubRow>) => setSubs((cur) => cur.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const pickStat = (i: number, stat: StatId | '') => {
    const keep = subs[i].rolls;
    const usual = stat && keep ? usualValueForRolls(gd, stat, rarity, keep) : null;
    setRow(i, { stat, ...(usual !== null ? { value: usual } : {}), ...(stat === '' ? { value: null, rolls: null } : {}) });
  };
  const pickRolls = (i: number, n: number | null) => {
    const stat = subs[i].stat;
    const usual = stat && n ? usualValueForRolls(gd, stat, rarity, n) : null;
    setRow(i, { rolls: n, picked: n !== null, ...(usual !== null ? { value: usual } : {}) });
  };
  const typeValue = (i: number, v: number | null) => {
    const stat = subs[i].stat;
    const n = stat && v !== null ? smallestRollCountFor(gd, stat, rarity, v) : null;
    // A value no roll count can make keeps the old count, so the red line can say what that count tops out at.
    setRow(i, { value: v, ...(n !== null ? { rolls: n, picked: false } : {}) });
  };

  const changeSlot = (s: SlotId) => {
    setSlot(s);
    if (!gd.slotById[s].mainStats.includes(mainStat)) setMainStat(gd.slotById[s].mainStats[0]);
  };
  // The level the player picked; a lower rarity caps it for now, switching back restores it
  // (Legendary +5 → Rare shows +4 → Legendary is +5 again, so the sub-stat rolls still add up).
  const [chosenLevel, setChosenLevel] = useState(level);
  const pickLevel = (l: number) => {
    setLevel(l);
    setChosenLevel(l);
  };
  const changeRarity = (r: RarityId) => {
    setRarity(r);
    setLevel(Math.min(chosenLevel, gd.rarityById[r].maxLevel));
    // Roll counts belong to a rarity: work them out again for the new one (blank when no count fits, so the reason shows).
    setSubs((cur) => cur.map((row) => (row.stat !== '' && row.value !== null ? { ...row, rolls: smallestRollCountFor(gd, row.stat, r, row.value), picked: false } : { ...row, rolls: null, picked: false })));
  };

  const resetForNext = (nextSlot: SlotId) => {
    changeSlot(nextSlot);
    setMainStat(gd.slotById[nextSlot].mainStats[0]);
    setMainValue(null);
    setSubs([0, 1, 2, 3].map(() => ({ stat: '', value: null, rolls: null, picked: false })));
    setLocked(false);
    setFavorite(false);
    setTags('');
    setNotes('');
    setTouched(false);
  };

  const save = (andNext: boolean) => {
    setTouched(true);
    if (!canSave) return;
    const now = new Date().toISOString();
    const tagList = tags.split(/[;,]/).map((t) => t.trim()).filter(Boolean).slice(0, 30);
    // Roll counts are kept only when the player chose them (or they came with the piece).
    const substats = subs.filter((r) => r.stat !== '').map((r) => ({ stat: r.stat as StatId, value: r.value as number, ...(r.picked && r.rolls ? { rolls: r.rolls } : {}) }));
    if (editing && init) {
      updateFragment(init.id, {
        slot,
        setId,
        rarity,
        level,
        mainStat: { stat: effectiveMain, value: mainValue! },
        substats,
        valueCheck: undefined,
        locked,
        favorite,
        reservedFor,
        tags: tagList,
        notes,
        // Changing the slot of an equipped piece would break the character's slot; unequip in that case.
        equippedBy: slot !== init.slot || equippedBy === null ? null : init.equippedBy,
      });
      if (equippedBy && equippedBy !== init.equippedBy) equip(equippedBy, init.id);
      toast('Fragment updated.', 'success');
      props.onSaved?.(init.id);
      props.onClose();
      return;
    }
    const frag: Fragment = {
      id: newId(),
      slot,
      setId,
      rarity,
      level,
      mainStat: { stat: effectiveMain, value: mainValue! },
      substats,
      locked,
      favorite,
      equippedBy: null,
      reservedFor,
      tags: tagList,
      notes,
      source: { kind: props.draft ? 'ocr' : 'manual', at: now },
      createdAt: now,
      updatedAt: now,
    };
    addFragments([frag], 'Add fragment');
    if (equippedBy) equip(equippedBy, frag.id);
    props.onSaved?.(frag.id);
    if (props.sequence) {
      const next = seqIndex + 1;
      if (next < props.sequence.length) {
        setSeqIndex(next);
        resetForNext(props.sequence[next]);
        toast(`Saved ${slotDef.name}. Now enter ${gd.slotById[props.sequence[next]].name}.`, 'success');
        return;
      }
      toast('All slots entered.', 'success');
      props.onClose();
      return;
    }
    toast('Fragment added.', 'success');
    if (andNext) resetForNext(slot);
    else props.onClose();
  };

  const usedSubStats = new Set(subs.map((s) => s.stat).filter(Boolean));
  const subOptions = (current: StatId | '') => gd.substatPool.filter((st) => st !== effectiveMain && (st === current || !usedSubStats.has(st)));

  const title = editing ? 'Edit Memory Fragment' : props.sequence ? `Enter build - ${slotDef.name} (${slotDef.numeral}), ${seqIndex + 1} of ${props.sequence.length}` : 'Add Memory Fragment';

  return (
    <Modal
      title={title}
      onClose={props.onClose}
      size="wide"
      testId="fragment-editor"
      footer={
        <>
          <span className="muted small grow">
            Values must match what the game shows. Nothing is filled in automatically except where the game's value is known.
          </span>
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          {!editing && !props.sequence && (
            <button className="btn" disabled={!canSave} onClick={() => save(true)} data-testid="save-add-another">
              Save & add another
            </button>
          )}
          <button className="btn primary" disabled={!canSave} onClick={() => save(false)} data-testid="save-fragment">
            {props.sequence && seqIndex + 1 < props.sequence.length ? 'Save & next slot' : 'Save'}
          </button>
        </>
      }
    >
      {dr && (
        <div style={{ marginBottom: 14 }}>
          <Callout kind="warn" title="Check every value against the game before saving">
            These values were read from pasted text and may be wrong.
            {dr.uncertain && dr.uncertain.length > 0 ? ` Could not read reliably: ${dr.uncertain.join(', ')}.` : ''}
          </Callout>
        </div>
      )}
      <div className="grid cols-2" style={{ gap: 18 }}>
        <div className="stack">
          <div className="field">
            <label>Slot</label>
            <Seg
              value={slot}
              onChange={changeSlot}
              testId="slot-seg"
              options={SLOT_IDS.map((s) => ({ value: s, label: gd.slotById[s].numeral, title: gd.slotById[s].name }))}
            />
            <span className="small muted">
              {slotDef.name} ({slotDef.numeral}){slotDef.fixedMainStat ? ` - main stat is always ${gd.statById[slotDef.mainStats[0]].label}` : ''}
            </span>
          </div>
          <div className="field">
            <label htmlFor="ed-set">Set</label>
            <SearchSelect
              id="ed-set"
              options={[2, 4].flatMap((n) => gd.sets.filter((s) => s.pieces === n).map((s) => ({ value: s.id, label: s.name, group: `${n}-piece sets` })))}
              value={setId}
              onChange={setSetId}
              ariaLabel="Set"
              testId="set-select"
            />
            <span className="small muted" style={{ whiteSpace: 'pre-line' }}>{gd.setById[setId]?.effectText}</span>
          </div>
          <div className="row wrap" style={{ gap: 16 }}>
            <div className="field">
              <label>Rarity</label>
              <Seg value={rarity} onChange={changeRarity} testId="rarity-seg" options={RARITY_IDS.map((r) => ({ value: r, label: <span className={`rarity-${r}`} style={{ color: 'var(--r-text, var(--r))' }}>{gd.rarityById[r].name}</span> }))} />
            </div>
            <div className="field">
              <label>Level (+0 to +{rarityDef.maxLevel})</label>
              <Seg value={level} onChange={pickLevel} testId="level-seg" options={Array.from({ length: rarityDef.maxLevel + 1 }, (_, i) => ({ value: i, label: `+${i}` }))} />
            </div>
          </div>
          <div className="field">
            <label>Main stat</label>
            <div className="row">
              <SearchSelect value={effectiveMain} onChange={(v) => setMainStat(v as StatId)} disabled={slotDef.fixedMainStat} ariaLabel="Main stat" testId="main-stat-select" options={allowedMain.map((st) => ({ value: st, label: gd.statById[st].label }))} />
              <NumberInput value={mainValue} onChange={setMainValue} invalid={touched && mainValue === null} testId="main-value" ariaLabel="Main stat value" suffix={gd.statById[effectiveMain].percent ? '%' : undefined} />
            </div>
            {range && (
              <div className="row wrap small muted">
                The game's {rarityDef.name} range: {range[0]} at +0 to {range[1]} at +{rarityDef.maxLevel}.
                {atLevel && (
                  <button className="btn sm" type="button" onClick={() => setMainValue(atLevel.value)} title={atLevel.exact ? "The game's value at this level" : 'Linear estimate between the +0 and max values - check it in game'}>
                    Use {atLevel.value}
                    {atLevel.exact ? '' : ' (estimate)'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="stack">
          <div className="field">
            <label>
              Sub-stats ({expectedSubs} expected at +{level})
            </label>
            <div className="sub-line-head" aria-hidden="true" data-testid="sub-line-head">
              <span>Stat</span>
              <span>Value</span>
              <span>Rolls</span>
              <span />
            </div>
            {subs.map((row, i) => {
              const problem = lineProblem(row);
              return (
                <div className="sub-line" key={i}>
                  <div className="sub-line-row">
                    <div className="sub-cell">
                    <span className="sub-cell-label" aria-hidden="true">Stat</span>
                    <SearchSelect
                      className="block grow"
                      options={[{ value: '', label: '- none -' }, ...subOptions(row.stat).map((st) => ({ value: st, label: gd.statById[st].label }))]}
                      value={row.stat}
                      onChange={(v) => pickStat(i, v as StatId | '')}
                      ariaLabel={`Sub-stat ${i + 1} stat`}
                      testId={`sub-stat-${i}`}
                    />
                    </div>
                    <div className="sub-cell">
                    <span className="sub-cell-label" aria-hidden="true">Value</span>
                    <NumberInput
                      value={row.value}
                      onChange={(v) => typeValue(i, v)}
                      invalid={(touched && row.stat !== '' && row.value === null) || !!problem}
                      testId={`sub-value-${i}`}
                      ariaLabel={`Sub-stat ${i + 1} value`}
                      suffix={row.stat !== '' && gd.statById[row.stat].percent ? '%' : undefined}
                    />
                    </div>
                    <div className="sub-cell">
                    <span className="sub-cell-label" aria-hidden="true">Rolls</span>
                    <select
                      className={`select sub-rolls ${problem ? 'invalid' : ''}`}
                      value={row.rolls ?? ''}
                      disabled={row.stat === ''}
                      data-testid={`sub-rolls-${i}`}
                      aria-label={`Sub-stat ${i + 1} rolls`}
                      title="How many rolls this line has had (1 = first roll, then one more per upgrade). Picking a count fills the usual value; typing a value picks the smallest count that can make it."
                      onChange={(e) => pickRolls(i, e.target.value ? Number(e.target.value) : null)}
                    >
                      <option value="">Rolls</option>
                      {Array.from({ length: maxRollsPerSubstat(gd, rarity) }, (_, k) => k + 1).map((n) => (
                        <option key={n} value={n}>
                          {n} {n === 1 ? 'roll' : 'rolls'}
                        </option>
                      ))}
                    </select>
                    </div>
                    <button className="btn ghost sm icon" type="button" title="Clear row" onClick={() => pickStat(i, '')}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                  {problem && (
                    <div className="sub-line-problem" role="alert" data-testid={`sub-problem-${i}`}>
                      {problem}
                    </div>
                  )}
                </div>
              );
            })}
            {(() => {
              const st = subs.find((s) => s.stat)?.stat as StatId | undefined;
              const roll = st ? gd.substatRolls[st]?.[rarity] : null;
              return roll && st ? (
                <span className="small muted">
                  One {rarityDef.name} roll of {gd.statById[st].label} is {roll.min}-{roll.max}. A +{level} piece has had {level} upgrade{level === 1 ? '' : 's'}, so its lines have {rarityDef.startingSubstats + level} rolls in total{rarity === 'legendary' && maxSubs > minSubs ? ' (one more if it started with 4 lines)' : ''}.
                </span>
              ) : null;
            })()}
          </div>
          <div className="row wrap" style={{ gap: 16 }}>
            <Toggle checked={locked} onChange={setLocked} label="Locked" />
            <Toggle checked={favorite} onChange={setFavorite} label="Favorite" />
          </div>
          <div className="grid cols-2">
            <div className="field">
              <label>Equipped by</label>
              <SearchSelect
                options={charOptions}
                value={equippedBy ?? ''}
                onChange={(v) => setEquippedBy(v || null)}
                ariaLabel="Equipped by"
                testId="equipped-by"
              />
            </div>
            <div className="field">
              <label>Reserved for</label>
              <SearchSelect options={charOptions} value={reservedFor ?? ''} onChange={(v) => setReservedFor(v || null)} ariaLabel="Reserved for" testId="reserved-for" />
            </div>
          </div>
          <div className="field">
            <label>Tags (comma separated)</label>
            <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="e.g. keep, upgrade-next" />
          </div>
          <div className="field">
            <label>Notes</label>
            <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
      </div>

      {(shownErrors.length > 0 || validation.warnings.length > 0 || (touched && missingValues)) && (
        <div className="stack tight" style={{ marginTop: 14 }} data-testid="validation">
          {touched && missingValues && <Callout kind="bad">Enter the main stat value and a value for every selected sub-stat.</Callout>}
          {shownErrors.map((e) => (
            <Callout key={e} kind="bad">
              {e}
            </Callout>
          ))}
          {validation.warnings.map((w) => (
            <Callout key={w} kind="warn">
              {w} You can still save it.
            </Callout>
          ))}
        </div>
      )}
      {!editing && props.sequence === undefined && (
        <p className="small faint" style={{ marginTop: 12 }}>
          <Plus size={12} style={{ verticalAlign: 'middle' }} /> Tip: "Save & add another" keeps the slot, set, rarity and level so you can enter a batch quickly.
        </p>
      )}
    </Modal>
  );
}
