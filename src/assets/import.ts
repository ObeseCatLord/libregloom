// Importing packs into this browser's store: from files the host picks (the import folder outputs, the art bake, the standee
// zip) or, on a dev server, from its /private routes. Both come in as a list of entries, so one classifier serves both.
import { sha256, packHash } from './hash';
import { LIMITS, PACK_ID, shareOf, validateManifest, type PackFile, type PackKind, type PackManifest } from './types';
import type { AssetStore } from './store';

export interface Entry {
  /** Where it sat under the chosen folder, with '/' separators (`gh2e/scenarios/1.json`). */
  path: string;
  size: number;
  read(): Promise<Uint8Array>;
}

export interface Pending { id: string; kind: PackKind; label: string; version: string; files: { path: string; entry: Entry }[]; /** Adds to the pack already stored, replacing same-named files, instead of replacing the pack. */ merge: boolean }
export interface Classified { packs: Pending[]; ignored: number; problems: string[] }

/** The names the art bake and the owner's model pack come with. */
export const ART_PACK = 'gh2e-art';
export const ART_FILES = ['camp.json', 'crypt.json', 'standees.zip'];
const EDITION_LABEL: Record<string, string> = { gh2e: 'Gloomhaven Second Edition', fh: 'Frosthaven', gh: 'Gloomhaven', jotl: 'Jaws of the Lion', digital: 'Gloomhaven Digital' };
const IMPORT_FORMATS: Record<string, (m: Record<string, unknown>) => string | undefined> = {
  'libregloom-ghs-import': m => (typeof m.edition === 'string' ? m.edition : undefined),
  'libregloom-digital-import': () => 'digital',
};
const wanted = (path: string) => /\.(json|zip)$/.test(path) && !path.split('/').some(p => p.startsWith('.') || p === 'node_modules');
const base = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const dirOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/') + 1));

/** Sorts what was picked into packs: an import folder (it has a manifest.json that names its format) and the art files. */
export async function classify(entries: Entry[]): Promise<Classified> {
  const out: Classified = { packs: [], ignored: 0, problems: [] };
  const taken = new Set<Entry>();
  const picked = entries.filter(e => wanted(e.path));
  out.ignored = entries.length - picked.length;
  for (const manifest of picked.filter(e => base(e.path) === 'manifest.json' && e.size < 4_000_000)) {
    let parsed: Record<string, unknown>;
    try { parsed = JSON.parse(new TextDecoder().decode(await manifest.read())); } catch { continue; }
    const format = typeof parsed?.format === 'string' ? IMPORT_FORMATS[parsed.format] : undefined;
    const id = format?.(parsed);
    if (!id) continue;
    if (!PACK_ID.test(id)) { out.problems.push(`The import in ${dirOf(manifest.path) || 'the chosen folder'} names an edition that cannot be stored.`); continue; }
    const dir = dirOf(manifest.path);
    const files = picked.filter(e => e.path.startsWith(dir) && e.path.endsWith('.json')).map(e => ({ path: e.path.slice(dir.length), entry: e }));
    files.forEach(f => taken.add(f.entry));
    const version = String(parsed.gameplayFingerprint ?? parsed.importedAt ?? parsed.buildId ?? '');
    if (out.packs.some(p => p.id === id)) { out.problems.push(`Two folders hold an import of ${EDITION_LABEL[id] ?? id}; the first one is used.`); continue; }
    out.packs.push({ id, kind: 'import', label: `${EDITION_LABEL[id] ?? id} game files`, version: version.slice(0, 80), files, merge: false });
  }
  const art = picked.filter(e => !taken.has(e) && ART_FILES.includes(base(e.path)));
  if (art.length) {
    const names = art.map(e => base(e.path));
    const dupe = names.find((n, i) => names.indexOf(n) !== i);
    if (dupe) out.problems.push(`${dupe} appears twice; the first one is used.`);
    const seen = new Set<string>();
    const files = art.filter(e => !seen.has(base(e.path)) && seen.add(base(e.path))).map(e => ({ path: base(e.path), entry: e }));
    out.packs.push({ id: ART_PACK, kind: 'art', label: 'Gloomhaven Second Edition art', version: '', files, merge: true });
    art.forEach(e => taken.add(e));
  }
  out.ignored += picked.filter(e => !taken.has(e)).length;
  return out;
}

export interface ImportProgress { pack: string; label: string; done: number; total: number }

/** Writes the pending packs into the store, hashing each file. Throws a message the host can read when a pack is not acceptable. */
export async function importPacks(store: AssetStore, pending: Pending[], onProgress: (p: ImportProgress) => void = () => {}): Promise<PackManifest[]> {
  const made: PackManifest[] = [];
  for (const p of pending) {
    if (p.files.length > LIMITS.files) throw Error(`${p.label}: too many files (${p.files.length}).`);
    const existing = p.merge ? await store.getPack(p.id) : undefined;
    const files = new Map<string, PackFile>((existing?.files ?? []).map(f => [f.path, f]));
    let n = 0;
    for (const { path, entry } of p.files) {
      if (entry.size > LIMITS.file) throw Error(`${path} is larger than ${LIMITS.file / 1024 / 1024} MB, which is more than a pack file may be.`);
      const bytes = await entry.read();
      const hash = await sha256(bytes);
      await store.putFile(p.id, path, hash, bytes);
      files.set(path, { path, hash, size: bytes.length });
      onProgress({ pack: p.id, label: p.label, done: ++n, total: p.files.length });
    }
    const list = [...files.values()].sort((a, b) => (a.path < b.path ? -1 : 1));
    const hash = await packHash(list);
    const manifest: PackManifest = {
      schema: 1, id: p.id, kind: p.kind, label: p.label, version: p.version || hash.slice(0, 12), hash,
      size: list.reduce((s, f) => s + f.size, 0), share: shareOf(p.kind), files: list, importedAt: Date.now(),
    };
    const why = validateManifest(manifest);
    if (why) { await store.deletePack(p.id); throw Error(`${p.label}: ${why}.`); }
    await store.putPack(manifest);
    if (!p.merge) await store.pruneFiles(p.id, list.map(f => f.path));
    made.push(manifest);
  }
  return made;
}

/** Entries from a file input (a folder pick gives webkitRelativePath; loose files give names). */
export function entriesOfFiles(files: FileList | File[]): Entry[] {
  return Array.from(files).map(f => ({
    path: (f.webkitRelativePath || f.name).replace(/\\/g, '/'),
    size: f.size,
    read: async () => new Uint8Array(await f.arrayBuffer()),
  }));
}

/** Where the dev server lists what its /private routes can serve (vite.config.ts); absent anywhere else. */
export async function devEntries(fetcher: typeof fetch = fetch): Promise<Entry[]> {
  try {
    const res = await fetcher('/private-list/');
    if (!res.ok || !/json/.test(res.headers.get('content-type') ?? '')) return [];
    const list = await res.json() as { files?: { path: string; size: number }[] };
    return (list.files ?? []).map(f => ({
      path: f.path, size: f.size,
      read: async () => { const r = await fetcher(`/private/${f.path}`); if (!r.ok) throw Error(`${f.path}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); },
    }));
  } catch { return []; }
}
