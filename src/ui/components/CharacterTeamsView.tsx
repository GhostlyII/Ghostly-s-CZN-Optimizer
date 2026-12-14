import { useState } from 'react';
import type { AttributeId } from '../../domain/types';
import { isDamageDealer, supportBreadth, type TeamOption } from '../../domain/teams/recommend';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { AttrDot, Avatar } from './common';
import { CopyTeamMenu } from './TeamPresets';
import { teamCues } from './TeamRecommender';


/**
 * Right-click > Open in Teams (redesigned 5.0.125, the owner's pick "ranked rows"): a header for the character, then one collapsible section per
 * attribute with numbered full-width team rows. Rows stack instead of sitting side by side, so nothing is squeezed at any window width.
 */
export function CharacterTeamsView(props: {
  characterId: string;
  groups: { attribute: AttributeId; teams: TeamOption[] }[];
  /** True when a weakness is picked (only those attributes are listed). */
  filtered: boolean;
  /** Show 4 more teams of one attribute (the parent finds them). */
  onMore?(attribute: AttributeId): void;
  /** Keys `char:<attribute>` with nothing more to show. */
  noMore?: ReadonlySet<string>;
}) {
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  const c = gd.characterById[props.characterId];
  const [closed, setClosed] = useState<Set<string>>(new Set());
  if (!c) return null;
  const dealer = isDamageDealer(gd, c.id);
  const breadth = dealer ? null : supportBreadth(c.id);
  const attrName = (a: string) => gd.attributes.find((x) => x.id === a)?.name ?? a;
  const roleIn = (t: TeamOption) => (t.main === c.id ? 'Main DPS' : t.roles.find((m) => m.characterId === c.id)?.roles.join(', ') || 'Teammate');
  const shared = (teams: TeamOption[], i: number) =>
    i === 0 ? [] : teams[i].members.filter((m) => m !== c.id && teams.slice(0, i).some((p) => p.members.includes(m)));
  const toggle = (a: string) => setClosed((s) => { const n = new Set(s); if (n.has(a)) n.delete(a); else n.add(a); return n; });
  const jump = (a: string) => {
    setClosed((s) => { const n = new Set(s); n.delete(a); return n; });
    window.setTimeout(() => document.getElementById(`ct-attr-${a}`)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 0);
  };

  return (
    <div className="ct-view" data-testid="character-teams">
      <div className="ct-head">
        <span className="ct-face">
          <Avatar character={c} size={64} />
          <span className="ct-face-attr"><AttrDot attr={c.attribute} size={18} /></span>
        </span>
        <div className="stack tight" style={{ minWidth: 0 }}>
          <b className="ct-name">{c.name}</b>
          <span className="small muted row" style={{ gap: 6 }}>
            <AttrDot attr={c.attribute} size={14} /> {attrName(c.attribute)} · {dealer ? 'Damage dealer' : 'Support'}
          </span>
          {breadth && breadth !== 'unknown' && (
            <span className="tiny faint" data-testid="ct-breadth">
              {breadth === 'general' ? 'Suits several Main DPS attributes' : 'Specialised: its team buffs go to certain attributes or characters'} (inferred from its team buffs).
            </span>
          )}
        </div>
        {props.groups.length > 1 && (
          <nav className="ct-jump" aria-label="Jump to an attribute">
            {props.groups.map((g) => (
              <button key={g.attribute} className="chip" onClick={() => jump(g.attribute)} data-testid={`ct-jump-${g.attribute}`}>
                <AttrDot attr={g.attribute} size={14} /> {attrName(g.attribute)} <span className="faint">{g.teams.length}</span>
              </button>
            ))}
          </nav>
        )}
      </div>

      {props.groups.map((g) => {
        const open = !closed.has(g.attribute);
        return (
          <section key={g.attribute} id={`ct-attr-${g.attribute}`} className="ct-section" data-testid={`teams-for-attr-${g.attribute}`}>
            <button className="ct-section-head" onClick={() => toggle(g.attribute)} aria-expanded={open} data-testid={`ct-toggle-${g.attribute}`}>
              <span>{open ? '▾' : '▸'}</span>
              <AttrDot attr={g.attribute} size={16} />
              <b>{attrName(g.attribute)} Main DPS</b>
              <span className="tiny faint">
                {g.teams.length} team{g.teams.length === 1 ? '' : 's'}
                {props.filtered ? '' : ' (all attributes)'}
              </span>
            </button>
            {open && (
              <ol className="ct-rows">
                {g.teams.map((t, i) => {
                  const cues = teamCues(t, [g.attribute], attrName, (id) => gd.characterById[id]?.attribute);
                  const dup = shared(g.teams, i);
                  return (
                    <li key={t.key} className="ct-row" data-testid="ct-row">
                      <span className="ct-rank">{i + 1}</span>
                      <div className="ct-members">
                        {t.roles.map((m) => {
                          const mc = gd.characterById[m.characterId];
                          if (!mc) return null;
                          return (
                            <button key={m.characterId} className={`ct-member ${m.characterId === c.id ? 'focus' : ''}`} onClick={() => go('character', { characterId: mc.id })} title={`${mc.name}: ${m.roles.join(', ')}`}>
                              <span className="ct-member-face">
                                <Avatar character={mc} size={48} />
                                <span className="ct-member-attr"><AttrDot attr={mc.attribute} size={14} /></span>
                              </span>
                              <span className="ct-member-name ellipsis">{mc.name}</span>
                              <span className="ct-member-roles">{m.roles.join(' · ')}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="ct-info">
                        <div className="team-cues">
                          {cues.coverage.map((cv) => (
                            <span key={cv.label} className={`cue ${cv.has ? 'ok' : 'miss'}`} data-testid="team-role-cue" data-has={cv.has ? 'yes' : 'no'} title={cv.has ? `${cv.label}: covered` : `No ${cv.label} in this team`}>
                              {cv.has ? cv.label : `No ${cv.label}`}
                            </span>
                          ))}
                        </div>
                        <span className="tiny muted" data-testid="ct-note">
                          {c.name}: {roleIn(t)} in this team.
                          {dup.length ? ` Shares ${dup.map((m) => gd.characterById[m]?.name ?? m).join(', ')} with a team above (no more different team was available).` : ''}
                        </span>
                      </div>
                      <div className="ct-actions">
                        <CopyTeamMenu members={t.members} from="any" label="Use this team…" testId={`ct-use-${g.attribute}-${i}`} />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            {open && props.onMore && (
              <div className="ct-more team-more">
                <button className="btn sm" disabled={props.noMore?.has(`char:${g.attribute}`)} onClick={() => props.onMore?.(g.attribute)} data-testid={`ct-more-${g.attribute}`}>
                  Show 4 more teams
                </button>
                {props.noMore?.has(`char:${g.attribute}`) && <span className="tiny faint">No more recommended teams</span>}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
