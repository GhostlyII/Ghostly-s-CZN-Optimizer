import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles/app.css';
import { installTauriBridge, takeRestartResume } from './tauri/bridge';
import { useUi } from './state/ui';
import { CrashGuard } from './ui/components/CrashGuard';
import { installStepTrail } from './ui/crash';

// The "Keep upgrading?" overlay window shows one small panel (src/ui/overlay); no app, no start-up screen.
const overlay = new URLSearchParams(location.search).get('overlay') === '1';
const overlayLines = new URLSearchParams(location.search).get('overlayLines') === '1';
const tauri = overlay || overlayLines ? false : installTauriBridge();

async function start() {
  if (overlayLines) {
    document.getElementById('boot')?.remove();
    document.documentElement.classList.add('overlay-lines-window');
    const { OverlayLinesPage } = await import('./ui/overlay/OverlayLinesPage');
    createRoot(document.getElementById('root')!).render(<CrashGuard area="app"><OverlayLinesPage /></CrashGuard>);
    return;
  }
  if (overlay) {
    document.getElementById('boot')?.remove();
    document.documentElement.classList.add('overlay-window');
    const { OverlayPage } = await import('./ui/overlay/OverlayPage');
    createRoot(document.getElementById('root')!).render(<CrashGuard area="app"><OverlayPage /></CrashGuard>);
    return;
  }
  // After "Restart as administrator": put the saved progress back before the app's stores load it, then
  // reopen the same page (Equip in game reopens itself from that progress).
  const resume = tauri && new URLSearchParams(location.search).get('restart') === '1' ? await takeRestartResume() : null;
  const { App } = await import('./ui/App');
  if (resume?.page) useUi.setState({ page: resume.page, characterId: resume.characterId });

  // Start-up progress (public/boot.js): the app's code has loaded.
  window.__boot?.to(45, 'Loading the app…');

  // Last optimizer run per character, kept per account profile (browser storage; item 9).
  const { initLastRuns } = await import('./state/results');
  const profiles = window.czno?.profiles;
  if (profiles) void profiles.list().then((l) => initLastRuns(l.active)).catch(() => initLastRuns('default'));
  else initLastRuns('default');

  // Crash guard: a page error stays on that page (App.tsx); anything else shows a reload screen, not a blank window.
  installStepTrail();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <CrashGuard area="app">
        <App />
      </CrashGuard>
    </StrictMode>,
  );

  if (tauri && new URLSearchParams(location.search).get('tauri-spike') === '1') {
    void import('./tauri/feasibility').then(m => m.runTauriFeasibility());
  }
}
void start();
