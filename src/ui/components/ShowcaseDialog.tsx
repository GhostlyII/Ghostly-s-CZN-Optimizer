import { preCombatRelics } from '../../domain/relics/saveData';
import { relicData, RELIC_SLOTS } from '../../domain/relics/relics';
import { enabledConstraints } from '../../domain/optimizer/prepare';
import { useStatView } from '../statView';
import { Crop, Download } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buildRank, statValueModel } from '../../domain/calc/buildRank';
import { partnerCardStats, partnerPassiveText, resolvePartner } from '../../domain/calc/partners';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { fmtScore } from '../format';
import { useActiveProfile, useBuild, useCharState, useOptimizerConfig } from '../hooks';
import { renderShowcase, SHOWCASE_ART, SHOWCASE_ART_LABEL, type ShowcaseArt, type ShowcaseFraming, type ShowcaseInput } from '../showcase';
import { Callout, gameImageUrl, Modal, Seg } from './common';
import { PortraitPicker } from './PortraitPicker';
import { AdjustImageDialog } from './AdjustImageDialog';

function line(s: { atk: number; def: number; hp: number; atkPct: number; defPct: number; hpPct: number; critRate: number; critDmg: number }): string {
  const p: string[] = [];
  if (s.atk) p.push(`ATK +${s.atk}`);
  if (s.def) p.push(`DEF +${s.def}`);
  if (s.hp) p.push(`HP +${s.hp}`);
  if (s.atkPct) p.push(`ATK +${s.atkPct}%`);
  if (s.defPct) p.push(`DEF +${s.defPct}%`);
  if (s.hpPct) p.push(`HP +${s.hpPct}%`);
  if (s.critRate) p.push(`Crit +${s.critRate}%`);
  if (s.critDmg) p.push(`Crit DMG +${s.critDmg}%`);
  return p.join(' · ') || 'No stat bonuses';
}

/**
 * The showcase PNG (data URL) of a character's current build, re-rendered when anything shown changes.
 * `draft` previews a framing that is not saved yet (Adjust image).
 */
