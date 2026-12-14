import { requireConsent } from '../helperConsent';
import { CheckCircle2, CircleDashed, Pause, ScanEye, ShieldAlert, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compareWithTarget, type GuideSlot } from '../../domain/ocr/equipPlan';
import { SLOT_IDS, type Fragment, type SlotId } from '../../domain/types';
import { useEquipScan } from '../../state/equipScan';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { ADMIN_TIP, useNeedsAdmin } from './AdminGate';
import { fmtStat } from '../format';
import { Callout, Modal, PieceImage, SetBadge, SlotBadge } from './common';

/**
 * Guided equipping: shows which piece goes in each slot, the player equips them in the game, and
 * "Check in game" reads the character's six slots (the equipment pass for one character) and ticks
 * each one that matches. Optional Equip for me clicks Equip/Change in the game and records
 * the build in the app once every target piece is verified.
 */
/** Saved before "Restart as administrator": the restarted app reopens this dialog (see ResumeGuidedEquip). */
export const RESUME_EQUIP_KEY = 'czno.resumeEquip';


export function GuidedEquipDialog(props: { characterId: string; pieces: Partial<Record<SlotId, Fragment | null>>; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const characters = useApp((s) => s.account.characters);
  const applySlots = useApp((s) => s.applySlots);
  const toast = useUi((s) => s.toast);
  const confirm = useUi((s) => s.confirm);
  const scan = useEquipScan();
  const ch = gd.characterById[props.characterId];
  const canRead = typeof window !== 'undefined' && !!window.czno?.scan;
  const busy = scan.status === 'running' || scan.status === 'waiting-window';
  const ownMessage = (scan.mode === 'check' || scan.mode === 'equip') && scan.message;

  const result = useMemo(
    () => (scan.checked && scan.checked.characterId === props.characterId ? compareWithTarget(gd, props.pieces, scan.checked) : null),
    [gd, props.pieces, props.characterId, scan.checked],
  );
  const statusOf = (slot: SlotId): GuideSlot | null => result?.slots.find((s) => s.slot === slot) ?? null;
  const inApp = SLOT_IDS.every((s) => !props.pieces[s] || (props.pieces[s]!.equippedBy === props.characterId && props.pieces[s]!.slot === s));
  const toChange = SLOT_IDS.filter((s) => props.pieces[s] && props.pieces[s]!.equippedBy !== props.characterId);

  const buildSets = [...new Set(SLOT_IDS.flatMap((s) => (props.pieces[s] ? [gd.setById[props.pieces[s]!.setId]?.name ?? props.pieces[s]!.setId] : [])))];
  const equipped = scan.equipped && scan.equipped.characterId === props.characterId ? scan.equipped : null;
  // Equip for me handles every piece of the build, whatever its rarity or level (the owner, 2026-10-17).
  const eligible = SLOT_IDS.filter((s) => props.pieces[s]);
  // When Equip for me has put every piece of the build on in the game (each one checked to read
  // "Remove" with matching stats), the build is recorded in Ghostly’s CZN Optimizer too, once.
  const recorded = useRef(false);
  const allOnInGame =
    scan.mode === 'equip' &&
    scan.status === 'finished' &&
    !!equipped &&
    eligible.length > 0 &&
    eligible.every((s) => equipped.slots.some((x) => x.slot === s && (x.outcome === 'equipped' || x.outcome === 'already')));
  useEffect(() => {
    if (!allOnInGame || inApp || recorded.current) return;
    recorded.current = true;
    const slots: Partial<Record<SlotId, string>> = {};
    for (const s of SLOT_IDS) if (props.pieces[s]) slots[s] = props.pieces[s]!.id;
    applySlots(props.characterId, slots, `Equip build on ${ch.name} (Equip for me)`);
    toast(`Every piece is on ${ch.name} in the game, so the build is equipped in Ghostly’s CZN Optimizer too. Ctrl+Z undoes it.`, 'success');
  }, [allOnInGame, inApp]); // eslint-disable-line react-hooks/exhaustive-deps
  const [elevated, setElevated] = useState<'yes' | 'no' | null>(null);
  useEffect(() => {
    if (!canRead) return;
    void window.czno!.scan.selfElevated().then((r) => setElevated(r.ok && r.result === 'yes' ? 'yes' : 'no'));
  }, [canRead]);
  const needsAdmin = useNeedsAdmin();
  /** Greyed out while this copy is not administrator (the owner, 2026-11-23). */
  const noAdmin = needsAdmin || elevated === 'no';
  const restartAsAdmin = async () => {
    const ok = await confirm({
      title: 'Restart as administrator?',
      body: `Windows only lets an app click into a game that runs as administrator if the app does too. Ghostly’s CZN Optimizer saves your data, closes, and Windows asks for permission to start it again as administrator. This window opens again for ${ch.name} by itself.`,
      confirmLabel: 'Restart',
    });
    if (!ok) return;
    const ids: Partial<Record<SlotId, string>> = {};
    for (const s of SLOT_IDS) if (props.pieces[s]) ids[s] = props.pieces[s]!.id;
    try {
      localStorage.setItem(RESUME_EQUIP_KEY, JSON.stringify({ characterId: props.characterId, pieces: ids }));
    } catch {
      /* the dialog just won't reopen by itself */
    }
    await useApp.getState().flush();
    const res = await window.czno?.scan.restartAsAdmin();
    if (res && !res.ok) {
      localStorage.removeItem(RESUME_EQUIP_KEY);
      toast(res.error, 'error');
    }
  };
  const startEquip = async () => {
    if (!(await requireConsent('equip'))) return;
    if (
      !(await confirm({
        title: `Equip ${ch.name}'s build in the game?`,
        body: `Ghostly’s CZN Optimizer will click in the game: the slot circles, the game's filter (Reset, then the build's sets, Apply), the pieces in the fragment list, and Equip on the pieces of this build. It never clicks Remove, Dismantle, Craft or Upgrade. The only confirmation it answers is the game's "equipped by <name>, equip it instead?", which it confirms (the piece is taken from that character). If you touch the mouse or keyboard it waits until you let go, checks that the screen is unchanged and carries on (after more than three touches in one run it stops). First, in the game, open ${ch.name} on any of its Details tabs: the app goes to the Stats tab itself, reads the name there and stops before equipping anything if it is another character, then opens Memory Fragments itself. When it finishes it reads what ${ch.name} wears and checks it against the build.`,
        confirmLabel: 'Equip for me',
      }))
    )
      return;
    const targets: Partial<Record<SlotId, Fragment>> = {};
    for (const s of eligible) targets[s] = props.pieces[s]!;
    await scan.equipForMe(gd, props.characterId, targets);
  };

  const describe = (f: { setId: string; mainStat: { stat: Fragment['mainStat']['stat']; value: number }; level: number }) =>
    `${gd.setById[f.setId]?.name ?? f.setId} +${f.level}, ${gd.statById[f.mainStat.stat].label} ${fmtStat(gd, f.mainStat.stat, f.mainStat.value)}`;

  return (
    <Modal
      title={`Equip in game: ${ch.name}`}
      size="wide"
      onClose={props.onClose}
      testId="guided-equip"
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            Close
          </button>
          {busy ? (
            <button className="btn" onClick={() => scan.pause('Stopped.')}>
              <Pause size={13} /> Stop
            </button>
          ) : (
            <button className="btn" disabled={!canRead || noAdmin} onClick={() => void (async () => (await requireConsent('reader')) && scan.check(gd, props.characterId))()} data-testid="guided-check" title={noAdmin ? ADMIN_TIP : canRead ? undefined : 'Reading the game screen needs the desktop app.'}>
              <ScanEye size={13} /> Check in game
            </button>
          )}
          <button
            className="btn primary"
            disabled={!result?.done || inApp}
            onClick={() => {
              const slots: Partial<Record<SlotId, string>> = {};
              for (const s of SLOT_IDS) if (props.pieces[s]) slots[s] = props.pieces[s]!.id;
              applySlots(props.characterId, slots, `Equip build on ${ch.name} (checked in game)`);
              toast(`Build equipped on ${ch.name} in Ghostly’s CZN Optimizer too. Ctrl+Z undoes it.`, 'success');
            }}
            data-testid="guided-apply"
            title="Records the build as equipped in Ghostly’s CZN Optimizer (enabled once the game shows every piece)"
          >
            {inApp ? 'Equipped in this app too' : 'Equip in this app too'}
          </button>
        </>
      }
    >
      <div className="stack">
        <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>
            In the game, open <b>Combatants → {ch.name} → Memory Fragments</b>.
          </li>
          <li>
            For each slot marked <b>Change</b> ({toChange.length}): click that slot in the game, then <b>Filter → Set → (the set) → Apply</b> and pick the piece with the stats shown here. A piece another character wears moves to {ch.name}.
          </li>
          <li>
            Press <b>Check in game</b> and switch to the game: Ghostly’s CZN Optimizer reads {ch.name}'s slots and ticks each piece that is in place. With the fragment list open (a slot clicked), it clicks the six slot circles there and keeps your filter; from the Stats or Memory Fragments tab it opens each slot and goes back, like the Checker tab in Game Reader.
          </li>
        </ol>
        {ownMessage && <Callout kind={scan.status === 'finished' ? (result?.done ? 'ok' : 'info') : scan.status === 'paused' ? 'warn' : 'info'}>{scan.message}</Callout>}
        {result?.done && <Callout kind="ok" title="Everything is in place">The game shows every piece of this build on {ch.name}.{inApp ? '' : ' Press "Equip in this app too" to record it here as well.'}</Callout>}
        <table className="tbl" data-testid="guided-slots">
          <thead>
            <tr>
              <th>Slot</th>
              <th>Piece to wear</th>
              <th>In this app</th>
              <th>In game</th>
            </tr>
          </thead>
          <tbody>
            {SLOT_IDS.map((slot) => {
              const f = props.pieces[slot] ?? null;
              const st = statusOf(slot);
              const owner = f?.equippedBy ? gd.characterById[f.equippedBy]?.name ?? f.equippedBy : null;
              return (
                <tr key={slot} data-testid={`guided-${slot}`}>
                  <td>
                    <SlotBadge slot={slot} />
                  </td>
                  <td>
                    {f ? (
                      <span className="row" style={{ gap: 8 }}>
                        <PieceImage setId={f.setId} slot={f.slot} size={30} />
                        <span className="stack tight" style={{ gap: 0 }}>
                          <span className="row" style={{ gap: 6 }}>
                            <SetBadge setId={f.setId} />
                            <span className="small">+{f.level} · {gd.statById[f.mainStat.stat].label} {fmtStat(gd, f.mainStat.stat, f.mainStat.value)}</span>
                          </span>
                          <span className="tiny muted">{f.substats.map((x) => `${gd.statById[x.stat].label} ${fmtStat(gd, x.stat, x.value)}`).join(' · ')}</span>
                        </span>
                      </span>
                    ) : (
                      <span className="faint">nothing (the build leaves it empty)</span>
                    )}
                  </td>
                  <td className="small">
                    {!f ? '' : f.equippedBy === props.characterId ? <span className="muted">worn</span> : <span className="warn-text">Change{owner ? ` (from ${owner})` : ''}</span>}
                  </td>
                  <td className="small">
                    {!st ? (
                      <span className="faint">
                        <CircleDashed size={12} /> not checked
                      </span>
                    ) : st.status === 'match' || st.status === 'extra' ? (
                      <span className="pos">
                        <CheckCircle2 size={12} /> {st.status === 'extra' ? `has ${describe(st.worn!)}` : 'in place'}
                      </span>
                    ) : (
                      <span className="neg" title={st.problems.join(' ')}>
                        <XCircle size={12} /> {st.status === 'empty' ? 'empty' : st.status === 'unreadable' ? 'could not read' : `has ${describe(st.worn!)}`}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="card tight stack tight" style={{ background: 'var(--surface-2)' }} data-testid="equip-for-me">
          <b>Equip for me (optional)</b>
          <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>
              In the game, open <b>{ch.name}</b> (Combatants → {ch.name}) on any of its Details tabs. The app goes to the <b>Stats</b> tab itself (a navigation click only) and reads the name there first; if another character is showing it stops before equipping anything.
            </li>
            <li>
              Press <b>Equip for me</b>, switch to the game and keep your hands off the mouse and keyboard (if you touch them it waits until you let go, checks the screen and carries on; after more than three touches it stops). It opens <b>Memory Fragments</b>, sets the game's filter to the build's sets ({buildSets.join(', ') || 'the sets above'}; any filter you had is reset), and for each slot clicks the slot, reads the listed pieces one by one, presses <b>Equip</b> or <b>Change</b> on the matching piece (and <b>Confirm</b> if the game says another character wears it), then checks it now says Remove. When every piece is on, it reads what {ch.name} wears and checks it against the build, and the build is recorded in Ghostly’s CZN Optimizer too. All six slots are checked, whatever the pieces' rarity or level.
            </li>
          </ol>
          <span className="row wrap" style={{ gap: 8 }}>
            {/* Always available: it reads the game, so slots already right there are skipped without searching the list. */}
            <button className="btn sm primary" disabled={!canRead || busy || noAdmin || eligible.length === 0} title={noAdmin ? ADMIN_TIP : undefined} onClick={() => void startEquip()} data-testid="equip-for-me-start">
              Equip for me
            </button>
            {noAdmin && (
              <button className="btn sm" disabled={busy} onClick={() => void restartAsAdmin()} data-testid="equip-restart-admin" title="Needed when the game runs as administrator">
                <ShieldAlert size={13} /> Restart as administrator
              </button>
            )}
            <span className="tiny faint">It only clicks the slot circles, the game's filter, the pieces in the list, Equip/Change and the equipment-swap confirmation. Unexpected screens stop it.</span>
          </span>
          {equipped && (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }} data-testid="equip-for-me-result">
              {equipped.slots.map((s) => (
                <li key={s.slot} className={s.outcome === 'equipped' || s.outcome === 'already' ? 'pos' : s.outcome === 'skipped' ? 'warn-text' : 'neg'}>
                  {gd.slotById[s.slot].numeral} {gd.slotById[s.slot].name}: {s.outcome === 'equipped' ? 'equipped' : s.outcome === 'already' ? 'already worn' : s.outcome === 'not-found' ? 'not found' : s.outcome === 'skipped' ? 'skipped' : 'stopped'}
                  {s.note ? ` (${s.note})` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="tiny faint" style={{ margin: 0 }}>
          Ghostly’s CZN Optimizer never removes, dismantles, crafts or upgrades anything in the game. It reads the screen when you press Check, and presses Equip/Change only when you press Equip for me. {characters[props.characterId]?.owned === false ? `${ch.name} is not marked as owned here. ` : ''}Pieces count as the same when every stat matches the game's display.
        </p>
      </div>
    </Modal>
  );
}

/**
 * After "Restart as administrator" from the Equip in game window: reopens it for the same character
 * and pieces, so the player only has to press Equip for me again. Mounted once in the app shell.
 */
export function ResumeGuidedEquip() {
  const inventory = useApp((s) => s.account.inventory);
  // The account loads after start-up (Tauri reads it asynchronously): look the pieces up once it has.
  const ready = useApp((s) => s.status === 'ready');
  const [resume, setResume] = useState<{ characterId: string; pieces: Partial<Record<SlotId, Fragment | null>> } | null>(null);
  useEffect(() => {
    if (!ready) return;
    let saved: { characterId?: string; pieces?: Partial<Record<SlotId, string>> } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(RESUME_EQUIP_KEY) ?? 'null');
      localStorage.removeItem(RESUME_EQUIP_KEY);
    } catch {
      saved = null;
    }
    if (!saved?.characterId || !saved.pieces) return;
    const byId = new Map(inventory.map((f) => [f.id, f]));
    const pieces: Partial<Record<SlotId, Fragment | null>> = {};
    for (const s of SLOT_IDS) {
      const id = saved.pieces[s];
      if (id && byId.has(id)) pieces[s] = byId.get(id)!;
    }
    if (Object.keys(pieces).length) setResume({ characterId: saved.characterId, pieces });
    // Only once, when the account is ready (the saved request is removed on the first look).
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return resume ? <GuidedEquipDialog characterId={resume.characterId} pieces={resume.pieces} onClose={() => setResume(null)} /> : null;
}
