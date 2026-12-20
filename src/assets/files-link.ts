// A zip of the game files on a static file server: `?files=<https url>` on a page (and in the invite links the host makes)
// fetches it once, unzips it and imports it exactly as a picked folder would be, into the same store.
import { unzipSync } from 'fflate';
import { classify, importPacks, type Entry } from './import';
import { assetStore, type AssetStore } from './store';
import { transferStatus } from './status';
import { LIMITS } from './types';

export const MAX_ZIP = 500 * 1024 * 1024;
const SAVED = 'libregloom:files-link';
const DONE = 'libregloom:files-link-done';

/** Only https (or http on this machine) is accepted, and the URL comes back normalised, or null. */
export function cleanLink(text: string | null | undefined): string | null {
  if (!text) return null;
  try {
    const u = new URL(text.trim());
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) return null;
    return u.href;
  } catch { return null; }
}
/** The link the host chose (kept in this browser), else the one this page was opened with. */
export function currentLink(): string | null {
  try { return cleanLink(localStorage.getItem(SAVED)) ?? cleanLink(new URLSearchParams(location.search).get('files')); } catch { return null; }
}
export function saveLink(text: string): string | null {
  const link = cleanLink(text);
  try { if (link) localStorage.setItem(SAVED, link); else localStorage.removeItem(SAVED); } catch { /* private mode */ }
  return link;
}

/** Fetches the zip with progress and a hard cap on size. */
export async function fetchZip(url: string, onProgress: (done: number, total: number) => void, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  const res = await fetcher(url, { credentials: 'omit' });
  if (!res.ok) throw Error(`The files link answered ${res.status}.`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (total > MAX_ZIP) throw Error('The files link is larger than 500 MB.');
  const reader = res.body?.getReader();
  if (!reader) { const b = new Uint8Array(await res.arrayBuffer()); if (b.length > MAX_ZIP) throw Error('The files link is larger than 500 MB.'); return b; }
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > MAX_ZIP) { void reader.cancel(); throw Error('The files link is larger than 500 MB.'); }
    parts.push(value); onProgress(got, total || got);
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The entries of a zip, as if a folder had been picked (json and zip files only, each under the per-file cap). */
export function zipEntries(zip: Uint8Array): Entry[] {
  const files = unzipSync(zip, { filter: f => !f.name.endsWith('/') && /\.(json|zip)$/.test(f.name) && f.originalSize <= LIMITS.file });
  return Object.entries(files).map(([path, bytes]) => ({ path, size: bytes.length, read: async () => bytes }));
}

/** Loads the link into the store unless this browser already did and still holds packs. Returns the packs' ids it stored. */
export async function loadFilesLink(url: string, opts: { store?: AssetStore; fetcher?: typeof fetch; force?: boolean } = {}): Promise<string[]> {
  const store = opts.store ?? assetStore();
  try { if (!opts.force && localStorage.getItem(DONE) === url && (await store.packs()).length) return []; } catch { /* no storage */ }
  const was = transferStatus.get().state;
  transferStatus.set({ state: 'receiving', label: 'Game files from the link', bytesDone: 0, bytesTotal: 1, note: '', paused: false });
  try {
    const zip = await fetchZip(url, (d, t) => transferStatus.set({ bytesDone: d, bytesTotal: Math.max(t, 1) }), opts.fetcher);
    const found = await classify(zipEntries(zip));
    if (!found.packs.length) throw Error('The files link holds no game files (no import folder or art files).');
    const made = await importPacks(store, found.packs);
    try { localStorage.setItem(DONE, url); } catch { /* private mode */ }
    transferStatus.set({ state: was === 'receiving' ? 'receiving' : 'done', bytesDone: 1, bytesTotal: 1, label: '' });
    return made.map(m => m.id);
  } catch (error) {
    transferStatus.set({ state: 'failed', note: (error as Error).message });
    throw error;
  }
}

/** Page start: if the page was opened with `?files=`, load it in the background. */
export function startFilesLink() {
  const link = cleanLink(new URLSearchParams(location.search).get('files'));
  if (!link) return;
  void import('./progress-ui').then(m => m.mountTransferChip());
  void loadFilesLink(link).catch(() => { /* the chip says why */ });
}
