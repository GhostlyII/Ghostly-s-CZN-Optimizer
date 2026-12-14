// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
const code = readFileSync('public/boot.js', 'utf8');
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ''; delete window.__boot; });
function boot(reduced: boolean) {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="boot"><div id="boot-term"></div><i id="boot-fill"></i><span id="boot-pct"></span><span id="boot-label"></span></div>';
  let frame: FrameRequestCallback | null = null;
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  window.eval(code);
  return (now: number) => { const callback = frame; frame = null; callback?.(now); };
}
describe('startup presentation', () => {
  it('waits for actual completion even on a slow computer', () => {
    const tick = boot(false);
    for (let t = 0; t < 20000; t += 100) tick(t);
    expect(document.getElementById('boot')).not.toHaveClass('boot-out');
    window.__boot!.to(45); window.__boot!.to(70); window.__boot!.done();
    for (let t = 20000; t < 40000; t += 100) tick(t);
    expect(document.getElementById('boot')).toHaveClass('boot-out');
    expect(document.body).not.toHaveTextContent('search workers');
  });
  it('reduced motion keeps the minimum splash time but prints whole lines without typewriter animation', () => {
    const tick = boot(true);
    window.__boot!.to(45); window.__boot!.to(70); window.__boot!.done();
    tick(0);
    expect(document.getElementById('boot-term')).toHaveTextContent('boot sequence ......... start');
    for (let t = 16; t < 1000; t += 16) tick(t);
    expect(document.getElementById('boot')).not.toHaveClass('boot-out');
    tick(1200);
    expect(document.getElementById('boot')).toHaveClass('boot-out');
  });
  it('finishes with an attention message rather than a success claim after a load error', () => {
    const tick = boot(true);
    window.__boot!.to(45); window.__boot!.to(70); window.__boot!.done('The app needs your attention');
    for (let t = 0; t < 2000; t += 100) tick(t);
    expect(document.getElementById('boot-term')).toHaveTextContent('The app needs your attention');
    expect(document.getElementById('boot-term')).not.toHaveTextContent('saved data loaded');
    expect(document.getElementById('boot')).toHaveClass('boot-out');
  });
});
