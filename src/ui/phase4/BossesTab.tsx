import { useMemo, useState } from 'react';
import { MODE_LABEL, bossData, bossEntries, entryLabel, phaseSummary, type BossEntry, type BossMode } from '../../domain/teams/bosses';
import { useApp } from '../../state/store';
import { AttrDot, Callout, GameImage, InfoTip } from '../components/common';
import '../styles/phase3.css';
import '../styles/phase4.css';

/**
 * Game data → Bosses (2026-11-23): every boss in data/game/bosses.json with its face and its season fights. Reference only.
 * Facts vs inferences follow "CZN - Teams Boss Research 2026-11-23": the attribute is the one the game recommends for the fight
 * (a fact from the tables); reading it as a weakness is the Teams page's inference and is said so here.
 */
export function BossesTab() {
  const gd = useApp((s) => s.gd);
  const attrName = (a: string) => gd.attributes.find((x) => x.id === a)?.name ?? a;
  const [text, setText] = useState('');
  const [mode, setMode] = useState<BossMode | null>(null);
  const byBoss = useMemo(() => {
    const m = new Map<string, BossEntry[]>();
    for (const e of bossEntries()) m.set(e.bossId, [...(m.get(e.bossId) ?? []), e]);
    return m;
  }, []);
  const q = text.trim().toLowerCase();
  const bosses = bossData.bosses.filter((b) => {
    const fights = byBoss.get(b.id) ?? [];
    if (mode && !fights.some((f) => f.mode === mode)) return false;
    if (!q) return true;
    return (b.name ?? '').toLowerCase().includes(q) || (b.family ?? '').toLowerCase().includes(q) || fights.some((f) => f.attributes.some((a) => attrName(a).toLowerCase().includes(q)));
  });
  return (
    <div className="stack" data-testid="bosses-tab">
      <p className="small muted" style={{ margin: 0 }}>
        {bossData.bosses.length} bosses from the game's own tables. The color dots are the attribute <b>the game recommends for the fight</b>; it can change between seasons and phases. Teams uses these attributes as suggested weaknesses.
      </p>
      <div className="row wrap" style={{ gap: 6 }}>
        <input className="input kbd-search" placeholder="Search bosses, families, attributes…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search bosses" data-testid="bosses-tab-search" />
        <button className={`chip ${mode === null ? 'on' : ''}`} onClick={() => setMode(null)}>All</button>
        {(Object.keys(MODE_LABEL) as BossMode[]).map((m) => (
          <button key={m} className={`chip ${mode === m ? 'on' : ''}`} onClick={() => setMode(mode === m ? null : m)} data-testid={`bosses-tab-mode-${m}`}>
            {MODE_LABEL[m]}
          </button>
        ))}
        <span className="small faint" data-testid="bosses-tab-count">{bosses.length} shown</span>
      </div>
      <div className="bosses-list">
        {bosses.map((b) => {
          const fights = (byBoss.get(b.id) ?? []).filter((f) => !mode || f.mode === mode);
          const name = b.name ?? `Boss ${b.id}`;
          return (
            <div key={b.id} className="card tight bosses-row" data-testid={`bosses-tab-${b.id}`}>
              <span className="boss-face bosses-face">
                <GameImage path={b.picture} alt={name}>
                  <span className="boss-face-fallback">{name.slice(0, 1)}</span>
                </GameImage>
              </span>
              <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <b>{name}</b>
                  {!b.name && <span className="badge" title="The game's tables have no English name for this boss">no English name</span>}
                  {b.nameFrom && b.nameFrom.startsWith('stage') && <span className="badge warn" title={b.nameFrom}>name inferred</span>}
                </div>
                {fights.length ? (
                  <table className="tbl small bosses-fights">
                    <thead>
                      <tr>
                        <th>Fight</th>
                        <th>
                          Recommended <InfoTip>The ego attribute the game recommends for this fight (from its tables), phase 1 first.</InfoTip>
                        </th>
                        <th>Mechanics</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fights.map((f) => (
                        <tr key={f.id}>
                          <td className="nowrap">
                            {entryLabel(f)}
                            {f.form && <span className="tiny faint"> · {f.form}</span>}
                          </td>
                          <td>
                            <span className="row" style={{ gap: 4 }}>
                              {f.attributes.map((a) => <AttrDot key={a} attr={a} size={14} />)}
                              <span className="muted">{phaseSummary(f, attrName)}</span>
                            </span>
                          </td>
                          <td>
                            {f.mechanics.length ? (
                              <details>
                                <summary className="muted" style={{ cursor: 'pointer' }}>{f.mechanics.length} from the game</summary>
                                {f.mechanics.map((m, i) => (
                                  <div key={`${i}-${m.source}`} className="tiny" style={{ marginTop: 4 }}>
                                    <b>{m.title}</b> {m.text}
                                  </div>
                                ))}
                              </details>
                            ) : (
                              <span className="faint">{f.mode === 'sortie' ? 'none in the tables for this mode' : 'none'}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <span className="small faint">No season fight in the game's tables{mode ? ' for this mode' : ''}.</span>
                )}
                {b.description && (
                  <details>
                    <summary className="tiny muted" style={{ cursor: 'pointer' }}>Story</summary>
                    <p className="tiny muted" style={{ margin: '4px 0 0' }}>{b.description}</p>
                  </details>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <Callout kind="info" dismissKey="bosses-tables" title="What the game's tables do not say">
        No weakness or resistance list, no dates for seasons (the current season is the app's own setting), no mechanic text for Full-Scale Offensive fights, and the tables call those fights "Sortie" (the game screen says Full-Scale Offensive; matched by its 3-boss layout).
      </Callout>
    </div>
  );
}
