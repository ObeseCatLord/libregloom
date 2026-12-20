// Where the packs live: IndexedDB in the browser, a Map in tests. Files are keyed by (pack, path) and carry their hash, so
// the host can serve a file by hash and a guest can tell what it lacks. A partial file (a transfer cut short) is kept by
// hash so the next session carries on where the link dropped. There is no way to read the whole store out as a file: the
// only ways out are the session link to a guest the host chose to invite, and the delete buttons.
import type { PackManifest } from './types';

export interface StoredFile { pack: string; path: string; hash: string; size: number; bytes: Uint8Array }

export interface AssetStore {
  packs(): Promise<PackManifest[]>;
  getPack(id: string): Promise<PackManifest | undefined>;
  /** Writes (or replaces) the pack's manifest. Files are written separately, so a pack can be partly here. */
  putPack(manifest: PackManifest): Promise<void>;
  putFile(pack: string, path: string, hash: string, bytes: Uint8Array): Promise<void>;
  getFile(pack: string, path: string): Promise<StoredFile | undefined>;
  /** The hash and size recorded for a file, without its bytes. */
  statFile(pack: string, path: string): Promise<{ hash: string; size: number } | undefined>;
  getByHash(hash: string): Promise<StoredFile | undefined>;
  /** Removes a pack, its files and any partial transfer of them. */
  deletePack(id: string): Promise<void>;
  /** Removes files of a pack that are not in the list (after a newer version replaced it). */
  pruneFiles(pack: string, keep: string[]): Promise<void>;
  getPartial(hash: string): Promise<Uint8Array | undefined>;
  putPartial(hash: string, bytes: Uint8Array): Promise<void>;
  dropPartial(hash: string): Promise<void>;
  /** Called after every write that changes what is stored; returns an unsubscribe. */
  onChange(listener: () => void): () => void;
}

const copy = (b: Uint8Array) => b.slice();

class Changes {
  private readonly listeners = new Set<() => void>();
  onChange(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  protected changed() { for (const l of [...this.listeners]) l(); }
}

export class MemoryStore extends Changes implements AssetStore {
  private readonly meta = new Map<string, PackManifest>();
  private readonly files = new Map<string, StoredFile>();
  private readonly partials = new Map<string, Uint8Array>();
  private key = (pack: string, path: string) => `${pack}\u0000${path}`;
  async packs() { return [...this.meta.values()].map(m => structuredClone(m)); }
  async getPack(id: string) { const m = this.meta.get(id); return m ? structuredClone(m) : undefined; }
  async putPack(m: PackManifest) { this.meta.set(m.id, structuredClone(m)); this.changed(); }
  async putFile(pack: string, path: string, hash: string, bytes: Uint8Array) {
    this.files.set(this.key(pack, path), { pack, path, hash, size: bytes.length, bytes: copy(bytes) });
    this.changed();
  }
  async getFile(pack: string, path: string) { const f = this.files.get(this.key(pack, path)); return f && { ...f, bytes: copy(f.bytes) }; }
  async statFile(pack: string, path: string) { const f = this.files.get(this.key(pack, path)); return f && { hash: f.hash, size: f.size }; }
  async getByHash(hash: string) { for (const f of this.files.values()) if (f.hash === hash) return { ...f, bytes: copy(f.bytes) }; return undefined; }
  async deletePack(id: string) {
    this.meta.delete(id);
    for (const [k, f] of [...this.files]) if (f.pack === id) { this.files.delete(k); this.partials.delete(f.hash); }
    this.changed();
  }
  async pruneFiles(pack: string, keep: string[]) {
    for (const [k, f] of [...this.files]) if (f.pack === pack && !keep.includes(f.path)) this.files.delete(k);
    this.changed();
  }
  async getPartial(hash: string) { const b = this.partials.get(hash); return b && copy(b); }
  async putPartial(hash: string, bytes: Uint8Array) { this.partials.set(hash, copy(bytes)); }
  async dropPartial(hash: string) { this.partials.delete(hash); }
}

const DB = 'libregloom-assets';
interface FileRow { pack: string; path: string; hash: string; size: number }

const wrap = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('aborted')); });

