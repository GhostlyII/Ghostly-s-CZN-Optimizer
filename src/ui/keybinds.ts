import { useSyncExternalStore } from 'react';
import { readPref, writePref } from './pagePrefs';

/**
 * Rebindable keyboard shortcuts (the owner, 2026-11-27). Every shortcut can be rebound except Esc and Ctrl+Z / Ctrl+Y (undo / redo).
 * Bindings are a per-PC display choice (local storage, like the other page prefs): they are never part of the account or a share file.
 * A combo is written "Ctrl+Alt+Shift+Key", the key as the browser names it (letters upper-case, "ArrowLeft", "Delete", "/").
 */

export interface KeyAction {
  id: string;
  label: string;
  group: 'Everywhere' | 'Go to a page' | 'Inventory' | 'Optimizer';
  def: string;
}

/** The page keys are the sidebar's (Alt + the key); App.tsx passes them in so the two cannot drift apart. */
const FIXED: KeyAction[] = [
  { id: 'palette', label: 'Quick search: jump to a page or character', group: 'Everywhere', def: 'Ctrl+K' },
  { id: 'save', label: 'Save now (also automatic)', group: 'Everywhere', def: 'Ctrl+S' },
  { id: 'zoomIn', label: 'Zoom in', group: 'Everywhere', def: 'Ctrl+=' },
  { id: 'zoomOut', label: 'Zoom out', group: 'Everywhere', def: 'Ctrl+-' },
  { id: 'zoomReset', label: 'Reset zoom', group: 'Everywhere', def: 'Ctrl+0' },
  { id: 'back', label: 'Back (previous page)', group: 'Everywhere', def: 'Alt+ArrowLeft' },
  { id: 'forward', label: 'Forward (next page)', group: 'Everywhere', def: 'Alt+ArrowRight' },
  { id: 'invAdd', label: 'Add a fragment', group: 'Inventory', def: 'N' },
  { id: 'invSearch', label: 'Search', group: 'Inventory', def: '/' },
  { id: 'invSelectAll', label: 'Select all shown', group: 'Inventory', def: 'Ctrl+A' },
  { id: 'invDelete', label: 'Delete selected', group: 'Inventory', def: 'Delete' },
  { id: 'optRun', label: 'Run the Optimizer', group: 'Optimizer', def: 'Ctrl+Enter' },
];
const pageActions: KeyAction[] = [];
export function registerPageKeys(pages: { id: string; label: string; key: string }[]) {
  pageActions.length = 0;
  for (const p of pages) pageActions.push({ id: `go:${p.id}`, label: p.label, group: 'Go to a page', def: `Alt+${p.key.length === 1 ? p.key.toUpperCase() : p.key}` });
  emit();
}
export const allActions = (): KeyAction[] => [...FIXED, ...pageActions];

/** Never rebindable, and never usable as a binding. */
export const RESERVED = ['Escape', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z'];

const STORE_KEY = 'czno.keybinds';
let overrides: Record<string, string> = readPref<Record<string, string>>(STORE_KEY, {}, (v): v is Record<string, string> => !!v && typeof v === 'object' && !Array.isArray(v));
const listeners = new Set<() => void>();
let version = 0;
function emit() {
  version++;
  listeners.forEach((l) => l());
}

export function eventCombo(e: KeyboardEvent): string | null {
  let key = e.key;
  if (!key || ['Control', 'Alt', 'Shift', 'Meta', 'Dead', 'Unidentified'].includes(key)) return null;
  if (key === '+') key = '=';
  const named = key.length > 1;
  const letter = key.length === 1 && key.toLowerCase() !== key.toUpperCase();
  if (letter) key = key.toUpperCase();
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  // Shift only counts for letters and named keys; for symbols (+, ?, /) it is part of the character itself.
  if (e.shiftKey && (letter || named)) parts.push('Shift');
  parts.push(key === ' ' ? 'Space' : key);
  return parts.join('+');
}

export function comboOf(id: string): string {
  const a = allActions().find((x) => x.id === id);
  return overrides[id] ?? a?.def ?? '';
}
export const isChanged = (id: string) => id in overrides && overrides[id] !== allActions().find((x) => x.id === id)?.def;
export const matches = (e: KeyboardEvent, id: string): boolean => !e.repeat && eventCombo(e) === comboOf(id);
/** Which page action (if any) this key press is bound to. */
export const pageForEvent = (e: KeyboardEvent): string | null => {
  if (e.repeat) return null;
  const c = eventCombo(e);
  if (!c) return null;
  const a = pageActions.find((x) => comboOf(x.id) === c);
  return a ? a.id.slice(3) : null;
};

export type BindResult = { ok: true } | { ok: false; message: string };
export function setCombo(id: string, combo: string): BindResult {
  if (RESERVED.includes(combo)) return { ok: false, message: `${combo} is reserved (Esc and undo / redo cannot be rebound or reused).` };
  const globalAction = ['palette', 'save', 'zoomIn', 'zoomOut', 'zoomReset', 'back', 'forward'].includes(id) || id.startsWith('go:');
  if (globalAction && !/^(Ctrl|Alt)\+/.test(combo)) return { ok: false, message: `${combo} would also fire while you type. Use Ctrl or Alt with it.` };
  const clash = allActions().find((a) => a.id !== id && comboOf(a.id) === combo);
  if (clash) return { ok: false, message: `${combo} is already used for "${clash.group === 'Go to a page' ? 'Go to ' : ''}${clash.label}". Change that one first.` };
  const def = allActions().find((a) => a.id === id)?.def;
  if (combo === def) delete overrides[id];
  else overrides = { ...overrides, [id]: combo };
  writePref(STORE_KEY, overrides);
  emit();
  return { ok: true };
}
export function resetCombo(id: string) {
  const { [id]: _drop, ...rest } = overrides;
  overrides = rest;
  writePref(STORE_KEY, overrides);
  emit();
}
export function resetAllCombos() {
  overrides = {};
  writePref(STORE_KEY, overrides);
  emit();
}

export function useKeybinds(): number {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => version);
}

/** The text a key combo shows in the Shortcuts list. */
export const prettyCombo = (c: string) => c.replace('ArrowLeft', '←').replace('ArrowRight', '→');
