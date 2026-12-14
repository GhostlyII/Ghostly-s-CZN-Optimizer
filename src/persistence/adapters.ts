import type { CznoApi } from '../shared/czno-api';

export interface BackupInfo {
  id: string;
  kind: 'auto' | 'manual' | 'pre-import' | 'pre-restore' | 'safety';
  label: string;
  createdAt: string;
  bytes: number;
}

export type LoadResult = { ok: true; json: string | null; recoveredFrom?: string; path?: string } | { ok: false; error: string; path?: string };
export type SaveResult = { ok: true; savedAt: string } | { ok: false; error: string };
/** `name` is where the copy was kept (null when there was no saved document to keep). */
export type PreserveResult = { ok: true; name: string | null } | { ok: false; error: string };

/** Where the account document lives. Every implementation must make a save all-or-nothing. */
export interface StorageAdapter {
  readonly kind: 'electron' | 'tauri' | 'indexeddb' | 'memory';
  readonly location: string;
  load(): Promise<LoadResult>;
  save(json: string): Promise<SaveResult>;
  /** After a failed load: keep the unreadable document under a name that later saves never overwrite. */
  preserveUnreadable(): Promise<PreserveResult>;
  listBackups(): Promise<BackupInfo[]>;
  createBackup(kind: BackupInfo['kind'], label?: string, json?: string): Promise<{ ok: true; backup: BackupInfo } | { ok: false; error: string }>;
  readBackup(id: string): Promise<{ ok: true; json: string } | { ok: false; error: string }>;
  deleteBackup(id: string): Promise<void>;
  /** Settings shared by every profile (desktop app only): the shared file, or Main's account file the first time. */
  loadShared?(): Promise<{ json: string | null; main: string | null }>;
  saveShared?(json: string): Promise<void>;
}

export class ElectronStorageAdapter implements StorageAdapter {
  readonly kind: 'electron' | 'tauri';
  location = '';
  constructor(private api: CznoApi) {
    this.kind = api.runtime === 'tauri' ? 'tauri' : 'electron';
  }
  async load(): Promise<LoadResult> {
    const r = await this.api.storage.load();
    this.location = r.path ?? '';
    return r;
  }
  save(json: string): Promise<SaveResult> {
    return this.api.storage.save(json);
  }
  preserveUnreadable(): Promise<PreserveResult> {
    return this.api.storage.preserveUnreadable();
  }
  listBackups(): Promise<BackupInfo[]> {
    return this.api.backups.list();
  }
  createBackup(kind: BackupInfo['kind'], label?: string, json?: string) {
    return this.api.backups.create(kind, label, json);
  }
  readBackup(id: string) {
    return this.api.backups.read(id);
  }
  async deleteBackup(id: string): Promise<void> {
    await this.api.backups.remove(id);
  }
  async loadShared() {
    if (!this.api.storage.loadShared) return { json: null, main: null };
    const r = await this.api.storage.loadShared();
    return { json: r.json, main: r.main };
  }
  async saveShared(json: string): Promise<void> {
    const result = await this.api.storage.saveShared?.(json);
    if (result && !result.ok) throw new Error(result.error || 'Shared settings could not be saved.');
  }
}

