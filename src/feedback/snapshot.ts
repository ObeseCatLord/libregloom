// A small picture of what the player was looking at when they dropped a mark: the 3D table as drawn, the panels over
// it as painted by bench/dom-paint.ts (not a browser screenshot: no gradients or images, but where each panel was and
// what it said), and a ring where they pointed. Kept small (webp, under the size goal).
import { paintDom } from '../bench/dom-paint';
import type { MarkImage, Pin } from './store';

const MAX_WIDTH = 1100;
const MAX_CHARS = 110_000;

export interface Captured { canvas: HTMLCanvasElement; layers: 'page' | 'canvas'; scale: number; ringed?: boolean }

/** Draws the page now (call it before putting anything of the feedback interface on screen). */
export function capturePage(skip: (el: Element) => boolean = () => false): Captured {
  const W = innerWidth, H = innerHeight;
  const scale = Math.min(1, MAX_WIDTH / W);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#080b10'; ctx.fillRect(0, 0, W, H);
  let layers: 'page' | 'canvas' = 'page';
  const gl = document.querySelector<HTMLCanvasElement>('#stage canvas');
  if (gl) {
    const r = gl.getBoundingClientRect();
    try { ctx.drawImage(gl, r.left, r.top, r.width, r.height); } catch { /* a lost context draws nothing */ }
  }
  try { paintDom(ctx, document.body, { skip: el => el.tagName === 'CANVAS' || skip(el), noBackground: el => el === document.body }); } catch { layers = 'canvas'; }
  return { canvas, layers, scale };
}

const bytes = (url: string) => url.length - url.indexOf(',') - 1;

/** The picture as a mark keeps it, with a ring drawn at the pin. Re-encodes at lower quality, then smaller, until it is under the size goal. */
export function encodeImage(cap: Captured, pin?: Pin, maxChars = MAX_CHARS): MarkImage {
  const { canvas } = cap;
  const ctx = canvas.getContext('2d')!;
  if (pin && !cap.ringed) {
    cap.ringed = true;
    const x = pin.x * canvas.width, y = pin.y * canvas.height, r = Math.max(14, canvas.width * .02);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineWidth = 6; ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3.5; ctx.strokeStyle = '#ff1f3d'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  let out = canvas;
  let url = '';
  for (let pass = 0; pass < 3; pass++) {
    for (const q of [.72, .55, .4]) { url = out.toDataURL('image/webp', q); if (bytes(url) <= maxChars) break; }
    if (bytes(url) <= maxChars) break;
    const smaller = document.createElement('canvas');
    smaller.width = Math.round(out.width * .75); smaller.height = Math.round(out.height * .75);
    smaller.getContext('2d')!.drawImage(out, 0, 0, smaller.width, smaller.height);
    out = smaller;
  }
  const type = url.startsWith('data:image/webp') ? 'image/webp' : url.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png';
  return { type, w: out.width, h: out.height, data: url.slice(url.indexOf(',') + 1), layers: cap.layers };
}
