// Bench states for the game files: the host's panel over a store of invented packs, and a guest that receives an invented
// art pack from a host in the same page. Nothing here is game content: the files are noise and `{}`.
import { gameFilesPanel } from '../assets/ui';
import { classify, importPacks, type Entry } from '../assets/import';
import type { AssetStore } from '../assets/store';

const noise = (n: number, seed: number) => { const b = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; b[i] = x >>> 24; } return b; };
const entry = (path: string, bytes: Uint8Array): Entry => ({ path, size: bytes.length, read: async () => bytes });

/** Fills a store with an invented art pack (about 400 KB, a dozen chunks) and, for the panel, an invented import. */
export async function seedArt(store: AssetStore, opts: { panel?: boolean } = {}): Promise<AssetStore> {
  const art = [entry('camp.json', new TextEncoder().encode('{}')), entry('standees.zip', noise(opts.panel ? 12_700_000 : 400_000, 7))];
  await importPacks(store, (await classify(art)).packs);
  if (opts.panel) {
    const folder = [entry('gh2e/manifest.json', new TextEncoder().encode(JSON.stringify({ format: 'libregloom-ghs-import', edition: 'gh2e', gameplayFingerprint: 'bench-0001' }))), entry('gh2e/cards.json', noise(3_800_000, 3))];
    await importPacks(store, (await classify(folder)).packs);
  }
  return store;
}

/** The panel on its own, over the page the bench opened. */
export function mountAssetsState() {
  const card = document.createElement('div');
  card.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;z-index:50;background:rgba(6,8,12,.86)';
  const inner = document.createElement('div');
  inner.className = 'camp-card';
  inner.style.cssText = 'width:min(460px,92vw);padding:22px 24px;background:#10151d;border:1px solid #3a4558;border-radius:10px;display:grid;gap:12px;color:#eef1f6;font:13px/1.4 Roboto,system-ui,sans-serif';
  inner.append(gameFilesPanel());
  card.append(inner);
  document.body.append(card);
}
