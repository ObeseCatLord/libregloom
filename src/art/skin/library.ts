// The private art inputs, read from this browser's store (src/assets), where the host imported them or the host's session
// sent them, and on a dev server from its private route. They are never bundled. A client whose art is still coming over the
// session link waits for it; a missing or invalid file is reported by `why`.
import { isRoomData, type RoomData } from './art-room';
import { readPack, type Pack } from './figures';
import { assetFetch } from '../../assets/fetch';
import { assetStore } from '../../assets/store';
import { transferStatus } from '../../assets/status';

export type ArtKey = 'camp' | 'crypt';
/** What the seat view says about the scenario, so the scene knows which art could apply. Carries no content. */
export interface ArtDescriptor { edition: string; index: string; layout: string }
/** The art for an imported GH2E scenario on its authored (book) layout, or null. */
export function artFor(d: ArtDescriptor | null | undefined): ArtKey | null {
  if (!d || d.edition !== 'gh2e' || d.layout !== 'book') return null;
  return d.index === '1' ? 'camp' : d.index === '2' ? 'crypt' : null;
}
type Slot<V> = { state: 'idle' | 'loading' | 'ready' | 'absent' | 'invalid'; value?: V; why?: string };

export class ArtLibrary {
  /** Bumped whenever something finishes loading, so a drawn board knows to redraw. */
  revision = 0;
  readonly rooms = new Map<ArtKey, Slot<RoomData>>();
  pack: Slot<Pack> = { state: 'idle' };
  readonly listeners = new Set<() => void>();
  constructor(readonly base = '/private/gh2e-art/') {}

  private done() { this.revision++; for (const l of [...this.listeners]) l(); }

  /** Whether the host's files may still arrive: a missing file is then "not yet", not "not here". */
  private coming() { return transferStatus.pending(); }
  /** Runs `again` once the store or the transfer changes, once. */
  private later(again: () => void) {
    let off = () => {}, off2 = () => {};
    const go = () => { off(); off2(); again(); };
    try { off = assetStore().onChange(go); } catch { /* no store */ }
    off2 = transferStatus.subscribe(() => { if (!this.coming()) go(); });
  }

  request(key: ArtKey) {
    if (this.rooms.has(key)) return;
    const slot: Slot<RoomData> = { state: 'loading' };
    this.rooms.set(key, slot);
    const load = async (): Promise<void> => {
      try {
        const res = await assetFetch(`${this.base}${key}.json`);
        if (!res.ok) {
          if (this.coming()) { this.later(() => void load()); return; }
          slot.state = 'absent'; slot.why = `no ${key} art on this client`;
        } else {
          const data: unknown = await res.json();
          if (isRoomData(data)) { slot.state = 'ready'; slot.value = data; } else { slot.state = 'invalid'; slot.why = `${key}.json is not a compiled room`; }
        }
      } catch (e) { slot.state = 'invalid'; slot.why = `${key}.json: ${(e as Error).message}`; }
      this.done();
    };
    void load();
  }
  /** The model pack is optional; without it the heroes and bandits keep their usual figures. */
  requestPack() {
    if (this.pack.state !== 'idle') return;
    this.pack = { state: 'loading' };
    const slot = this.pack;
    const load = async (): Promise<void> => {
      try {
        const res = await assetFetch(`${this.base}standees.zip`);
        if (!res.ok || /text\/html/.test(res.headers.get('content-type') ?? '')) {
          if (this.coming()) { this.later(() => void load()); return; }
          slot.state = 'absent'; slot.why = 'no model pack on this client';
        } else {
          const pack = await readPack(new Uint8Array(await res.arrayBuffer()));
          slot.value = pack;
          slot.state = pack.models.size || pack.cards?.size ? 'ready' : 'invalid';
          slot.why = pack.problems.join('; ') || undefined;
        }
      } catch (e) { slot.state = 'invalid'; slot.why = (e as Error).message; }
      this.done();
    };
    void load();
  }
  /** Why the art is not in use for a key, or null when it is ready. */
  why(key: ArtKey) { const s = this.rooms.get(key); return !s ? 'not requested' : s.state === 'ready' ? null : s.why ?? s.state; }
}
export const library = new ArtLibrary();