/** Keeps everything in memory (tests, or when no persistent storage is available). */
export class MemoryStorageAdapter implements StorageAdapter {
  readonly kind = 'memory' as const;
  readonly location = 'memory';
  private json: string | null;
  private backups: { info: BackupInfo; json: string }[] = [];
  failNextSave = false;
  constructor(initial: string | null = null) {
    this.json = initial;
  }
  async load(): Promise<LoadResult> {
    return { ok: true, json: this.json };
  }
  async save(json: string): Promise<SaveResult> {
    if (this.failNextSave) {
      this.failNextSave = false;
      return { ok: false, error: 'Simulated write failure' };
    }
    JSON.parse(json);
    this.json = json;
    return { ok: true, savedAt: new Date().toISOString() };
  }
  get current(): string | null {
    return this.json;
  }
  readonly preserved: string[] = [];
  async preserveUnreadable(): Promise<PreserveResult> {
    if (this.json === null) return { ok: true, name: null };
    this.preserved.push(this.json);
    return { ok: true, name: `unreadable-${this.preserved.length}` };
  }
  async listBackups(): Promise<BackupInfo[]> {
    return this.backups.map((b) => b.info).reverse();
  }
  async createBackup(kind: BackupInfo['kind'], label = '', json?: string) {
    const content = json ?? this.json;
    if (!content) return { ok: false as const, error: 'Nothing to back up.' };
    const info: BackupInfo = { id: `${kind}-${Date.now()}-${this.backups.length}.json`, kind, label, createdAt: new Date().toISOString(), bytes: content.length };
    this.backups.push({ info, json: content });
    return { ok: true as const, backup: info };
  }
  async readBackup(id: string) {
    const b = this.backups.find((x) => x.info.id === id);
    return b ? { ok: true as const, json: b.json } : { ok: false as const, error: 'Not found' };
  }
  async deleteBackup(id: string): Promise<void> {
    this.backups = this.backups.filter((b) => b.info.id !== id);
  }
}

/** Browser fallback (when the UI runs outside Electron, e.g. `vite preview`). Uses one IndexedDB store. */
export class IndexedDbStorageAdapter implements StorageAdapter {
  readonly kind = 'indexeddb' as const;
  readonly location = 'Browser storage (IndexedDB: czno-optimizer)';
  private dbPromise: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open('czno-optimizer', 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('docs');
          req.result.createObjectStore('backups');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return this.dbPromise;
  }

  private async tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db();
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => resolve(r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  async load(): Promise<LoadResult> {
    try {
      const json = (await this.tx<string | undefined>('docs', 'readonly', (s) => s.get('account'))) ?? null;
      return { ok: true, json };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
  async save(json: string): Promise<SaveResult> {
    try {
      JSON.parse(json);
      await this.tx('docs', 'readwrite', (s) => s.put(json, 'account'));
      return { ok: true, savedAt: new Date().toISOString() };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
  async preserveUnreadable(): Promise<PreserveResult> {
    try {
      const json = (await this.tx<string | undefined>('docs', 'readonly', (s) => s.get('account'))) ?? null;
      if (json === null) return { ok: true, name: null };
      const name = `unreadable-${Date.now()}`;
      await this.tx('docs', 'readwrite', (s) => s.put(json, name));
      return { ok: true, name };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
  async listBackups(): Promise<BackupInfo[]> {
    const all = (await this.tx<{ info: BackupInfo }[]>('backups', 'readonly', (s) => s.getAll())) ?? [];
    return all.map((b) => b.info).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async createBackup(kind: BackupInfo['kind'], label = '', json?: string) {
    const content = json ?? (await this.load().then((r) => (r.ok ? r.json : null)));
    if (!content) return { ok: false as const, error: 'Nothing to back up.' };
    const info: BackupInfo = { id: `${kind}-${Date.now()}.json`, kind, label, createdAt: new Date().toISOString(), bytes: content.length };
    await this.tx('backups', 'readwrite', (s) => s.put({ info, json: content }, info.id));
    return { ok: true as const, backup: info };
  }
  async readBackup(id: string) {
    const b = await this.tx<{ json: string } | undefined>('backups', 'readonly', (s) => s.get(id));
    return b ? { ok: true as const, json: b.json } : { ok: false as const, error: 'Not found' };
  }
  async deleteBackup(id: string): Promise<void> {
    await this.tx('backups', 'readwrite', (s) => s.delete(id));
  }
}

export function createDefaultAdapter(): StorageAdapter {
  if (typeof window !== 'undefined' && window.czno && (window.czno.isElectron || window.czno.runtime === 'tauri')) return new ElectronStorageAdapter(window.czno);
  if (typeof indexedDB !== 'undefined') return new IndexedDbStorageAdapter();
  return new MemoryStorageAdapter();
}
