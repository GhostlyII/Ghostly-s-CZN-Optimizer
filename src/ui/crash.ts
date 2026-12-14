/**
 * Crash reports (the owner, 2026-11-16): when a page or the whole window fails to draw, write a dated report
 * beside the app with what happened, where, the steps just before it and how to recreate it.
 *
 * The step trail keeps only page changes, the names of buttons pressed, keyboard shortcuts and error
 * messages: never typed text, inventory values or account data.
 */
import { useApp } from '../state/store';
import { useEquipScan } from '../state/equipScan';
import { useMarkPass } from '../state/markPass';
import { useScan } from '../state/scan';
import { useUi } from '../state/ui';

export interface Step {
  at: number;
  text: string;
}

const MAX_STEPS = 25;
const steps: Step[] = [];
let installed = false;

const PAGE_NAMES: Record<string, string> = {
  dashboard: 'Dashboard', characters: 'Characters', character: 'Character', partners: 'Partners', inventory: 'Inventory',
  assessment: 'Fragment Analysis', optimizer: 'Optimizer', compare: 'Compare builds', account: 'Teams', import: 'Import / Export',
  scan: 'Game Reader', data: 'Game data', profiles: 'Profiles', settings: 'Settings',
};

export function pageName(page: string): string {
  return PAGE_NAMES[page] ?? page;
}

function characterName(id: string | null | undefined): string | null {
  if (!id) return null;
  return useApp.getState().gd.characters.find((c) => c.id === id)?.name ?? id;
}

/** Adds a step to the trail (newest last). */
export function addStep(text: string): void {
  steps.push({ at: Date.now(), text: text.slice(0, 160) });
  if (steps.length > MAX_STEPS) steps.splice(0, steps.length - MAX_STEPS);
}

export function recentSteps(): Step[] {
  return [...steps];
}

/**
 * What the game helpers last told the player (the owner, 2026-11-20): their status messages ("Reading Olga…", "You touched the
 * mouse or keyboard. Waiting until you let go…", why a run paused), kept apart from the click trail so a busy helper
 * does not push the player's own steps out. Only the helpers' own sentences: no screen contents, no stat values.
 */
const MAX_HELPER_STEPS = 12;
const helperSteps: Step[] = [];
let helperTrailInstalled = false;

export function addHelperStep(text: string): void {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!clean || helperSteps.at(-1)?.text === clean) return;
  helperSteps.push({ at: Date.now(), text: clean });
  if (helperSteps.length > MAX_HELPER_STEPS) helperSteps.splice(0, helperSteps.length - MAX_HELPER_STEPS);
}

export function recentHelperSteps(): Step[] {
  return [...helperSteps];
}

/** Starts recording the helpers' status messages (once per window). */
export function installHelperTrail(): void {
  if (helperTrailInstalled) return;
  helperTrailInstalled = true;
  const watch = (label: string, subscribe: (listener: (s: { message: string; status: string }, prev: { message: string; status: string }) => void) => unknown) =>
    subscribe((s, prev) => {
      if (s.message && (s.message !== prev.message || s.status !== prev.status)) addHelperStep(`${label} (${s.status}): ${s.message}`);
    });
  watch('Game Reader', useScan.subscribe);
  watch('Checker / Equip for me', useEquipScan.subscribe);
  watch('Mark in game', useMarkPass.subscribe);
}

/** The visible name of a pressed control, without values typed into fields. */
function controlLabel(el: HTMLElement): string | null {
  const control = el.closest<HTMLElement>('button, a, [role="button"], [role="tab"], summary, label');
  if (!control) return null;
  const raw = control.getAttribute('aria-label') || control.textContent?.trim() || control.getAttribute('title') || control.dataset.testid || '';
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!text) return null;
  const kind = control.getAttribute('role') === 'tab' ? 'tab' : control.tagName === 'A' ? 'link' : control.tagName === 'LABEL' ? 'option' : 'button';
  return `Pressed ${kind} "${text}"`;
}

