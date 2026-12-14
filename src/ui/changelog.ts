/**
 * The changelog (docs/CHANGELOG.md, also shipped with the docs). Shown once after an update and from the
 * sidebar / Settings (the owner, 2026-11-16).
 */
import raw from '../../docs/CHANGELOG.md?raw';
import { create } from 'zustand';

export interface ChangelogEntry {
  version: string;
  date: string;
  items: string[];
}

/** Reads "## 5.0.101 - 2026-11-16" and "## 1.0.0-beta.2612031530 - 2026-12-03" headings and their "- item" lines. */
export function parseChangelog(text: string): ChangelogEntry[] {
  const out: ChangelogEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const head = /^##\s+v?(\d+(?:\.\d+)*(?:-beta\.\d{10})?)\s*(?:[-–]\s*(.+))?$/.exec(line.trim());
    if (head) {
      out.push({ version: head[1], date: head[2]?.trim() ?? '', items: [] });
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(line.trim());
    if (item && out.length) out[out.length - 1].items.push(item[1]);
  }
  return out;
}

/**
 * Version order (semver): 1.0.0-beta.X < 1.0.0 < 1.0.1-beta.Y < 1.0.1. The old 5.x test numbering (before the 1.0
 * scheme, the owner 2026-12-03) sorts below every new-scheme version, so its entries stay as history.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre = ''] = v.split('-', 2);
    const n = core.split('.').map(Number);
    return { n, pre: pre ? pre.split('.') : [], legacy: (n[0] || 0) >= 5 };
  };
  const x = parse(a);
  const y = parse(b);
  if (x.legacy !== y.legacy) return x.legacy ? -1 : 1;
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) {
    const d = (x.n[i] || 0) - (y.n[i] || 0);
    if (d) return d;
  }
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

const BETA = /^(\d+\.\d+\.\d+)-beta\.(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/;
export const isBetaVersion = (version: string): boolean => BETA.test(version);

/** "Beta 1.0.0 (2026-12-03 15:30)" for a beta, "Release 1.0" for a release; the release name is added when given: "... - Dahlia". */
export function displayVersion(version: string, name = ''): string {
  const tail = name ? ` - ${name}` : '';
  const m = BETA.exec(version);
  if (m) return `Beta ${m[1]} (20${m[2]}-${m[3]}-${m[4]} ${m[5]}:${m[6]})${tail}`;
  return `Release ${version.replace(/\.0$/, '')}${tail}`;
}

/** A short form for tight places such as a badge or a button: "1.0.1 beta" or "1.0.1". */
export function shortVersion(version: string): string {
  const m = BETA.exec(version);
  return m ? `${m[1]} beta` : version;
}

export const CHANGELOG = parseChangelog(raw);

/** A stable entry has no prerelease part (the old 5.0.x entries count as stable history); betas are "X.Y.Z-beta.<stamp>". */
export const isStableEntry = (e: ChangelogEntry): boolean => !e.version.includes('-');

/**
 * Entries newer than `seen` up to `current`; without `seen`, only the newest entry up to `current`. On the Stable
 * channel only stable entries count (a beta never triggers What's new); on Beta everything counts.
 */
export function entriesSince(seen: string | null, current: string, all: ChangelogEntry[] = CHANGELOG, channel: 'stable' | 'beta' = 'beta'): ChangelogEntry[] {
  const upTo = all.filter((e) => compareVersions(e.version, current) <= 0 && (channel === 'beta' || isStableEntry(e)));
  if (!seen) return upTo.slice(0, 1);
  return upTo.filter((e) => compareVersions(e.version, seen) > 0);
}

const SEEN_KEY = 'czno.changelog.seen';

export function readSeenVersion(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function writeSeenVersion(version: string): void {
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {
    /* shown again next start */
  }
}

/**
 * What to show at start-up: the entries since the last version this copy ran. A first-ever start (no
 * disclaimer seen before either) shows nothing; an existing user updating from a version before the
 * changelog existed sees the newest entry.
 */
export function startupEntries(current: string, existingUser: boolean, channel: 'stable' | 'beta' = 'beta'): ChangelogEntry[] {
  const seen = readSeenVersion();
  if (seen === current) return [];
  if (!seen && !existingUser) return [];
  return entriesSince(seen, current, CHANGELOG, channel);
}

interface ChangelogUi {
  open: boolean;
  /** null = every entry. */
  entries: ChangelogEntry[] | null;
  show(entries?: ChangelogEntry[] | null): void;
  close(): void;
}

export const useChangelog = create<ChangelogUi>((set) => ({
  open: false,
  entries: null,
  show: (entries = null) => set({ open: true, entries }),
  close: () => set({ open: false, entries: null }),
}));
