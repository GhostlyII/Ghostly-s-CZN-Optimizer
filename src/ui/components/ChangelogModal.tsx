import { Fragment, useState, type ReactNode } from 'react';
import { CHANGELOG, compareVersions, displayVersion, isBetaVersion, isStableEntry, useChangelog } from '../changelog';
import { currentChannel } from '../updates';
import { Modal } from './common';
import { SectionTabs } from './SectionTabs';

/** **bold** spans in a changelog line. */
function rich(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : <Fragment key={i}>{part}</Fragment>,
  );
}

export function ChangelogModal() {
  const { open, entries, close, show } = useChangelog();
  const [tab, setTab] = useState<'stable' | 'beta'>(isBetaVersion(__APP_VERSION__) ? 'beta' : 'stable');
  if (!open) return null;
  // The Beta changes tab exists only on the Beta channel (a beta build starts there).
  const betaTab = currentChannel() === 'beta';
  const shownTab = betaTab ? tab : 'stable';
  // Entries for versions after this one (a release made from older notes) are never shown.
  const all = CHANGELOG.filter((e) => compareVersions(e.version, __APP_VERSION__) <= 0 && (betaTab || isStableEntry(e)));
  const list = entries ?? all.filter((e) => (shownTab === 'beta') === !isStableEntry(e));
  const partial = entries !== null && entries.length < all.length;
  const body = (
    <div className="stack" style={{ maxHeight: '60vh', overflow: 'auto' }}>
      {list.length === 0 && <p className="muted">No changelog entries.</p>}
      {list.map((e) => (
        <section key={e.version} className="stack tight">
          <h3 style={{ margin: 0 }}>
            {isBetaVersion(e.version) ? displayVersion(e.version) : e.version} {e.date && <span className="small muted">· {e.date}</span>}
          </h3>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {e.items.map((item, i) => (
              <li key={i} className="small" style={{ marginBottom: 4 }}>
                {rich(item)}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
  return (
    <Modal
      title={entries ? `What's new in ${displayVersion(__APP_VERSION__)}` : 'Changelog'}
      onClose={close}
      testId="changelog"
      footer={
        <>
          {partial && (
            <button className="btn" onClick={() => show(null)} data-testid="changelog-all">
              Show all versions
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn primary" onClick={close} autoFocus>
            Close
          </button>
        </>
      }
    >
      {!entries && betaTab ? (
        // Same tab style as the rest of the app (Gear › Inventory, Character, Game data).
        <SectionTabs<'stable' | 'beta'>
          label="Changelog"
          value={shownTab}
          onChange={setTab}
          testId="changelog-tabs"
          options={[
            { value: 'stable', label: 'Stable', testId: 'changelog-tab-stable' },
            { value: 'beta', label: 'Beta changes', testId: 'changelog-tab-beta' },
          ]}
        >
          {body}
        </SectionTabs>
      ) : (
        body
      )}
    </Modal>
  );
}
