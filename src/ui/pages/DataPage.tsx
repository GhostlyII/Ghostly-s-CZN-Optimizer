import { SectionTabs } from '../components/SectionTabs';
import { enemyLevel, MAX_ENEMY_LEVEL } from '../../domain/relics/enemyDefense';
import { useRemembered } from '../pagePrefs';
import { Download, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildGameData, BUNDLED_RAW } from '../../domain/gameData';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { communitySources } from '../../domain/communitySources';
import { Avatar, AttrDot, Callout, ClassTag, ConfidenceBadge, ExternalLink, OpenDocsButton, SetBadge, Stars } from '../components/common';
import { EditableValue, GameDataEditsCard } from '../components/GameDataEdit';
import { editKey } from '../../domain/gameData/edits';
import { charactersCsv, relicsCsv, setsCsv } from '../phase4/dataMeta';
import { BossesTab } from '../phase4/BossesTab';
import { CsvButton, DataSearch, DocsButtons, FreshnessCard, KnownGaps, OverviewCards, RelicsTab, ValidationPanel } from '../phase4/DataExtras';
import '../styles/round1p0X.css';

type Tab = 'overview' | 'characters' | 'sets' | 'relics' | 'bosses' | 'tables' | 'formulas' | 'sources' | 'override';

const SECTIONS: { value: Tab; label: string; testId?: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'characters', label: 'Characters' },
  { value: 'sets', label: 'Sets' },
  { value: 'relics', label: 'Relics' },
  { value: 'bosses', label: 'Bosses' },
  { value: 'tables', label: 'Stat tables' },
  { value: 'formulas', label: 'Formulas' },
  { value: 'sources', label: 'Sources' },
  { value: 'override', label: 'Update data' },
];

export function DataPage() {
  const [tab, setTab] = useRemembered<Tab>('czno.data.tab', 'overview', (v): v is Tab => typeof v === 'string' && ['overview', 'characters', 'sets', 'relics', 'bosses', 'tables', 'formulas', 'sources', 'override'].includes(v));
  return (
    <div className="page" data-testid="page-data">
      <div className="page-head">
        <div>
          <h1>Game data</h1>
          <p>Everything the calculator and optimizer know about the game, with where it came from and how sure it is.</p>
        </div>
      </div>
      <SectionTabs label="Game data sections" value={tab} onChange={setTab} options={SECTIONS}>
        <div className="game-data-search">
          <DataSearch onPick={(h) => setTab(h.tab as Tab)} />
        </div>
        {tab === 'overview' && <Overview onTab={(t) => setTab(t as Tab)} />}
        {tab === 'characters' && <CharactersTable />}
        {tab === 'sets' && <SetsTable />}
        {tab === 'relics' && <RelicsTab />}
        {tab === 'bosses' && <BossesTab />}
        {tab === 'tables' && <StatTables />}
        {tab === 'formulas' && <Formulas />}
        {tab === 'sources' && <Sources />}
        {tab === 'override' && <Override />}
      </SectionTabs>
    </div>
  );
}

function Overview(props: { onTab(tab: string): void }) {
  const gd = useApp((s) => s.gd);
  const validation = useMemo(() => buildGameData(BUNDLED_RAW), []);
  const missing = gd.characters.filter((c) => !c.baseStats);
  return (
    <div className="grid cols-2">
      <OverviewCards onTab={props.onTab} />
      <FreshnessCard onUpdate={() => props.onTab('override')} />
      <GameDataEditsCard />
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Data version {gd.meta.dataVersion}</h2>
        <p className="small muted" style={{ margin: 0 }}>
          {gd.meta.gameState}
        </p>
        <div className="kv">
          <span>Characters</span>
          <span>{gd.characters.length} released</span>
          <span>Build types</span>
          <span>{gd.profiles.length}</span>
          <span>Memory Fragment sets</span>
          <span>
            {gd.sets.length} ({gd.sets.filter((s) => s.pieces === 2).length} two-piece, {gd.sets.filter((s) => s.pieces === 4).length} four-piece)
          </span>
          <span>Slots</span>
          <span>{gd.slots.map((s) => `${s.numeral} ${s.name}`).join(', ')}</span>
          <span>Rarities</span>
          <span>{gd.rarities.map((r) => `${r.name} (max +${r.maxLevel}, ${r.startingSubstats} starting sub-stats)`).join('; ')}</span>
        </div>
        <ValidationPanel errors={validation.errors} />
      </div>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Known gaps and assumptions</h2>
        <KnownGaps missing={missing.map((c) => c.name)} />
        <div className="row wrap">
          <span className="small muted">The full list is in LIMITATIONS.md and how to update the data in DATA_MAINTENANCE.md (documentation folder).</span>
          <OpenDocsButton />
          <DocsButtons />
        </div>
      </div>
    </div>
  );
}

