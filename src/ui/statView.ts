import { useSyncExternalStore } from 'react';
import type { StatLayer } from '../domain/optimizer/prepare';

/**
 * 5.0.141: the Optimizer's stat view ("Before combat" / "In combat"): which stats the result columns show and which layer the player's own stat goals read.
 * Session only: it is never saved, and every launch starts on In combat (a module-level value lives until the app is closed).
 */
let view: StatLayer = 'combat';
const subs = new Set<() => void>();

export const getStatView = (): StatLayer => view;
export function setStatView(v: StatLayer): void {
  if (v === view) return;
  view = v;
  subs.forEach((f) => f());
}
export const useStatView = (): StatLayer => useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, getStatView);
