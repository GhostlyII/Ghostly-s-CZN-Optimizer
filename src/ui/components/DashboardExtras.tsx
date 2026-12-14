import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { advisorCharacter, adviseRelics, buildRoleOf, relicPoolLabel } from '../../domain/relics/advisor';
import { advisorBuildFor, advisorEpiphaniesFor } from '../../domain/relics/advisorBuild';
import { RELIC_SLOTS, SLOT_LABEL } from '../../domain/relics/relics';
import type { CharacterDef, Fragment } from '../../domain/types';
import type { ImportRecord } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { useUpgradeWatch } from '../../state/upgradeWatch';
import { useRelicChaos, useRelicCountWeakness } from '../relicChaos';
import { RelicWeaknessSwitch } from './RelicWeaknessSwitch';
import { DASH_WIDGET_LABEL, DASH_WIDGETS, moveWidget, type DashLayout } from '../pagePrefs';
import { Avatar, AttrDot, SetBadge, SlotBadge } from './common';
import { RelicChaosSelect } from './RelicChaosSelect';
import { RelicStrip } from './RelicStrip';
import '../styles/phase1.css';

const dateText = (iso: string | undefined | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

/**
 * DB2: the three totals as change tiles. Pieces: how many the last import added, with a tiny bar trend of the last imports.
 * Geared characters: against the last session. Display only.
 */
export function ChangeTiles(props: {
  total: number;
  maxLevel: number;
  equipped: number;
  geared: number;
  gearedBefore: number | null;
  ownedCount: number;
  rosterSize: number;
  missing: CharacterDef[];
  history: ImportRecord[];
}) {
  const last = props.history[0];
  const trend = useMemo(() => props.history.slice(0, 8).reverse().map((h) => h.added), [props.history]);
  const maxBar = Math.max(1, ...trend);
  const gearedDelta = props.gearedBefore === null ? null : props.geared - props.gearedBefore;
  const miss = props.missing;
  return (
    <div className="grid cols-3" style={{ margin: '16px 0' }} data-testid="dash-tiles">
      <div className="card">
        <div className="label">Fragments</div>
        <div className="dash-tile-value num">{props.total.toLocaleString()}</div>
        <div className="small muted">{props.maxLevel} at max level</div>
        <div className="row small dash-tile-change" data-testid="dash-tile-change" style={{ gap: 8 }}>
          {last ? (
            <span className={last.added > 0 ? 'dash-delta up' : 'muted'} title={`Last import: ${last.fileName}${last.at ? `, ${dateText(last.at)}` : ''}`}>
              {last.added > 0 ? `+${last.added}` : 'no new pieces'} in the last import{last.at ? ` (${dateText(last.at)})` : ''}
            </span>
          ) : (
            <span className="muted">No import recorded yet</span>
          )}
          {trend.length > 1 && (
            <svg className="dash-trend" width={trend.length * 7} height={18} role="img" aria-label={`Pieces added by the last ${trend.length} imports: ${trend.join(', ')}`} data-testid="dash-trend">
              {trend.map((n, i) => (
                <rect key={i} x={i * 7} y={18 - Math.max(2, (n / maxBar) * 18)} width={5} height={Math.max(2, (n / maxBar) * 18)} rx={1} fill="currentColor" opacity={i === trend.length - 1 ? 1 : 0.5} />
              ))}
            </svg>
          )}
        </div>
      </div>
      <div className="card">
        <div className="label">Equipped</div>
        <div className="dash-tile-value num">{props.equipped.toLocaleString()}</div>
        <div className="small muted">{props.geared} characters geared</div>
        <div className="small dash-tile-change" data-testid="dash-geared-change">
          {gearedDelta === null ? <span className="muted">Changes since your last session show here</span> : gearedDelta === 0 ? <span className="muted">Same as last session</span> : <span className={gearedDelta > 0 ? 'dash-delta up' : 'dash-delta down'}>{gearedDelta > 0 ? `+${gearedDelta}` : gearedDelta} since last session</span>}
        </div>
      </div>
      <div className="card">
        <div className="label">Roster owned</div>
        <div className="dash-tile-value num">
          {props.ownedCount} / {props.rosterSize}
        </div>
        <div className="small muted">{miss.length === 0 ? 'Every released character' : miss.length <= 4 ? `Missing: ${miss.map((c) => c.name).join(', ')}` : `${miss.length} characters missing`}</div>
      </div>
    </div>
  );
}

/**
 * DB6: suggested relics (chosen Chaos world + General, one shared choice), with pictures (the same advice as the Characters list). 5.0.118: only characters that have at least one suggested
 * piece are listed (best-built first; three, then "Show more"), and a footer says how many have no good fit instead of listing them with nothing useful.
 */
export function SuggestedRelicsWidget(props: { characters: CharacterDef[] }) {
  const go = useUi((s) => s.go);
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const [all, setAll] = useState(false);
  const chaos = useRelicChaos();
  const countWeakness = useRelicCountWeakness();
  const withFit = useMemo(
    () =>
      props.characters.filter((c) => {
        const who = advisorCharacter(c.id, gd.gameTables?.growthGuide?.[c.id]?.validSubstats ?? null, buildRoleOf(gd, account, c.id), advisorBuildFor(gd, account, c.id), countWeakness, advisorEpiphaniesFor(account, c.id));
        return !!who && adviseRelics(who, { chaos }).some((x) => x.pick && !x.pick.fallback);
      }),
    [props.characters, gd, account, chaos, countWeakness],
  );
  const shown = all ? withFit : withFit.slice(0, FIRST_ROWS);
  return (
    <div className="card czn-card dash-relics-card" data-testid="dash-relics">
      <div className="card-head czn-card-head">
        <h2>Suggested relics</h2>
        <span className="row wrap" style={{ marginLeft: 'auto', gap: 10, alignItems: 'center' }}>
          <RelicWeaknessSwitch testId="dash-relic-weakness" />
          <RelicChaosSelect testId="dash-relic-chaos" />
        </span>
        <button className="btn sm ghost" onClick={() => go('relics')}>
          Relics page
        </button>
      </div>
      {props.characters.length === 0 ? (
        <p className="muted small">Equip pieces on a character to see their suggested relics here.</p>
      ) : withFit.length === 0 ? (
        <p className="muted small" data-testid="dash-relics-none">
          {`None of your characters has a good fit in ${relicPoolLabel(chaos)}.`}
        </p>
      ) : (
        <div className="stack dash-relics-list" data-testid="dash-relics-list">
          <div className="dash-relic-slots small muted">
            {RELIC_SLOTS.map((slot) => <span key={slot}>{SLOT_LABEL[slot]}</span>)}
          </div>
          {shown.map((c) => (
            <div key={c.id} className="dash-relic-row" data-testid="dash-relic-row">
              <div className="row dash-relic-who" style={{ gap: 6 }}>
                <Avatar character={c} size={28} />
                <AttrDot attr={c.attribute} size={13} />
                <b className="ellipsis" title={c.name}>
                  {c.name}
                </b>
              </div>
              <RelicStrip characterId={c.id} idPrefix={`dash-${c.id}`} compact slotColumns onOpen={() => go('character', { characterId: c.id })} />
            </div>
          ))}
        </div>
      )}
      {withFit.length > FIRST_ROWS && (
        <div className="dash-relics-more">
          <button className="btn sm" onClick={() => setAll(!all)} data-testid="dash-relics-more">
            {all ? 'Show fewer' : `Show more (${withFit.length - FIRST_ROWS} more)`}
          </button>
        </div>
      )}
    </div>
  );
}

/** Rows shown before "Show more"; after it the list scrolls inside the card, which is as tall as the Characters card beside it. */
const FIRST_ROWS = 6;

/** DB11: the last imports, the pieces changed most recently and the last Keep upgrading? session. */
export function RecentActivity() {
  const gd = useApp((s) => s.gd);
  const history = useApp((s) => s.account.importHistory);
  const inventory = useApp((s) => s.account.inventory);
  const summary = useUpgradeWatch((s) => s.summary);
  const recent = useMemo(() => {
    const stamp = (f: Fragment) => f.updatedAt || f.createdAt || '';
    return inventory.filter((f) => stamp(f)).sort((a, b) => stamp(b).localeCompare(stamp(a))).slice(0, 5);
  }, [inventory]);
  return (
    <div className="card czn-card" data-testid="dash-activity">
      <div className="card-head czn-card-head">
        <h2>Recent activity</h2>
      </div>
      <div className="stack tight small">
        <b className="tiny muted">Last imports</b>
        {history.length === 0 ? (
          <span className="muted">Nothing imported yet.</span>
        ) : (
          history.slice(0, 3).map((h) => (
            <div key={h.id} className="row" style={{ gap: 8 }} data-testid="dash-activity-import">
              <span className="muted num">{dateText(h.at)}</span>
              <span className="ellipsis grow" title={h.fileName}>
                {h.fileName}
              </span>
              <span className="num">
                +{h.added} / {h.updated} updated
              </span>
            </div>
          ))
        )}
        <b className="tiny muted" style={{ marginTop: 6 }}>
          Pieces changed most recently
        </b>
        {recent.length === 0 ? (
          <span className="muted">No pieces yet.</span>
        ) : (
          recent.map((f) => (
            <div key={f.id} className="row" style={{ gap: 8 }} data-testid="dash-activity-piece">
              <span className="muted num">{dateText(f.updatedAt || f.createdAt)}</span>
              <SlotBadge slot={f.slot} />
              <SetBadge setId={f.setId} showName />
              <span className="num muted" style={{ marginLeft: 'auto' }}>
                +{f.level} {gd.rarityById[f.rarity]?.name ?? ''}
              </span>
            </div>
          ))
        )}
        <b className="tiny muted" style={{ marginTop: 6 }}>
          Keep upgrading? last session
        </b>
        <span className={summary ? '' : 'muted'} data-testid="dash-activity-watch">
          {summary ?? 'No session yet in this run of the app.'}
        </span>
      </div>
    </div>
  );
}

/** DB12: show, hide and reorder the Dashboard widgets (remembered on this PC). */
export function CustomizePanel(props: { layout: DashLayout; onChange(l: DashLayout): void }) {
  const { layout } = props;
  return (
    <div className="card" style={{ marginBottom: 16 }} data-testid="dash-customize">
      <div className="card-head">
        <h2>Customize the Dashboard</h2>
        <button className="btn sm ghost" style={{ marginLeft: 'auto' }} onClick={() => props.onChange({ order: [...DASH_WIDGETS], hidden: [] })} data-testid="dash-layout-reset">
          <RotateCcw size={13} /> Reset
        </button>
      </div>
      <div className="stack tight">
        {layout.order.map((id, i) => {
          const hidden = layout.hidden.includes(id);
          return (
            <div key={id} className="row dash-layout-row" data-testid={`dash-layout-${id}`}>
              <span className={hidden ? 'muted' : ''} style={{ flex: 1 }}>
                {DASH_WIDGET_LABEL[id]}
              </span>
              <button className="btn sm icon" disabled={i === 0} onClick={() => props.onChange({ ...layout, order: moveWidget(layout.order, id, -1) })} aria-label={`Move ${DASH_WIDGET_LABEL[id]} up`} data-testid={`dash-layout-up-${id}`}>
                <ArrowUp size={13} />
              </button>
              <button className="btn sm icon" disabled={i === layout.order.length - 1} onClick={() => props.onChange({ ...layout, order: moveWidget(layout.order, id, 1) })} aria-label={`Move ${DASH_WIDGET_LABEL[id]} down`} data-testid={`dash-layout-down-${id}`}>
                <ArrowDown size={13} />
              </button>
              <button
                className="btn sm icon"
                onClick={() => props.onChange({ ...layout, hidden: hidden ? layout.hidden.filter((x) => x !== id) : [...layout.hidden, id] })}
                aria-label={`${hidden ? 'Show' : 'Hide'} ${DASH_WIDGET_LABEL[id]}`}
                title={hidden ? 'Show' : 'Hide'}
                data-testid={`dash-layout-toggle-${id}`}
              >
                {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