function CharactersTable() {
  const gd = useApp((s) => s.gd);
  const go = useUi((s) => s.go);
  return (
    <div className="stack">
    <div className="row"><CsvButton name="czn-characters.csv" make={() => charactersCsv(gd)} testId="csv-characters" /></div>
    <div className="card" style={{ padding: 0, overflow: 'auto' }}>
      <table className="tbl">
        <thead>
          <tr>
            <th>Character</th>
            <th>Rarity</th>
            <th>Class</th>
            <th>Attribute</th>
            <th>Faction</th>
            <th className="num">ATK</th>
            <th className="num">DEF</th>
            <th className="num">HP</th>
            <th>Stat potentials</th>
            <th className="num">Build types</th>
            <th>Sources</th>
          </tr>
        </thead>
        <tbody>
          {gd.characters.map((c) => (
            <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => go('character', { characterId: c.id })}>
              <td className="nowrap">
                <span className="row" style={{ gap: 6 }}><Avatar character={c} size={22} /><b>{c.name}</b></span>
              </td>
              <td>
                <Stars n={c.rarity} />
              </td>
              <td>
                <ClassTag cls={c.class} />
              </td>
              <td className="nowrap">
                <AttrDot attr={c.attribute} /> {gd.attributes.find((a) => a.id === c.attribute)?.name ?? c.attribute}
              </td>
              <td className="small muted">{c.faction ?? '-'}</td>
              <td className="num">{c.baseStats ? <EditableValue editKey={editKey.character(c.id, 'atk')} value={c.baseStats.atk} testId={`edit-${c.id}-atk`} /> : <span className="warn-text">?</span>}</td>
              <td className="num">{c.baseStats ? <EditableValue editKey={editKey.character(c.id, 'def')} value={c.baseStats.def} /> : <span className="warn-text">?</span>}</td>
              <td className="num">{c.baseStats ? <EditableValue editKey={editKey.character(c.id, 'hp')} value={c.baseStats.hp} /> : <span className="warn-text">?</span>}</td>
              <td className="small muted">{c.potentials.filter((p) => p.stat).map((p) => `${p.rank}: +${p.stat!.max}% ${gd.statById[p.stat!.stat].label}`).join(', ') || '-'}</td>
              <td className="num">{gd.profilesByCharacter[c.id]?.length ?? 0}</td>
              <td className="small muted">{c.sources.map((s) => gd.sourceById[s.source]?.name.split(' - ')[0] ?? s.source).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
}

function SetsTable() {
  const gd = useApp((s) => s.gd);
  return (
    <div className="stack">
    <div className="row"><CsvButton name="czn-sets.csv" make={() => setsCsv(gd)} testId="csv-sets" /></div>
    <div className="grid cols-2">
      {gd.sets.map((s) => (
        <div key={s.id} className="card tight stack tight">
          <div className="row">
            <SetBadge setId={s.id} />
            <span className="badge">{s.pieces}-piece</span>
            <ConfidenceBadge level={s.confidence} />
          </div>
          <div className="small" style={{ whiteSpace: 'pre-line' }}>{s.effectText}</div>
          <div className="small muted">
            Modelled as:{' '}
            {s.effects
              .map((e) => (e.kind === 'stat' ? `always +${e.value} ${gd.statById[e.stat].label}` : e.kind === 'conditionalStat' ? `combat-only +${e.value} ${gd.statById[e.stat].label} (default uptime ${Math.round(e.defaultUptime * 100)}%)` : `combat-only +${e.value}% damage${e.scope === 'team' ? ' (team)' : ''} (default ${Math.round(e.defaultUptime * 100)}%)`))
              .join('; ')}
          </div>
          <div className="row wrap small" style={{ gap: 8 }}>
            <span className="muted">Values:</span>
            {s.effects.map((e, i) => (
              <span key={i} className="row" style={{ gap: 2, display: 'inline-flex' }}>
                <EditableValue editKey={editKey.set(s.id, i)} value={e.value} suffix={e.kind === 'damageAmount' || gd.statById[e.stat]?.percent ? '%' : ''} testId={`edit-set-${s.id}-${i}`} />
                <span className="faint">{e.kind === 'damageAmount' ? 'damage' : gd.statById[e.stat]?.label}</span>
              </span>
            ))}
          </div>
          {s.farmedIn && <div className="tiny faint">Farm: {s.farmedIn}</div>}
          {s.note && <div className="tiny warn-text">{s.note}</div>}
          <div className="tiny faint">Sources: {s.sources.map((x) => gd.sourceById[x]?.name ?? x).join('; ')}</div>
        </div>
      ))}
    </div>
    </div>
  );
}

function StatTables() {
  const gd = useApp((s) => s.gd);
  return (
    <div className="grid cols-2">
      <div className="card">
        <h2>Main stats: value at +0 → max level</h2>
        <div className="tbl-scroll"><table className="tbl">
          <thead>
            <tr>
              <th>Stat</th>
              {gd.rarities.map((r) => (
                <th key={r.id} className="num">
                  {r.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {gd.stats
              .filter((s) => gd.mainStatRanges[s.id])
              .map((s) => (
                <tr key={s.id}>
                  <td>{s.label}</td>
                  {gd.rarities.map((r) => {
                    const v = gd.mainStatRanges[s.id]?.[r.id];
                    return (
                      <td key={r.id} className="num">
                        {v ? `${v[0]} → ${v[1]}` : '-'}
                      </td>
                    );
                  })}
                </tr>
              ))}
          </tbody>
        </table></div>
        <p className="small muted">Which slot can roll which main stat: {gd.slots.map((s) => `${s.numeral} ${s.mainStats.map((m) => gd.statById[m].label).join('/')}`).join(' · ')}.</p>
      </div>
      <div className="card">
        <h2>Sub-stats: value of one roll</h2>
        <div className="tbl-scroll"><table className="tbl">
          <thead>
            <tr>
              <th>Stat</th>
              {gd.rarities.map((r) => (
                <th key={r.id} className="num">
                  {r.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {gd.substatPool.map((st) => (
              <tr key={st}>
                <td>{gd.statById[st].label}</td>
                {gd.rarities.map((r) => {
                  const v = gd.substatRolls[st]?.[r.id];
                  return (
                    <td key={r.id} className="num">
                      {v ? `${v.min} - ${v.max}` : '-'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table></div>
        <p className="small muted">
          Each level adds a new sub-stat (while fewer than 4) or one more roll to a random existing sub-stat, so a fragment has (starting sub-stats + level) rolls in total. The values match the game's own tables.
        </p>
      </div>
    </div>
  );
}

function Formulas() {
  const gd = useApp((s) => s.gd);
  const f = gd.formulas;
  return (
    <div className="grid cols-2">
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Character stats</h2>
        <p className="small mono" style={{ margin: 0 }}>{f.statFormula.text}</p>
        <ConfidenceBadge level={f.statFormula.confidence} />
        <p className="small muted" style={{ margin: 0 }}>{f.statFormula.partnerFlatScaledByMemoryPctNote}</p>
        <div className="kv">
          <span>Base Crit Chance</span>
          <span>
            <EditableValue editKey={editKey.formula('baseCritRate')} value={f.baseCritRate.value} suffix="%" testId="edit-base-crit" /> <ConfidenceBadge level={f.baseCritRate.confidence} />
          </span>
          <span>Base Crit DMG</span>
          <span>
            <EditableValue editKey={editKey.formula('baseCritDmg')} value={f.baseCritDmg.value} suffix="%" /> <ConfidenceBadge level={f.baseCritDmg.confidence} />
          </span>
          <span>Base Ego Recovery</span>
          <span>
            <EditableValue editKey={editKey.formula('baseEgoRecovery')} value={f.baseEgoRecovery.value} /> <ConfidenceBadge level={f.baseEgoRecovery.confidence} />
          </span>
        </div>
      </div>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Damage model</h2>
        <p className="small mono" style={{ margin: 0 }} data-testid="formula-damage">
          ATK cards: card% × hits × ATK × {f.damage.atkCoefficient} × (1 + Element DMG%) × (1 + Damage Amount%) × (1 + Extra Attack / DoT DMG%, for those hits) × crit × weakness (× enemy in Relics compare)
          <br />
          DEF cards: the same with ({f.damage.defBased.defCoefficient} × DEF + {f.damage.defBased.atkCoefficient} × ATK) in place of ATK
          <br />
          crit = × Crit DMG (critical hit); expected crit = 1 + min(Crit Chance, 100%) × (Crit DMG multiplier − 1); weakness = × {f.damage.elementalAdvantage}
          <br />
          Fixed Damage = card% × ATK (or the DEF term) × {f.damage.atkCoefficient}, with no bonus, crit or enemy defense
        </p>
        {/* 5.0.132 (the owner: "ways users can see our damage formula"): how the groups combine, the constants and enemy defense, in words. */}
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }} data-testid="formula-damage-notes">
          <li>The groups (Element DMG, Damage Amount, Extra Attack / DoT DMG, crit, weakness, enemy) multiply each other. Within Damage Amount, Relics compare adds the relic and card bonuses. The optimizer multiplies each set bonus on its own.</li>
          <li>{f.damage.atkCoefficient} is the game's own constant (dmg_revise_rate). It scales every number the same way, so it never changes a ranking.</li>
          <li>Enemy defense: the game's enemy stat levels each have a damage rate ({[1, 135, MAX_ENEMY_LEVEL].map((l) => enemyLevel(l)).filter((x): x is NonNullable<typeof x> => !!x).map((x) => `level ${x.level}: ${x.rate}`).join(', ')}); stages use their own enemy rows. Scores and the optimizer leave it out because it is the same factor for every build's ATK / DEF hits; Relics compare can apply a level (Fixed Damage left as it is).</li>
          <li>Statuses use their own game numbers: Vulnerable +50% damage taken, Morale +20% Damage Amount per stack, Punishment / Mark / Counterattack / Agony deal their own damage.</li>
          <li>To see the formula with real numbers: Relics → compare pieces → "Show the math" under the estimate.</li>
        </ul>
        <p className="small muted" style={{ margin: 0 }}>{f.damage.critModelNote}</p>
        <p className="small muted" style={{ margin: 0 }}>Weighted stats with kit damage uses this expected-damage model and the configured damage mix. Damage uses a 100% direct critical hit, with applicable combat bonuses active, before enemy damage reduction. Neither value predicts a complete combat rotation.</p>
        <ConfidenceBadge level={f.damage.confidence} />
        <h3 style={{ margin: '8px 0 0' }}>Shield / heal</h3>
        <p className="small mono" style={{ margin: 0 }}>{f.shieldHeal.text}</p>
        <h3 style={{ margin: '8px 0 0' }}>Set effect stacking</h3>
        <p className="small muted" style={{ margin: 0 }}>
          Default: {f.setBonusStacking.mode === 'once' ? 'Count once' : 'Stack at each threshold'}. {f.setBonusStacking.note}
        </p>
      </div>
    </div>
  );
}

function Sources() {
  const gd = useApp((s) => s.gd);
  const communityOn = useApp((s) => s.account.settings.showCommunitySources === true);
  const providers = [
    { name: 'Prydwen', url: 'https://www.prydwen.gg/chaos-zero-nightmare/', description: "Community source, credited: team suggestions (offered as alternatives), databases and formula references. Builds come from the game's own recommendations.", matches: (id: string) => id.startsWith('prydwen-') },
    { name: "Sproot's Nightmare Spreadsheet", url: 'https://docs.google.com/spreadsheets/d/1-KkQUFrjD_2Un3zMDmypCwZFVF5VmowswqYdLt9MOw8/', description: "Community source, credited: team examples and partner picks (offered as alternatives). Builds come from the game's own recommendations.", matches: (id: string) => id.startsWith('sproot-') },
    { name: 'Chaos Zero Nightmare game data', description: 'Game tables and observed character stats. Numerical game data takes priority over community references.', matches: (id: string) => id === 'game-files' || id === 'game-screens' },
    { name: 'czn.gg', url: 'https://czn.gg/', description: 'Supplementary character and Memory Fragment data.', matches: (id: string) => id === 'czngg' || id.startsWith('czn-gg-') },
    { name: 'hub-czn', url: 'https://github.com/sostenesfreitas/hub-czn', description: 'Import compatibility and open-source protocol references.', matches: (id: string) => id === 'hub-czn' },
    { name: 'Vribbels CZN Optimizer', url: 'https://github.com/Ikkoru/Vribbels-CZN-Optimizer', description: 'Open-source optimizer references and typical deck settings.', matches: (id: string) => id === 'vribbels-czn-optimizer' },
    { name: 'GameWith', url: 'https://gamewith.net/chaoszeronightmare/', description: 'Supplementary historical stat references.', matches: (id: string) => id.startsWith('gamewith-') },
  ];
  // Preserve unknown override sources rather than silently hiding their credit.
  const other = gd.sources.filter(s => !providers.some(p => p.matches(s.id)));
  return (
    <div className="stack">
      <p className="small muted">Sources are grouped by provider. Specific references remain linked alongside the recommendations and game data they support.</p>
      <Callout kind="info" dismissKey="data-source-preferred"><span data-testid="source-preferred">Which one wins: builds are the game's own recommendations (sets, main stats and valid sub-stats), weighed by the app's math; numbers come from the game's own data first. Prydwen and Sproot are community sources, credited; their team suggestions are offered as alternatives (see each provider below).</span></Callout>
      {providers.filter(p => gd.sources.some(s => p.matches(s.id))).map((p) => (
        <div key={p.name} className="card tight stack">
          <div className="row wrap"><b>{p.name}</b>{p.url && <ExternalLink href={p.url}>Visit source</ExternalLink>}</div>
          <div className="small muted">{p.description}</div>
          <div className="tiny faint" data-testid="source-dates">{sourceDates(gd.sources.filter((s) => p.matches(s.id)))}</div>
        </div>
      ))}
      {other.map((s) => (
        <div key={s.id} className="card tight">
          <div className="row wrap">
            <b>{s.name}</b>
            <span className="badge">{s.type}</span>
            {s.url ? <ExternalLink href={s.url}>open</ExternalLink> : <span className="small faint">no web page</span>}
          </div>
          <div className="small muted">
            Retrieved {s.retrieved}
            {s.pageUpdated ? ` · page updated ${s.pageUpdated}` : ''}
            {s.archived ? ` · archive snapshot ${s.archived}` : ''}
          </div>
          {s.method && <div className="small">{s.method}</div>}
          {s.notes && <div className="small muted">{s.notes}</div>}
        </div>
      ))}
      {communityOn && (
        <div className="card tight stack" data-testid="community-sources">
          <h2>Community sources</h2>
          <p className="small muted">Sites the community keeps for builds, teams and tier lists. They are not used for the app's numbers; open one to read it yourself. Nothing is loaded until you click.</p>
          {communitySources.map((s) => (
            <div key={s.id} className="stack tight" data-testid={`community-source-${s.id}`}>
              <div className="row wrap">
                <b>{s.name}</b>
                <ExternalLink href={s.url}>Open in browser</ExternalLink>
                {s.offers.map((o) => <span key={o} className="badge">{o}</span>)}
              </div>
              <div className="small muted">{s.credit}</div>
            </div>
          ))}
        </div>
      )}
      <div className="card tight stack">
        <h2>Account Sync credits</h2>
        <p className="small muted">Protocol references come from hub-czn and the Ikkoru fork of Vribbels CZN Optimizer (MIT). The optional sync engine uses mitmproxy (MIT). License notices are stored with the component.</p>
      </div>
      <div className="card tight stack">
        <h2>Build grade scale</h2>
        <p className="small muted">The grade scale is adapted from Fribbels’ optimizer.</p>
      </div>
      <p className="small muted">
        Ghostly’s CZN Optimizer is an unofficial fan tool. Recommendations belong to their authors; please support Sproot and Prydwen. Chaos Zero Nightmare is a trademark of its owners.
      </p>
    </div>
  );
}

function Override() {
  const gd = useApp((s) => s.gd);
  const setGameDataOverride = useApp((s) => s.setGameDataOverride);
  const toast = useUi((s) => s.toast);
  const confirm = useUi((s) => s.confirm);
  const [error, setError] = useState<string | null>(null);
  const example = JSON.stringify(
    {
      kind: 'czno-gamedata-override',
      version: 1,
      dataVersion: '2026.11.01-community',
      description: 'Adds new character X',
      characters: [{ ...gd.characterById.anika, name: 'Anika' }],
    },
    null,
    2,
  ).slice(0, 600);
  return (
    <div className="grid cols-2">
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Update game data without reinstalling</h2>
        <p className="small muted" style={{ margin: 0 }}>
          When the game adds characters or sets, a game-data override file (JSON) can add or replace characters, build types, sets and formula constants. It is validated with the same checks as the bundled data and is rejected if anything is inconsistent.
        </p>
        <Callout kind={gd.override.active ? 'warn' : 'info'}>
          {gd.override.active ? `An override is active: ${gd.override.description ?? ''} (${gd.override.dataVersion ?? 'no version'})` : 'No override is active; the app uses the data it was built with.'}
        </Callout>
        <div className="row wrap">
          {window.czno && (
            <button
              className="btn primary"
              onClick={async () => {
                const r = await window.czno!.files.openText();
                if (r.canceled || !r.text) return;
                try {
                  const res = setGameDataOverride(JSON.parse(r.text));
                  if (res.ok) {
                    setError(null);
                    toast('Game data override applied.', 'success');
                  } else setError(res.error);
                } catch (e) {
                  setError(`Not valid JSON: ${(e as Error).message}`);
                }
              }}
            >
              <Upload size={14} /> Load override file
            </button>
          )}
          {gd.override.active && (
            <button
              className="btn"
              onClick={async () => {
                if (await confirm({ title: 'Remove the override?', body: 'The app will go back to its bundled game data.', confirmLabel: 'Remove' })) setGameDataOverride(null);
              }}
            >
              Remove override
            </button>
          )}
          {window.czno && (
            <button
              className="btn"
              onClick={async () => {
                const text = JSON.stringify({ kind: 'czno-gamedata-override', version: 1, dataVersion: `${gd.meta.dataVersion}-export`, description: 'Full copy of the current game data, ready to edit', characters: gd.characters, profiles: gd.profiles, sets: gd.sets }, null, 2);
                await window.czno!.files.saveText('czno-gamedata-current.json', text);
              }}
            >
              <Download size={14} /> Export current data as an override template
            </button>
          )}
        </div>
        {error && (
          <Callout kind="bad" title="Override rejected">
            <span style={{ whiteSpace: 'pre-line' }}>{error}</span>
          </Callout>
        )}
      </div>
      <div className="card">
        <h2>Format</h2>
        <pre className="small mono" style={{ whiteSpace: 'pre-wrap', margin: 0, maxHeight: 320, overflow: 'auto' }}>
          {example}…
        </pre>
        <div className="row wrap">
          <span className="small muted">Items are matched by id; a matching id replaces the bundled entry, a new id adds one. Details: DATA_MAINTENANCE.md in the documentation folder.</span>
          <OpenDocsButton />
        </div>
      </div>
    </div>
  );
}

/** GD8: the span of dates a provider's pages were read, from the sources file. */
function sourceDates(list: { retrieved: string; pageUpdated?: string | null }[]): string {
  const read = list.map((x) => x.retrieved).filter(Boolean).sort();
  if (!read.length) return 'No dates recorded.';
  const upd = list.map((x) => x.pageUpdated).filter((x): x is string => !!x).sort();
  return `Read ${read[0] === read[read.length - 1] ? read[0] : `${read[0]} to ${read[read.length - 1]}`}${upd.length ? ` · pages updated ${upd[0]}${upd.length > 1 && upd[upd.length - 1] !== upd[0] ? ` to ${upd[upd.length - 1]}` : ''}` : ''} (${list.length} reference${list.length === 1 ? '' : 's'}).`;
}
