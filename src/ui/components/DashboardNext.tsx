import { Archive, Eye, FileInput, Trash2, TrendingUp, Wand2 } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { accountBuildRanks } from '../../domain/calc/accountRanks';
import { useStatView } from '../statView';
import { assessInventory, verdictCounts } from '../../domain/calc/assessment';
import { newestChaosName } from '../../domain/relics/relics';
import { useApp } from '../../state/store';
import { useUpgradeWatch } from '../../state/upgradeWatch';
import { useUi } from '../../state/ui';
import { ADMIN_TIP, RestartAdminButton, useNeedsAdmin } from './AdminGate';
import { SyncReminder } from './SyncReminder';

/**
 * Dashboard "Do next" panel (the owner's page suggestions DB3, DB7, DB9, DB10; 2026-11-23): the live Chaos season, what to do next with the numbers the app
 * already has (Discard and Enhance counts from the Fragment Analysis, characters below their recommended build) and quick actions. Display and links only:
 * it changes no score, grade or saved data.
 */
export function DashboardNext() {
  const needsAdmin = useNeedsAdmin();
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const go = useUi((s) => s.go);
  const watching = useUpgradeWatch((s) => s.status === 'running' || s.status === 'waiting-window');
  const inv = account.inventory;
  const statView = useStatView();
  const counts = useMemo(() => {
    if (!inv.length) return null;
    const assessed = assessInventory(gd, account);
    // Worn pieces are never discards; this keeps the number to Storage pieces, like the Assessment page's default.
    return verdictCounts(new Map(inv.filter((f) => !f.equippedBy).map((f) => [f.id, assessed.get(f.id)!] as const).filter(([, a]) => !!a)));
  }, [gd, account, inv]);
  const below = useMemo(() => {
    let n = 0;
    for (const s of accountBuildRanks(gd, account, statView).values()) if (s.percent < 100) n++;
    return n;
  }, [gd, account, statView]);

  const items: { id: string; icon: ReactNode; title: string; sub: string; onClick(): void }[] = [];
  if (counts && counts.discard > 0) {
    items.push({ id: 'discard', icon: <Trash2 size={15} />, title: `${counts.discard.toLocaleString()} pieces to discard`, sub: 'No good fit was found. Review before marking them in the game.', onClick: () => go('assessment') });
  }
  if (counts && counts.enhance > 0) {
    items.push({ id: 'enhance', icon: <TrendingUp size={15} />, title: `${counts.enhance.toLocaleString()} pieces worth upgrading`, sub: 'Good candidates for a higher grade. The Keep upgrading? helper checks each upgrade.', onClick: () => go('assessment') });
  }
  // DB10 (Spare tile): Spare pieces are never marked; they are what can go first when storage gets full.
  if (counts && counts.spare > 0) {
    items.push({ id: 'spare', icon: <Archive size={15} />, title: `${counts.spare.toLocaleString()} spare pieces`, sub: 'Not needed now; these can go first if storage gets full', onClick: () => go('assessment') });
  }
  if (below > 0) {
    items.push({ id: 'below', icon: <Wand2 size={15} />, title: `${below} ${below === 1 ? 'character is' : 'characters are'} below the recommended build`, sub: 'Open the Optimizer for the next best pieces', onClick: () => go('optimizer') });
  }

  return (
    <div className="card czn-card dash-next-card" style={{ marginTop: 16 }} data-testid="dash-next">
      <div className="card-head czn-card-head">
        <h2>Do next</h2>
        <span className="small muted" style={{ marginLeft: 'auto' }} data-testid="dash-season" title="The newest Chaos world in the game data">
          Newest Chaos: {newestChaosName()}
        </span>
      </div>
      <SyncReminder compact />
      {items.length > 0 ? (
        <div className="grid dash-next-tiles" style={{ gap: 10 }}>
          {items.map((it) => (
            <button key={it.id} className="btn" style={{ justifyContent: 'flex-start', textAlign: 'left', height: 'auto', padding: '10px 12px', whiteSpace: 'normal' }} onClick={it.onClick} data-testid={`dash-next-${it.id}`}>
              <span className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                {it.icon}
                <span className="stack tight">
                  <b>{it.title}</b>
                  <span className="small muted">{it.sub}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="small muted">Nothing urgent: no discards or upgrade candidates, and every geared character meets its recommended build.</div>
      )}
      <div className="row wrap dash-next-quick" style={{ gap: 8, marginTop: 10 }} data-testid="dash-quick">
        <button className="btn sm" onClick={() => go('import')} data-testid="dash-quick-sync">
          <FileInput size={13} /> Sync from game
        </button>
        <button className="btn sm" disabled={needsAdmin} title={needsAdmin ? ADMIN_TIP : undefined} onClick={() => go('assessment')} data-testid="dash-quick-mark">
          <Trash2 size={13} /> Mark in game
        </button>
        <button className="btn sm" onClick={() => go('assessment')} data-testid="dash-quick-watch" title="Keep upgrading? watches the game while you enhance a fragment and says whether to keep going. Opens the Fragment Analysis, where it starts">
          <Eye size={13} /> Keep upgrading? helper <span className={`badge ${watching ? 'ok' : ''}`}>{watching ? 'on' : 'off'}</span>
        </button>
        <RestartAdminButton testId="dash-quick-admin" />
      </div>
    </div>
  );
}
