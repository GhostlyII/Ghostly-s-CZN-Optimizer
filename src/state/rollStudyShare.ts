import { create } from 'zustand';
import type { RollStudyRow } from '../domain/rollStudy';

/** The roll features are not part of this copy: everything here is an inert placeholder. */
export const QUEUE_MAX = 200;
export const BATCH_MAX = 25;
export type RollSender = (body: string) => Promise<string>;
export type QueuedRow = RollStudyRow & { qid: string };
export interface RollShareState {
  available: boolean;
  on: boolean;
  waiting: number;
  lastSent: string | null;
  failed: boolean;
}
export const useRollShare = create<RollShareState>(() => ({ available: false, on: false, waiting: 0, lastSent: null, failed: false }));
export function rollStudyAvailable(): boolean {
  return false;
}
export function rollShareOn(): boolean {
  return false;
}
export function loadQueue(): QueuedRow[] {
  return [];
}
export function setRollShareDeps(_deps: { send?: RollSender; available?: boolean; now?: () => Date; reset?: boolean }): void {}
export async function initRollStudyAvailability(): Promise<boolean> {
  return false;
}
export function setRollShare(_on: boolean): void {}
export function queueRollRow(_row: RollStudyRow): void {}
export async function flushRollShare(): Promise<void> {}
export function startRollShare(): void {}
