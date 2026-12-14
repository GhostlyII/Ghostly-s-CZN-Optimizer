import { Copy, Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import { bossEntries, entryLabel, renameBossTeam, saveBossTeam, type BossEntry, type SavedBossTeam } from '../../domain/teams/bosses';
import { copyTeamIntoPlan, effectivePlans, readLegacyPlans, validPlan } from '../../domain/teams/modePlans';
import { fsoGroups, liveFsoGroup, RIFT_SECTION_LABEL } from '../../domain/teams/modes';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { Avatar } from './common';
import { SearchSelect } from './SearchSelect';

/** 'any': Open in Teams (5.0.125) — every target, including saving to a Chaos boss. */
type From = 'chaos' | 'fso' | 'rift' | 'any';

/**
 * Copies one team between Chaos (a saved team for a boss), Full-Scale Offensive (the live rotation) and The Great Rift (Q33, the owner 2026-11-27).
 * A team that does not fit the target (more characters than its slots) is refused with a message, never trimmed. In the two planners a
 * character already in another team of the target plan moves into the copied team, so nobody is in two teams.
 */
export function CopyTeamMenu(props: { members: string[]; from: From; testId?: string; /** The first option's text (default "Copy to..."). */ label?: string; disabled?: boolean }) {
  const gd = useApp((s) => s.gd);
  const toast = useUi((s) => s.toast);
  const live = useMemo(() => liveFsoGroup(fsoGroups()), []);
  const chaos = useMemo(() => bossEntries().filter((e) => e.mode === 'chaos'), []);
  const [value, setValue] = useState('');

  const copy = (target: string) => {
    setValue('');
    if (!target) return;
    const st = useApp.getState();
    const settings = st.account.settings;
    const names = (ids: string[]) => ids.map((id) => gd.characterById[id]?.name ?? id).join(', ');
    if (target.startsWith('chaos:')) {
      const id = target.slice(6);
      const entry = chaos.find((e) => e.id === id);
      if (!entry) return;
      const next = saveBossTeam(settings.bossTeams, id, props.members, new Date().toISOString());
      if (next[id] === settings.bossTeams?.[id]) return toast(`${entry.name} (${entryLabel(entry)}) already has this team saved.`, 'info');
      st.updateSettings({ bossTeams: next });
      return toast(`Saved this team for ${entry.name} (${entryLabel(entry)}).`, 'success');
    }
    const [kind, idx] = target.split(':');
    const key = kind === 'fso' ? `fso:${live?.key ?? ''}` : 'rift:live';
    const teams = kind === 'fso' ? (live?.bosses.length ?? 0) : 2;
    const label = kind === 'fso' ? (live?.bosses[Number(idx)]?.name ?? 'that boss') : RIFT_SECTION_LABEL[Number(idx) === 0 ? 'vanguard' : 'rearguard'];
    const plans = effectivePlans(settings.modePlans, readLegacyPlans());
    const plan = validPlan(plans[key], teams, (id) => !!gd.characterById[id]);
    const res = copyTeamIntoPlan(plan, Number(idx), props.members);
    if (!res.ok) return toast(res.error, 'error');
    st.updateSettings({ modePlans: { ...(settings.modePlans ?? {}), [key]: res.plan } });
    toast(`Copied to ${kind === 'fso' ? 'Full-Scale Offensive' : 'The Great Rift'}: ${label}.${res.moved.length ? ` ${names(res.moved)} moved out of another team there.` : ''}`, 'success');
  };

  return (
    <SearchSelect
      size="sm"
      chevron
      className="team-copy-select"
      options={[
        ...(props.from !== 'fso' && live ? live.bosses.map((b, i) => ({ value: `fso:${i}`, label: b.name, group: 'Full-Scale Offensive (live rotation)' })) : []),
        ...(props.from !== 'rift'
          ? [
              { value: 'rift:0', label: RIFT_SECTION_LABEL.vanguard, group: 'The Great Rift' },
              { value: 'rift:1', label: RIFT_SECTION_LABEL.rearguard, group: 'The Great Rift' },
            ]
          : []),
        ...(props.from !== 'chaos' ? chaos.map((e: BossEntry) => ({ value: `chaos:${e.id}`, label: `${e.name} - ${entryLabel(e)}`, group: 'Chaos (saved team for a boss)' })) : []),
      ]}
      value={value}
      onChange={copy}
      placeholder={props.label ?? 'Copy to…'}
      ariaLabel="Copy this team to another mode"
      title="Copy this team to another mode"
      testId={props.testId ?? 'team-copy-to'}
      disabled={props.disabled}
    />
  );
}

/** Saved teams of the picked Chaos boss with a name field and a copy menu each (Q33); the plain list stays in the boss panel. */
export function SavedTeamPresets(props: { entryId: string; saved: SavedBossTeam[] }) {
  const gd = useApp((s) => s.gd);
  const bossTeams = useApp((s) => s.account.settings.bossTeams);
  const updateSettings = useApp((s) => s.updateSettings);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  if (!props.saved.length) return null;
  const commit = (teamId: string) => {
    updateSettings({ bossTeams: renameBossTeam(bossTeams, props.entryId, teamId, draft) });
    setEditing(null);
  };
  return (
    <div className="stack" style={{ gap: 6, marginTop: 8 }} data-testid="team-presets">
      <h4 style={{ margin: '4px 0 0' }}>Names and copy</h4>
      {props.saved.map((t) => (
        <div key={t.id} className="row wrap" style={{ gap: 6 }} data-testid="team-preset">
          {t.members.map((m) => gd.characterById[m] && <Avatar key={m} character={gd.characterById[m]} size={26} />)}
          {editing === t.id ? (
            <>
              <input
                className="input sm"
                value={draft}
                maxLength={60}
                autoFocus
                placeholder="Team name"
                aria-label="Team name"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commit(t.id);
                  if (e.key === 'Escape') setEditing(null);
                }}
                data-testid="preset-name-input"
              />
              <button className="btn sm primary" onClick={() => commit(t.id)} data-testid="preset-name-save">
                Save name
              </button>
            </>
          ) : (
            <>
              <b className="small" data-testid="preset-name">
                {t.name ?? <span className="faint">Unnamed</span>}
              </b>
              <button
                className="btn ghost sm"
                onClick={() => {
                  setDraft(t.name ?? '');
                  setEditing(t.id);
                }}
                aria-label="Name this team"
                title="Name this team"
                data-testid="preset-rename"
              >
                <Pencil size={13} />
              </button>
            </>
          )}
          <span style={{ flex: 1 }} />
          <Copy size={13} className="faint" />
          <CopyTeamMenu members={t.members} from="chaos" testId="preset-copy-to" />
        </div>
      ))}
    </div>
  );
}
