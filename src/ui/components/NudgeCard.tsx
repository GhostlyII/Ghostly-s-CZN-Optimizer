import { Coffee, Sparkles, X } from 'lucide-react';
import { useChangelog } from '../changelog';
import { KOFI_URL, openLink } from '../links';
import { answerKofi, useNudge, welcomeOff } from '../nudges';
import { useTour } from '../tour';

/** The welcome-back and Ko-fi corner cards (5.0.135; rules in ui/nudges.ts). A small card, not a dialog: the page stays usable. */
export function NudgeCard() {
  const current = useNudge((s) => s.current);
  const close = useNudge((s) => s.close);
  if (!current) return null;
  if (current === 'welcome') {
    return (
      <div className="nudge-card card" role="status" aria-live="polite" data-testid="nudge-welcome">
        <div className="row" style={{ gap: 8 }}>
          <Sparkles size={16} style={{ color: 'var(--accent)' }} />
          <b>Welcome back!</b>
          <button className="btn ghost sm icon" style={{ marginLeft: 'auto' }} onClick={close} aria-label="Dismiss" data-testid="nudge-close">
            <X size={13} />
          </button>
        </div>
        <span className="small muted">It's been a while. Look over the recent changes, or take a quick refresher of the tutorial.</span>
        <div className="row wrap" style={{ gap: 6 }}>
          <button className="btn sm primary" onClick={() => { close(); useChangelog.getState().show(); }} data-testid="nudge-whats-new">Recent changes</button>
          <button className="btn sm" onClick={() => { close(); useTour.getState().start(); }} data-testid="nudge-replay">Replay tutorial</button>
          <button className="btn ghost sm" onClick={close} data-testid="nudge-dismiss">Dismiss</button>
          <button className="btn ghost sm" onClick={welcomeOff} data-testid="nudge-welcome-off">Don't ask again</button>
        </div>
      </div>
    );
  }
  return (
    <div className="nudge-card card" role="status" aria-live="polite" data-testid="nudge-kofi">
      <div className="row" style={{ gap: 8 }}>
        <Coffee size={16} style={{ color: 'var(--accent)' }} />
        <b>Enjoying the optimizer?</b>
        <button className="btn ghost sm icon" style={{ marginLeft: 'auto' }} onClick={() => answerKofi('later')} aria-label="Maybe later" data-testid="nudge-close">
          <X size={13} />
        </button>
      </div>
      <span className="small muted">It's free and always will be. If it's helped your builds, a Ko-fi tip supports development. Totally optional.</span>
      <div className="row wrap" style={{ gap: 6 }}>
        <button className="btn sm primary" onClick={() => { answerKofi('kofi'); openLink(KOFI_URL); }} data-testid="nudge-kofi-open"><Coffee size={13} /> Support on Ko-fi</button>
        <button className="btn sm" onClick={() => answerKofi('later')} data-testid="nudge-later">Maybe later</button>
        <button className="btn ghost sm" onClick={() => answerKofi('never')} data-testid="nudge-never">Don't show again</button>
      </div>
    </div>
  );
}
