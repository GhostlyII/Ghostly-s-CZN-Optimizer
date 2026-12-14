import { createPortal } from 'react-dom';
import { analyzeRolls } from '../../domain/calc/rolls';
import type { Fragment } from '../../domain/types';
import { savedBuildsUsing } from '../../domain/inventory/laneBInsights';
import { useApp } from '../../state/store';
import { fmtStat } from '../format';
import { Avatar, PieceImage, RollQualityBadge, SetBadge } from './common';
import '../styles/phase2.css';

/**
 * IN12: a pop-up that looks like the game's piece pop-up (the piece picture, its set and slot, main stat, sub-stats with
 * their upgrade rolls, and who wears it), shown beside the pointer while a table row is hovered. It never takes clicks.
 */
export function PiecePreview({ f, x, y }: { f: Fragment; x: number; y: number }) {
  const gd = useApp((s) => s.gd);
  const set = gd.setById[f.setId];
  const owner = f.equippedBy ? gd.characterById[f.equippedBy] : null;
  const loadouts = useApp((s) => s.account.loadouts);
  const builds = savedBuildsUsing(loadouts, f.id);
  const rolls = analyzeRolls(gd, f);
  const W = 290;
  const left = Math.max(8, Math.min(x + 18, window.innerWidth - W - 8));
  const top = Math.max(8, Math.min(y - 20, window.innerHeight - 330));
  return createPortal(
    <div className={`piece-preview rarity-${f.rarity}`} style={{ left, top, width: W }} role="tooltip" data-testid="piece-preview">
      <div className="pp-head">
        <PieceImage setId={f.setId} slot={f.slot} size={64} />
        <div className="stack tight" style={{ minWidth: 0 }}>
          <b className="ellipsis">{set?.name ?? f.setId}</b>
          <span className="small muted">
            {gd.slotById[f.slot].name} ({gd.slotById[f.slot].numeral}) · {gd.rarityById[f.rarity].name} · +{f.level}
          </span>
          <RollQualityBadge f={f} />
        </div>
      </div>
      <div className="pp-main">
        <span>{gd.statById[f.mainStat.stat].label}</span>
        <b>{fmtStat(gd, f.mainStat.stat, f.mainStat.value)}</b>
      </div>
      <div className="pp-subs">
        {f.substats.map((s, i) => {
          const r = rolls.perSubstat[i]?.inferred;
          return (
            <div key={`${s.stat}-${i}`} className="pp-sub">
              <span>
                {gd.statById[s.stat].label}
                {r && r > 1 ? <span className="rolls">+{r - 1}</span> : null}
              </span>
              <b>{fmtStat(gd, s.stat, s.value)}</b>
            </div>
          );
        })}
      </div>
      {set && <div className="tiny muted pp-set" style={{ whiteSpace: 'pre-line' }}>{set.pieces}-piece: {set.effectText}</div>}
      <div className="pp-foot small">
        <SetBadge setId={f.setId} showName={false} />
        {owner ? (
          <span className="row" style={{ gap: 5 }}>
            <Avatar character={owner} size={18} /> Worn by {owner.name}
          </span>
        ) : (
          <span className="faint">Not worn</span>
        )}
        {f.locked && <span className="badge">Locked</span>}
      </div>
      {builds.length > 0 && (
        <div className="tiny muted" data-testid="pp-saved-builds">
          In saved builds: {builds.slice(0, 3).map((l) => `${gd.characterById[l.characterId]?.name ?? l.characterId}: ${l.name}`).join('; ')}
          {builds.length > 3 ? ` and ${builds.length - 3} more` : ''}
        </div>
      )}
    </div>,
    document.body,
  );
}