/** Three stores: `files` (pack, path, hash, size: small rows), `blobs` (the bytes, once per hash) and `packs` (manifests); `partials` holds cut-short transfers. */
export class IdbStore extends Changes implements AssetStore {
  private opened?: Promise<IDBDatabase>;
  private channel: BroadcastChannel | null = null;
  constructor(private readonly name = DB) {
    super();
    // Another tab of the same browser wrote: tell this tab's art library to look again.
    try { this.channel = new BroadcastChannel(`${name}:changes`); this.channel.onmessage = () => this.changed(); } catch { /* no BroadcastChannel */ }
  }
  private db() {
    this.opened ??= new Promise((resolve, reject) => {
      const open = indexedDB.open(this.name, 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        db.createObjectStore('packs', { keyPath: 'id' });
        const files = db.createObjectStore('files', { keyPath: ['pack', 'path'] });
        files.createIndex('hash', 'hash');
        files.createIndex('pack', 'pack');
        db.createObjectStore('blobs');
        db.createObjectStore('partials');
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    return this.opened;
  }
  private announce() { this.changed(); try { this.channel?.postMessage(1); } catch { /* closed */ } }
  private async tx<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => Promise<T> | T): Promise<T> {
    const tx = (await this.db()).transaction(stores, mode);
    const finished = done(tx);
    const result = await run(tx);
    await finished;
    return result;
  }
  packs() { return this.tx(['packs'], 'readonly', tx => wrap(tx.objectStore('packs').getAll() as IDBRequest<PackManifest[]>)); }
  getPack(id: string) { return this.tx(['packs'], 'readonly', tx => wrap(tx.objectStore('packs').get(id) as IDBRequest<PackManifest | undefined>)); }
  async putPack(m: PackManifest) { await this.tx(['packs'], 'readwrite', tx => { tx.objectStore('packs').put(m); }); this.announce(); }
  async putFile(pack: string, path: string, hash: string, bytes: Uint8Array) {
    const row: FileRow = { pack, path, hash, size: bytes.length };
    await this.tx(['files', 'blobs'], 'readwrite', tx => { tx.objectStore('blobs').put(bytes.slice().buffer, hash); tx.objectStore('files').put(row); });
    this.announce();
  }
  private async read(tx: IDBTransaction, row: FileRow | undefined): Promise<StoredFile | undefined> {
    if (!row) return undefined;
    const b = await wrap(tx.objectStore('blobs').get(row.hash) as IDBRequest<ArrayBuffer | undefined>);
    return b ? { ...row, bytes: new Uint8Array(b) } : undefined;
  }
  getFile(pack: string, path: string) { return this.tx(['files', 'blobs'], 'readonly', async tx => this.read(tx, await wrap(tx.objectStore('files').get([pack, path]) as IDBRequest<FileRow | undefined>))); }
  statFile(pack: string, path: string) { return this.tx(['files'], 'readonly', async tx => { const r = await wrap(tx.objectStore('files').get([pack, path]) as IDBRequest<FileRow | undefined>); return r && { hash: r.hash, size: r.size }; }); }
  getByHash(hash: string) { return this.tx(['files', 'blobs'], 'readonly', async tx => this.read(tx, await wrap(tx.objectStore('files').index('hash').get(hash) as IDBRequest<FileRow | undefined>))); }
  /** Deletes the rows, then each blob no other row still names. */
  private async drop(tx: IDBTransaction, rows: FileRow[]) {
    const files = tx.objectStore('files');
    for (const r of rows) files.delete([r.pack, r.path]);
    for (const hash of new Set(rows.map(r => r.hash))) {
      const others = await wrap(files.index('hash').getAll(hash) as IDBRequest<FileRow[]>);
      if (others.every(o => rows.some(r => r.pack === o.pack && r.path === o.path))) { tx.objectStore('blobs').delete(hash); tx.objectStore('partials').delete(hash); }
    }
  }
  async deletePack(id: string) {
    await this.tx(['packs', 'files', 'blobs', 'partials'], 'readwrite', async tx => {
      tx.objectStore('packs').delete(id);
      await this.drop(tx, await wrap(tx.objectStore('files').index('pack').getAll(id) as IDBRequest<FileRow[]>));
    });
    this.announce();
  }
  async pruneFiles(pack: string, keep: string[]) {
    await this.tx(['files', 'blobs', 'partials'], 'readwrite', async tx => {
      await this.drop(tx, (await wrap(tx.objectStore('files').index('pack').getAll(pack) as IDBRequest<FileRow[]>)).filter(r => !keep.includes(r.path)));
    });
    this.announce();
  }
  getPartial(hash: string) { return this.tx(['partials'], 'readonly', async tx => { const b = await wrap(tx.objectStore('partials').get(hash) as IDBRequest<ArrayBuffer | undefined>); return b && new Uint8Array(b); }); }
  async putPartial(hash: string, bytes: Uint8Array) { await this.tx(['partials'], 'readwrite', tx => { tx.objectStore('partials').put(bytes.slice().buffer, hash); }); }
  async dropPartial(hash: string) { await this.tx(['partials'], 'readwrite', tx => { tx.objectStore('partials').delete(hash); }); }
}

let shared: AssetStore | undefined;
/** This browser's store (a Map where there is no IndexedDB: node, or a locked-down profile). */
export function assetStore(): AssetStore {
  shared ??= typeof indexedDB === 'undefined' ? new MemoryStore() : new IdbStore();
  return shared;
}
/** Tests swap in their own store. */
export function useAssetStore(store: AssetStore | undefined) { shared = store; }
