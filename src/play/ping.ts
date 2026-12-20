// Pings: Ctrl+click on the board rings that hex for everyone, with the pinger's name. A ping is a moment, not state: it rides the
// session beside the journal (src/play/net.ts `signals`), works for spectators and players alike, in and out of GM mode.
import type { Hex } from '../hex';
import { PING_GAP_MS } from './net';

/** How long a ring stays on the board. */
export const PING_MS = 1700;

export interface PingEnv {
  canvas: HTMLElement;
  /** The floor hex under a screen point, or null off the board. */
  hexUnder(x: number, y: number): Hex | null;
  /** Where a hex is on screen right now (null when it is behind the camera). */
  screenOf(hex: Hex): { x: number; y: number } | null;
  /** Tells the session; false when there is none to tell. */
  send(hex: Hex): boolean;
}

let layer: HTMLElement | null = null;
let env: PingEnv | null = null;
let lastSent = 0;
const rings = new Set<HTMLElement>();

function overlay() {
  if (!layer) { layer = document.createElement('div'); layer.id = 'pings'; layer.setAttribute('aria-hidden', 'true'); document.body.append(layer); }
  return layer;
}

/** Draws a ring at a hex for a moment, with a name: someone else's ping, or your own. */
export function pingAt(hex: Hex, from: string) {
  if (!env) return;
  const ring = document.createElement('div');
  ring.className = 'ping';
  ring.dataset.from = from;
  ring.dataset.hex = `${hex.q},${hex.r}`;
  const name = document.createElement('span');
  name.className = 'ping-name';
  name.textContent = from;
  ring.append(document.createElement('i'), name);
  overlay().append(ring);
  rings.add(ring);
  const start = performance.now();
  const place = (now: number) => {
    if (!rings.has(ring)) return;
    const at = env?.screenOf(hex);
    ring.style.visibility = at ? 'visible' : 'hidden';
    if (at) { ring.style.left = `${at.x}px`; ring.style.top = `${at.y}px`; }
    if (now - start < PING_MS) requestAnimationFrame(place); else { ring.remove(); rings.delete(ring); }
  };
  place(start);
}

/** Wires Ctrl+click on the board. Run once. */
export function installPing(next: PingEnv) {
  env = next;
  const toggle = document.querySelector<HTMLButtonElement>('#ping-tile')!;
  let armed = false;
  let pointer: number | undefined;
  function arm(on: boolean) {
    armed = on;
    toggle.setAttribute('aria-pressed', String(on));
    toggle.textContent = on ? 'Cancel ping' : 'Ping';
    next.canvas.classList.toggle('pinging', on);
  }
  toggle.onclick = () => arm(!armed);
  window.addEventListener('keydown', event => {
    if (armed && event.key === 'Escape') { arm(false); event.stopPropagation(); }
  }, true);
  // Before the board sees the press: a Ctrl+click is a ping, never a pick, a drag or a camera turn.
  window.addEventListener('pointerdown', event => {
    if (event.target !== next.canvas || (!armed && !event.ctrlKey) || event.button !== 0) return;
    event.stopPropagation(); event.preventDefault();
    pointer = event.pointerId;
    const hex = next.hexUnder(event.clientX, event.clientY);
    if (!hex) return;
    const now = Date.now();
    if (now - lastSent < PING_GAP_MS) return;
    arm(false);
    lastSent = now;
    next.send(hex);
    pingAt(hex, 'You');
  }, true);
  // On some systems Ctrl+click opens a context menu, and a click that follows a ping must not pick whatever is underneath.
  next.canvas.addEventListener('contextmenu', event => { if (event.ctrlKey) event.preventDefault(); });
  for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, event => {
    if (event.pointerId === pointer) { pointer = undefined; event.stopPropagation(); }
  }, true);
}

/** Test hook: the rings showing. */
export const pingsShowing = () => [...rings].map(r => ({ from: r.dataset.from ?? '', hex: r.dataset.hex ?? '' }));