export function useShowcaseImage(characterId: string, theme: 'dark' | 'light', artMode: ShowcaseArt, draft?: ShowcaseFraming | null, showEgoOverride?: boolean, showRelicsOverride?: boolean): { url: string | null; error: string | null; current: boolean } {
  const gd = useApp((s) => s.gd);
  const ch = gd.characterById[characterId];
  const account = useApp((s) => s.account);
  const userPortrait = useApp((s) => s.portraits[characterId]);
  const saved = useApp((s) => s.account.settings.showcaseFraming?.[characterId]);
  const framing = draft ?? saved ?? null;
  const showEgo = showEgoOverride ?? readShowcaseEgo();
  const showRelics = showRelicsOverride ?? readShowcaseRelics();
  const st = useCharState(characterId);
  const build = useBuild(characterId);
  const profile = useActiveProfile(characterId);
  // Each render request is tied to the inputs it was made for: `done.req` names the request whose picture `done.url` is.
  const [done, setDone] = useState<{ req: object; url: string | null; error: string | null } | null>(null);
  const cfg = useOptimizerConfig(characterId);
  const statView = useStatView();
  // The same build rank as on the character page.
  const rank = useMemo(() => {
    if (!build.frags.length) return null;
    const model = statValueModel(gd, build.prepared, cfg.objective, profile);
    const enabled = enabledConstraints(cfg, statView);
    const r = buildRank(gd, build.prepared, cfg.objective, profile, enabled, build.frags, model);
    return { label: r.label, rank: r.rank, percent: r.percent, usefulRolls: r.usefulRolls, standardUsefulRolls: r.standardUsefulRolls, pieceRatings: Object.fromEntries(Object.entries(r.pieceRatings).map(([id, p]) => [id, { label: p.label, rank: p.rank }])) };
  }, [gd, build, cfg, profile, statView]);

  const req = useMemo(() => ({}), [gd, ch, characterId, st, account.partners, userPortrait, build, profile, theme, rank, artMode, framing, showEgo, showRelics]); // eslint-disable-line react-hooks/exhaustive-deps -- a new object for every set of inputs

  useEffect(() => {
    let alive = true;
    const resolved = resolvePartner(gd, st, account.partners);
    const partner: ShowcaseInput['partner'] =
      resolved.mode === 'collection' && resolved.def && resolved.instance
        ? { def: resolved.def, instance: resolved.instance, statLine: line(partnerCardStats(resolved.def, resolved.instance).stats), passive: partnerPassiveText(resolved.def, resolved.instance.limitBreak) }
        : resolved.mode === 'manual'
          ? { manualName: resolved.stats.name, statLine: line(resolved.stats) }
          : null;
    // The same Save Data choice as the rest of the app (picked save, hand-entered relics, else the top-scoring save).
    const relics = showRelics ? preCombatRelics(st).relics.flatMap((r) => {
      const item = relicData.items.find((i) => i.id === r.id);
      return item ? [{ name: item.name, icon: item.icon, star: r.star, slot: item.slot }] : [];
    }).sort((a, b) => RELIC_SLOTS.indexOf(a.slot) - RELIC_SLOTS.indexOf(b.slot)) : [];
    renderShowcase({
      relics,
      gd,
      character: ch,
      // The whole class picture (framed), or a Collapse pose; the close-up, bust or small face only as fallbacks.
      portraitUrl: userPortrait ?? gameImageUrl(artUrl(gd.assets.characters[characterId], artMode)),
      finals: build.stats.finals,
      screen: build.stats.screen,
      level: st.level,
      ego: st.ego,
      showEgo,
      rank,
      equipped: build.equipped,
      activeSets: build.stats.sets.active.map((a) => ({ setId: a.setId, pieces: a.pieces })),
      partner,
      score: { value: fmtScore(build.score, build.unit), unit: build.unit, profile: profile?.name ?? 'no profile' },
      theme,
      artMode,
      userPortrait: !!userPortrait,
      framing,
    })
      .then((u) => alive && setDone({ req, url: u, error: null }))
      .catch((e: Error) => alive && setDone({ req, url: null, error: e.message }));
    return () => {
      alive = false;
    };
  }, [req]); // eslint-disable-line react-hooks/exhaustive-deps -- req changes with every input
  // `current`: the shown picture was made for the inputs on screen now (false while a newer one renders).
  return { url: done?.url ?? null, error: done?.error ?? null, current: done?.req === req };
}

type CharacterArt = { class?: string | null; full?: string | null; wide?: string | null; portrait: string | null; collapse?: string | null; collapse2?: string | null } | undefined;
function artUrl(a: CharacterArt, mode: ShowcaseArt): string | null | undefined {
  const pose = mode === 'collapse' ? a?.collapse : mode === 'collapse2' ? a?.collapse2 : null;
  return pose ?? a?.class ?? a?.full ?? a?.wide ?? a?.portrait;
}

/** The remembered showcase picture choice (this PC). */
export function readShowcaseArt(): ShowcaseArt {
  try {
    const v = localStorage.getItem('czno.showcaseArt');
    return SHOWCASE_ART.includes(v as ShowcaseArt) ? (v as ShowcaseArt) : 'class';
  } catch {
    return 'class';
  }
}
export function writeShowcaseArt(m: ShowcaseArt) {
  try {
    localStorage.setItem('czno.showcaseArt', m);
  } catch {
    /* not remembered */
  }
}
/** The remembered "Show Ego (copies)" choice (this PC); absent = on. */
export function readShowcaseEgo(): boolean {
  try {
    return localStorage.getItem('czno.showcase.showEgo') !== '0';
  } catch {
    return true;
  }
}
export function writeShowcaseEgo(v: boolean) {
  try {
    localStorage.setItem('czno.showcase.showEgo', v ? '1' : '0');
  } catch {
    /* not remembered */
  }
}
export function readShowcaseRelics(): boolean {
  try {
    return localStorage.getItem('czno.showcase.showRelics') !== '0';
  } catch {
    return true;
  }
}
export const SHOWCASE_ART_OPTIONS = SHOWCASE_ART.map((value) => ({ value, label: SHOWCASE_ART_LABEL[value] }));

