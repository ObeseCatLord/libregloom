// What this client knows about game files coming from the host, for the art library (is it worth waiting?) and the progress
// chip. A host and a solo table stay at 'none': nothing is coming.
export type TransferState =
  /** Nothing is coming: this client is the host, or plays alone. */
  | 'none'
  /** A guest has joined and the host has not offered anything yet. */
  | 'waiting'
  | 'receiving'
  /** Everything the host offers is here (it may have been here already). */
  | 'done'
  /** The host has no game files to share. */
  | 'nothing'
  | 'failed';

export interface TransferStatus {
  state: TransferState;
  /** What the guest is missing in total and has so far, in bytes, for the offer in hand. */
  bytesTotal: number;
  bytesDone: number;
  /** The file being fetched, as the pack's label, for the chip. */
  label: string;
  /** Why it failed, or the reason it is paused ("the host went away"). */
  note: string;
  paused: boolean;
}

class Status {
  private s: TransferStatus = { state: 'none', bytesTotal: 0, bytesDone: 0, label: '', note: '', paused: false };
  private readonly listeners = new Set<() => void>();
  get(): Readonly<TransferStatus> { return this.s; }
  set(patch: Partial<TransferStatus>) {
    const next = { ...this.s, ...patch };
    if (JSON.stringify(next) === JSON.stringify(this.s)) return;
    this.s = next;
    for (const l of [...this.listeners]) l();
  }
  /** True while the host's files may still arrive. */
  pending() { return this.s.state === 'waiting' || this.s.state === 'receiving'; }
  subscribe(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
}
export const transferStatus = new Status();
