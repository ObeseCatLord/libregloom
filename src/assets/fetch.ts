// How the app reads game content and art: this browser's store first, then (on a dev server) the /private routes.
// `assetFetch` has the shape of fetch for the few URLs the app asks for, so the readers stay as they were.
import { assetStore } from './store';

const PRIVATE = /^\/private\/([a-z0-9-]+)\/([^?#]+)/;

/** The pack and the path inside it for an app URL (`/private/gh2e-art/camp.json`), or null for any other URL. */
export function packPath(url: string): { pack: string; path: string } | null {
  const m = PRIVATE.exec(url);
  return m ? { pack: m[1], path: decodeURIComponent(m[2]) } : null;
}

const typeOf = (path: string) => (path.endsWith('.zip') ? 'application/zip' : 'application/json');

export async function assetFetch(url: string, init?: RequestInit): Promise<Response> {
  const at = packPath(url);
  if (at) {
    try {
      const file = await assetStore().getFile(at.pack, at.path);
      if (file) return new Response(file.bytes as BufferSource, { status: 200, headers: { 'Content-Type': typeOf(at.path), 'X-Libregloom-Source': 'store' } });
    } catch { /* a store that will not open is a store without the file */ }
  }
  const res = await fetch(url, init);
  // A static host answers an unknown path with its page; that is "not here", not a file.
  if (at && res.ok && /text\/html/.test(res.headers.get('content-type') ?? '')) return new Response(null, { status: 404 });
  return res;
}

/** Whether this browser has the file in its store (not counting a dev server). */
export async function inStore(pack: string, path: string) {
  try { return Boolean(await assetStore().statFile(pack, path)); } catch { return false; }
}
