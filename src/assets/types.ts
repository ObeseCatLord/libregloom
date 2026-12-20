// The game files a host keeps in this browser (IndexedDB), and the manifest that names them. A pack is a set of files with
// a content id, a version, a hash and a size. The host imports packs from their own game files; guests receive the packs
// marked `share: 'guests'` over the session link and keep them. Nothing here carries content: only names, sizes and hashes.

/**
 * What a pack is.
 * - `import`: the host's own import of one edition (rules and campaign data). Offered to guests like the art.
 * - `art`: the baked art of a scenario set, which every client draws with. Offered to guests.
 * - `figure`: a player's figure for one character (a GLB or a standee image). Offered to guests. Not built out yet; see `validateManifest`.
 */
export type PackKind = 'import' | 'art' | 'figure';

export interface PackFile { path: string; hash: string; size: number }

export interface PackManifest {
  schema: 1;
  /** The content id: an edition for an import (`gh2e`), the art set (`gh2e-art`), or `figure:<name>` for a character's figure. */
  id: string;
  kind: PackKind;
  label: string;
  /** What the importer or the art bake says it was made from; for display and for noticing a newer copy. */
  version: string;
  /** SHA-256 over the sorted file list (path, hash, size): equal hashes mean equal packs. */
  hash: string;
  /** Total bytes of the files. */
  size: number;
  /** `guests`: offered to everyone who joins. `host`: stays on this browser. */
  share: 'guests' | 'host';
  files: PackFile[];
  importedAt: number;
  /** For a later `figure` pack: who it belongs to and what it replaces. Nothing reads it yet. */
  figure?: { character: string; format: 'glb' | 'png'; owner?: string };
}

/** The most a single file, a whole pack and a figure pack may weigh, and how many files a pack may hold. */
export const LIMITS = {
  file: 64 * 1024 * 1024,
  pack: 256 * 1024 * 1024,
  files: 4000,
  figureFile: 8 * 1024 * 1024,
  figureFiles: 2,
  /** What the host keeps for every figure pack together. */
  figures: 48 * 1024 * 1024,
} as const;

export const PACK_ID = /^[a-z0-9][a-z0-9:-]{0,63}$/;
export const FILE_PATH = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*){0,4}$/;
export const HASH = /^[0-9a-f]{64}$/;
const FILE_TYPES: Record<PackKind, RegExp> = { import: /\.json$/, art: /\.(json|zip)$/, figure: /\.(glb|png)$/ };

/** The pack's share mode follows from its kind. */
/** Every kind is offered to guests (the host's own game data included, so a guest can host later); `host` is kept for a pack that must stay put. */
export const shareOf = (_kind: PackKind): PackManifest['share'] => 'guests';

/** Checks a manifest (one made here, or one a host sent). Returns a reason, or null when it is sound. */
export function validateManifest(m: unknown): string | null {
  if (typeof m !== 'object' || !m) return 'not an object';
  const p = m as Partial<PackManifest>;
  if (p.schema !== 1) return 'unknown schema';
  if (typeof p.id !== 'string' || !PACK_ID.test(p.id)) return 'bad id';
  if (p.kind !== 'import' && p.kind !== 'art' && p.kind !== 'figure') return 'bad kind';
  if (typeof p.label !== 'string' || p.label.length > 80) return 'bad label';
  if (typeof p.version !== 'string' || p.version.length > 80) return 'bad version';
  if (typeof p.hash !== 'string' || !HASH.test(p.hash)) return 'bad hash';
  if (!Array.isArray(p.files) || !p.files.length) return 'no files';
  if (p.files.length > LIMITS.files) return 'too many files';
  if (p.kind === 'figure') {
    if (!p.id.startsWith('figure:')) return 'a figure pack id starts with "figure:"';
    if (p.files.length > LIMITS.figureFiles) return 'a figure is one model or one image';
  } else if (p.id.startsWith('figure:')) return 'only a figure pack may use a figure id';
  let total = 0;
  const seen = new Set<string>();
  for (const f of p.files) {
    if (typeof f !== 'object' || !f) return 'bad file entry';
    if (typeof f.path !== 'string' || !FILE_PATH.test(f.path) || f.path.includes('..')) return `bad path ${JSON.stringify(f.path)}`;
    if (!FILE_TYPES[p.kind].test(f.path)) return `${f.path} is not a ${p.kind} file`;
    if (typeof f.hash !== 'string' || !HASH.test(f.hash)) return `bad hash for ${f.path}`;
    if (!Number.isSafeInteger(f.size) || f.size < 0) return `bad size for ${f.path}`;
    if (f.size > (p.kind === 'figure' ? LIMITS.figureFile : LIMITS.file)) return `${f.path} is too large`;
    if (seen.has(f.path)) return `${f.path} twice`;
    seen.add(f.path);
    total += f.size;
  }
  if (p.size !== total) return 'size does not add up';
  if (total > (p.kind === 'figure' ? LIMITS.figureFile * LIMITS.figureFiles : LIMITS.pack)) return 'pack is too large';
  if (p.share !== shareOf(p.kind)) return 'wrong share mode for the kind';
  return null;
}

/** A glTF binary starts with the magic "glTF" and a version 2 header, and its declared length is the file's. A figure that fails this is refused. */
export function looksLikeGlb(bytes: Uint8Array): boolean {
  if (bytes.length < 20) return false;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return v.getUint32(0, true) === 0x46546c67 && v.getUint32(4, true) === 2 && v.getUint32(8, true) === bytes.length;
}
/** A PNG starts with the eight-byte signature. */
export function looksLikePng(bytes: Uint8Array): boolean {
  return bytes.length > 24 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b);
}
/** What a later figure import checks before it stores a file (the manifest check above is the other half). */
export function validateFigureBytes(path: string, bytes: Uint8Array): string | null {
  if (bytes.length > LIMITS.figureFile) return 'the figure is too large';
  if (path.endsWith('.glb')) return looksLikeGlb(bytes) ? null : 'not a glTF binary';
  if (path.endsWith('.png')) return looksLikePng(bytes) ? null : 'not a PNG image';
  return 'a figure is a .glb or a .png';
}