/** Renders the character's saved build as a PNG, previews it and saves it on request. */
export function ShowcaseDialog({ characterId, onClose }: { characterId: string; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const ch = gd.characterById[characterId];
  const account = useApp((s) => s.account);
  const toast = useUi((s) => s.toast);
  const [theme, setTheme] = useState<'dark' | 'light'>(account.settings.theme === 'dark' ? 'dark' : 'light');
  // Class picture (default) or the standing art; remembered on this PC.
  // Class picture (default), standing art or a Collapse pose; remembered on this PC.
  const [artMode, setArtMode] = useState<ShowcaseArt>(readShowcaseArt);
  const chooseArt = (m: ShowcaseArt) => {
    setArtMode(m);
    writeShowcaseArt(m);
  };
  const [showEgo, setShowEgo] = useState(readShowcaseEgo);
  const [showRelics, setShowRelics] = useState(readShowcaseRelics);
  const { url, error, current } = useShowcaseImage(characterId, theme, artMode, undefined, showEgo, showRelics);
  const [adjusting, setAdjusting] = useState(false);
  if (adjusting) return <AdjustImageDialog characterId={characterId} theme={theme} onClose={() => setAdjusting(false)} />;

  return (
    <Modal
      title={`${ch.name} showcase`}
      onClose={onClose}
      size="wide"
      testId="showcase-dialog"
      footer={
        <div className="showcase-toolbar">
          <Seg
            size="sm"
            value={artMode}
            onChange={chooseArt}
            options={SHOWCASE_ART_OPTIONS}
            testId="showcase-art"
          />
          <button className="btn" onClick={() => setAdjusting(true)} disabled={artMode !== 'class'} title={artMode === 'class' ? 'Move and zoom the class picture' : 'Switch to Class picture to adjust it'} data-testid="showcase-adjust-image">
            <Crop size={14} /> Adjust image
          </button>
          <PortraitPicker characterId={characterId} toolbar label="Customize image" />
          <label className="row" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={showEgo}
              onChange={(e) => {
                setShowEgo(e.target.checked);
                writeShowcaseEgo(e.target.checked);
              }}
              data-testid="showcase-show-ego"
            />
            Show Ego (copies)
          </label>
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={showRelics} data-testid="showcase-show-relics"
              onChange={(e) => {
                setShowRelics(e.target.checked);
                try { localStorage.setItem('czno.showcase.showRelics', e.target.checked ? '1' : '0'); } catch { /* storage unavailable */ }
              }} />
            Show relics
          </label>
          <button className="btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? 'Light version' : 'Dark version'}
          </button>
          <button className="btn" onClick={onClose}>
            Close
          </button>
          <button
            className="btn primary"
            disabled={!url || !current || !window.czno}
            data-testid="showcase-save"
            onClick={async () => {
              if (!url || !current || !window.czno) return;
              const r = await window.czno.files.savePng(`${ch.name} build.png`, url);
              if (r.error) toast(r.error, 'error');
              else if (!r.canceled) toast(`Saved ${r.path}`, 'success');
            }}
          >
            <Download size={14} /> {url && !current ? 'Updating…' : 'Save PNG'}
          </button>
        </div>
      }
    >
      {error && <Callout kind="bad">{error}</Callout>}
      {url ? (
        <div className="showcase-preview">
          <img src={url} alt={`${ch.name} build showcase`} style={{ width: '100%', borderRadius: 8, border: '1px solid var(--border)', display: 'block' }} data-testid="showcase-image" />
        </div>
      ) : (
        !error && <p className="muted">Rendering…</p>
      )}
      <p className="tiny faint" style={{ marginBottom: 0 }}>
        Shows the saved build exactly as equipped now (3200×2000 PNG). Game art belongs to its owners; share for personal, non-commercial use.
      </p>
    </Modal>
  );
}