/** Starts recording the step trail (once per window). */
export function installStepTrail(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  installHelperTrail();
  const ui = useUi.getState();
  addStep(`App opened on ${pageName(ui.page)}`);
  useUi.subscribe((s, prev) => {
    if (s.page !== prev.page || s.characterId !== prev.characterId) {
      const who = characterName(s.characterId);
      addStep(`Opened ${pageName(s.page)}${who && (s.page === 'character' || s.page === 'optimizer') ? ` (${who})` : ''}`);
    }
    const last = s.toasts.at(-1);
    if (last && last !== prev.toasts.at(-1) && last.kind === 'error') addStep(`Error message shown: "${last.text.slice(0, 100)}"`);
  });
  window.addEventListener('click', (e) => {
    const label = e.target instanceof HTMLElement ? controlLabel(e.target) : null;
    if (label) addStep(label);
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.altKey || e.metaKey) || ['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
    addStep(`Shortcut ${[e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean).join('+')}+${e.key.length === 1 ? e.key.toUpperCase() : e.key}`);
  }, true);
}

/** The first app source frame of a stack ("OptimizerPage (src/ui/pages/OptimizerPage.tsx:120)"). */
function firstAppFrame(stack: string | undefined): string | null {
  for (const line of (stack ?? '').split('\n').slice(1)) {
    const m = /at (?:(\S+) )?\(?(?:.*?\/)?(src\/[^):]+|assets\/[^):]+)(?::(\d+))?/.exec(line.trim());
    if (m) return `${m[1] ?? 'code'} (${m[2]}${m[3] ? `:${m[3]}` : ''})`;
  }
  return null;
}

