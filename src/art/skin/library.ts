// The private art inputs, fetched from the dev server's private route per client (never bundled, never sent to a peer).
// A missing or invalid file just leaves the plain board in place; `diagnostics` says why.
import { isRoomData, type RoomData } from './art-room';
import { readPack, type Pack } from './figures';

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

  request(key: ArtKey) {
    if (this.rooms.has(key)) return;
    const slot: Slot<RoomData> = { state: 'loading' };
    this.rooms.set(key, slot);
    void (async () => {
      try {
        const res = await fetch(`${this.base}${key}.json`);
        if (!res.ok) { slot.state = 'absent'; slot.why = `no ${key} art on this client`; }
        else {
          const data: unknown = await res.json();
          if (isRoomData(data)) { slot.state = 'ready'; slot.value = data; } else { slot.state = 'invalid'; slot.why = `${key}.json is not a compiled room`; }
        }
      } catch (e) { slot.state = 'invalid'; slot.why = `${key}.json: ${(e as Error).message}`; }
      this.done();
    })();
  }
  /** The model pack is optional; without it the heroes and bandits keep their usual figures. */
  requestPack() {
    if (this.pack.state !== 'idle') return;
    this.pack = { state: 'loading' };
    const slot = this.pack;
    void (async () => {
      try {
        const res = await fetch(`${this.base}standees.zip`);
        if (!res.ok || /text\/html/.test(res.headers.get('content-type') ?? '')) { slot.state = 'absent'; slot.why = 'no model pack on this client'; }
        else {
          const pack = await readPack(new Uint8Array(await res.arrayBuffer()));
          slot.value = pack; slot.state = pack.models.size ? 'ready' : 'invalid'; slot.why = pack.problems.join('; ') || undefined;
        }
      } catch (e) { slot.state = 'invalid'; slot.why = (e as Error).message; }
      this.done();
    })();
  }
  /** Why the art is not in use for a key, or null when it is ready. */
  why(key: ArtKey) { const s = this.rooms.get(key); return !s ? 'not requested' : s.state === 'ready' ? null : s.why ?? s.state; }
}
export const library = new ArtLibrary();