/** Component names from React's component stack, innermost first ("OptimizerPage > Page > main"). */
function componentPath(componentStack: string | undefined): string[] {
  return (componentStack ?? '')
    .split('\n')
    .map((l) => /^\s*at (\S+)/.exec(l)?.[1])
    .filter((n): n is string => !!n && /^[A-Z]/.test(n))
    .slice(0, 8);
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function indent(text: string, by = '  '): string {
  return text.split('\n').map((l) => by + l).join('\n');
}

export interface CrashInput {
  error: unknown;
  componentStack?: string;
  /** 'page' = one page failed, the rest of the app kept working; 'app' = the whole window failed; 'action' = something the user did (or a background task) failed while the page kept drawing. */
  area: 'page' | 'app' | 'action';
  now?: number;
}

/** The report body (the native side adds the dated header with the app and PC details). */
export function formatCrashReport(input: CrashInput): string {
  const err = input.error instanceof Error ? input.error : new Error(typeof input.error === 'string' ? input.error : JSON.stringify(input.error));
  const ui = useUi.getState();
  const app = useApp.getState();
  const page = pageName(ui.page);
  const who = characterName(ui.characterId);
  const components = componentPath(input.componentStack);
  const frame = firstAppFrame(err.stack);
  const trail = recentSteps();
  const settings = app.account.settings;

  const out: string[] = [];
  out.push('WHAT HAPPENED');
  out.push(input.area === 'page'
    ? `  The ${page} page stopped drawing and was replaced by a "This page stopped working" message. The rest of the app kept working.`
    : input.area === 'action'
      ? `  Something failed while you were using the ${page} page (a button or a background task), but the page kept working. Whatever you pressed may not have finished.`
      : '  The whole window stopped drawing and was replaced by a "The app hit an error" screen.');
  out.push(`  Error: ${err.name}: ${err.message}`);
  out.push('');
  out.push('WHERE');
  out.push(`  Page: ${page}${who ? ` | Character: ${who}` : ''}`);
  if (components.length) out.push(`  Part of the screen: ${components.join(' > ')}`);
  if (frame) out.push(`  First app code line: ${frame}`);
  out.push(`  Game version ${app.gd.meta.dataVersion}${app.gd.override.active ? ' + override' : ''} | ${app.account.inventory.length} fragments | theme ${settings.theme}, zoom ${Math.round((settings.zoom ?? 1) * 100)}%`);
  out.push(`  Window ${window.innerWidth}x${window.innerHeight}, screen ${window.screen.width}x${window.screen.height}`);
  out.push('');
  out.push('STEPS JUST BEFORE THE CRASH (oldest first)');
  if (!trail.length) out.push('  (none recorded)');
  trail.forEach((s, i) => out.push(`  ${String(i + 1).padStart(2)}. ${clock(s.at)}  ${s.text}`));
  out.push(`  --> ${clock(input.now ?? Date.now())}  CRASH on ${page}`);
  const helper = recentHelperSteps();
  if (helper.length) {
    out.push('');
    out.push('GAME HELPER MESSAGES (what the helpers last said, oldest first)');
    helper.forEach((s, i) => out.push(`  ${String(i + 1).padStart(2)}. ${clock(s.at)}  ${s.text}`));
  }
  out.push('');
  out.push('HOW TO RECREATE');
  const recent = trail.slice(-6).filter((s) => !s.text.startsWith('App opened'));
  out.push(`  1. Start the app and open ${page}${who ? ` for ${who}` : ''}.`);
  recent.forEach((s, i) => out.push(`  ${i + 2}. ${s.text}.`));
  out.push(`  ${recent.length + 2}. Check whether the same error appears.`);
  out.push('  If it does not, the cause may depend on your data on that page: note what was shown there.');
  out.push('');
  out.push('TECHNICAL DETAILS');
  out.push('  Error stack:');
  out.push(indent(err.stack ?? '(no stack)', '    '));
  if (input.componentStack) {
    out.push('  Component stack:');
    out.push(indent(input.componentStack.trim(), '    '));
  }
  if (err.cause) out.push(`  Caused by: ${err.cause instanceof Error ? `${err.cause.name}: ${err.cause.message}` : String(err.cause)}`);
  return out.join('\n');
}

/**
 * Test builds only: Quick search "Test the crash guard" makes the open page fail once, so the guard and
 * the report beside the app can be checked in the real exe. The guard disarms it after catching.
 */
let crashTestArmed = false;
const crashTestListeners = new Set<() => void>();
export function armCrashTest(): void {
  crashTestArmed = true;
  crashTestListeners.forEach((l) => l());
}
export function disarmCrashTest(): void {
  crashTestArmed = false;
}
export function crashTestIsArmed(): boolean {
  return crashTestArmed;
}
export function onCrashTest(listener: () => void): () => void {
  crashTestListeners.add(listener);
  return () => crashTestListeners.delete(listener);
}

const written = new Set<string>();
let reportsThisRun = 0;

/**
 * Saves pending changes, then writes the report beside the app (desktop only). The same error is
 * reported once per run, and at most 10 reports per run, so a repeating error cannot flood the folder.
 */
export async function reportCrash(input: CrashInput): Promise<{ name: string } | { error: string } | null> {
  const err = input.error instanceof Error ? input.error : new Error(String(input.error));
  addStep(`Crash: ${err.message.slice(0, 100)}`);
  void useApp.getState().flush().catch(() => undefined);
  // The same message from the same code line is reported once, whichever way it surfaced (drawing or action).
  const key = `${err.message}|${firstAppFrame(err.stack) ?? ''}`;
  if (written.has(key) || reportsThisRun >= 10) return null;
  written.add(key);
  reportsThisRun++;
  const api = window.czno?.app;
  if (!api?.crashReport) return null;
  try {
    const result = await api.crashReport(formatCrashReport(input));
    return result.ok ? { name: result.name } : { error: result.error };
  } catch (error) {
    return { error: String(error) };
  }
}

/** Messages that are noise, not failures of this app (browser layout notices, cancelled work, other scripts). */
const IGNORED_FAILURES = [/ResizeObserver loop/i, /^Script error\.?$/i, /AbortError/i, /The user aborted a request/i, /operation was aborted/i];

export function isIgnoredFailure(reason: unknown): boolean {
  const text = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason ?? '');
  return !text || IGNORED_FAILURES.some((r) => r.test(text));
}

/**
 * A failed action (an unhandled error or rejected promise outside drawing; the owner, 2026-11-20): the same dated
 * report as a crash, then one toast naming the file so the person knows it was recorded. Repeats are not
 * reported again (see reportCrash).
 */
export async function reportFailedAction(reason: unknown): Promise<void> {
  if (isIgnoredFailure(reason)) return;
  const result = await reportCrash({ error: reason, area: 'action' });
  if (result && 'name' in result) {
    useUi.getState().toast(`Something went wrong and was recorded in ${result.name}. Open Settings > Where your data is > Open crash reports if you want to share it.`, 'warning', 'action-failed');
  }
}
