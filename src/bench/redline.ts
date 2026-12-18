// The redline layer of a flight: a drawing overlay over the whole page (pen, arrow, text label, undo, clear)
// in high-contrast red. Saving keeps the strokes as fractions of the viewport plus a small picture of what was on
// screen with the strokes burned in: the 3D canvas of the frame, the panels of the frame and of the flight page
// (painted by dom-paint.ts, not a browser screenshot), then the strokes.
import type { Annotation, Point, Stroke } from './flight';
import { paintDom } from './dom-paint';

export const INK = '#ff1f3d';
const HALO = '#ffffff';
const MAX_WIDTH = 1280;
const MAX_BYTES = 150_000;

/** Draws strokes (fractions of the viewport) onto a canvas of `w` by `h` pixels; `scale` thickens lines with the picture. */
export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number, scale = 1) {
  const px = (p: Point) => ({ x: p.x * w, y: p.y * h });
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const line = (draw: () => void) => {
    ctx.strokeStyle = HALO; ctx.lineWidth = 7 * scale; draw();
    ctx.strokeStyle = INK; ctx.lineWidth = 3.5 * scale; draw();
  };
  for (const s of strokes) {
    if (s.kind === 'pen') {
      if (!s.points.length) continue;
      line(() => {
        ctx.beginPath();
        const [first, ...rest] = s.points.map(px);
        ctx.moveTo(first.x, first.y);
        if (!rest.length) ctx.lineTo(first.x + .1, first.y);
        for (const p of rest) ctx.lineTo(p.x, p.y);
        ctx.stroke();
      });
    } else if (s.kind === 'arrow') {
      const a = px(s.from), b = px(s.to);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const head = 16 * scale;
      line(() => {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.moveTo(b.x - head * Math.cos(angle - .45), b.y - head * Math.sin(angle - .45));
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(b.x - head * Math.cos(angle + .45), b.y - head * Math.sin(angle + .45));
        ctx.stroke();
      });
    } else {
      const p = px(s.at);
      ctx.font = `700 ${22 * scale}px system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.lineWidth = 5 * scale; ctx.strokeStyle = HALO; ctx.strokeText(s.text, p.x, p.y);
      ctx.fillStyle = INK; ctx.fillText(s.text, p.x, p.y);
    }
  }
  ctx.restore();
}

const dataBytes = (url: string) => Math.floor((url.length - url.indexOf(',') - 1) * 3 / 4);

/** The picture for an annotation, as small as it can be made under the size goal. */
export function snapshot(frame: HTMLIFrameElement | null, strokes: Stroke[]): NonNullable<Annotation['image']> {
  const W = innerWidth, H = innerHeight;
  let scale = Math.min(1, MAX_WIDTH / W);
  let layers: 'page' | 'canvas' = 'page';
  const make = (s: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W * s); canvas.height = Math.round(H * s);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(s, s);
    ctx.fillStyle = '#080b10'; ctx.fillRect(0, 0, W, H);
    // The flight page first (its own background and dock), the frame's picture over its place in it.
    try { paintDom(ctx, document.body, { skip: el => el === frame || el.classList.contains('redline') }); } catch { layers = 'canvas'; }
    const inner = frame?.contentDocument;
    const box = frame?.getBoundingClientRect();
    if (frame && inner && box) {
      ctx.save();
      ctx.beginPath(); ctx.rect(box.left, box.top, box.width, box.height); ctx.clip();
      ctx.fillStyle = '#080b10'; ctx.fillRect(box.left, box.top, box.width, box.height);
      const gl = inner.querySelector<HTMLCanvasElement>('#stage canvas');
      if (gl) { const r = gl.getBoundingClientRect(); try { ctx.drawImage(gl, box.left + r.left, box.top + r.top, r.width, r.height); } catch { /* a lost context draws nothing */ } }
      try { paintDom(ctx, inner.body, { offset: { x: box.left, y: box.top }, skip: el => el.tagName === 'CANVAS', noBackground: el => el === inner.body }); } catch { layers = 'canvas'; }
      ctx.restore();
    } else layers = 'canvas';
    drawStrokes(ctx, strokes, W, H, 1);
    return canvas;
  };
  const encode = (c: HTMLCanvasElement) => {
    let url = '';
    for (const q of [.72, .55, .4]) { url = c.toDataURL('image/webp', q); if (dataBytes(url) <= MAX_BYTES) break; }
    return url;
  };
  let canvas = make(scale);
  let url = encode(canvas);
  // Still over the goal at the lowest quality: draw it smaller.
  if (dataBytes(url) > MAX_BYTES && scale > .5) { scale *= .75; canvas = make(scale); url = encode(canvas); }
  const type = url.startsWith('data:image/webp') ? 'image/webp' : url.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png';
  return { type, w: canvas.width, h: canvas.height, data: url.slice(url.indexOf(',') + 1), layers };
}

type Tool = 'pen' | 'arrow' | 'text';

export interface Redline { close(): void; strokes(): Stroke[] }

/** Puts the redline layer over the page. `onSave` gets each saved annotation (without its time); the layer stays up for more. */
export function startRedline(opts: { frame: HTMLIFrameElement | null; onSave: (a: Omit<Annotation, 'at'>) => void; onClose: () => void; saved?: () => number }): Redline {
  const strokes: Stroke[] = [];
  let tool: Tool = 'pen';
  const layer = document.createElement('div');
  layer.className = 'redline';
  const canvas = document.createElement('canvas');
  canvas.className = 'redline-canvas';
  canvas.width = innerWidth; canvas.height = innerHeight;
  const ctx = canvas.getContext('2d')!;
  const bar = document.createElement('div');
  bar.className = 'redline-bar';
  bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Annotate');
  const redraw = (live?: Stroke) => { ctx.clearRect(0, 0, canvas.width, canvas.height); drawStrokes(ctx, live ? [...strokes, live] : strokes, canvas.width, canvas.height); };

  const btn = (text: string, onclick: () => void, extra = '') => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = onclick; if (extra) b.className = extra; return b;
  };
  const toolButtons = (['pen', 'arrow', 'text'] as Tool[]).map(t => {
    const b = btn(t === 'pen' ? 'Pen' : t === 'arrow' ? 'Arrow' : 'Text', () => { tool = t; sync(); });
    b.dataset.tool = t; return b;
  });
  const sync = () => { for (const b of toolButtons) b.setAttribute('aria-pressed', String(b.dataset.tool === tool)); canvas.style.cursor = tool === 'text' ? 'text' : 'crosshair'; };
  const note = document.createElement('input');
  note.type = 'text'; note.placeholder = 'What is wrong here? (optional)'; note.setAttribute('aria-label', 'Annotation note'); note.className = 'redline-note';
  const status = document.createElement('span');
  status.className = 'redline-status'; status.setAttribute('role', 'status');
  const save = btn('Save annotation', () => {
    if (!strokes.length) { status.textContent = 'Draw something first.'; return; }
    status.textContent = 'Saving…';
    // Let the status paint, then draw the picture (it reads the page, which is a little work).
    setTimeout(() => {
      try {
        const image = snapshot(opts.frame, strokes);
        opts.onSave({ viewport: { w: innerWidth, h: innerHeight }, strokes: structuredClone(strokes), ...(note.value.trim() ? { note: note.value.trim() } : {}), image });
        strokes.length = 0; note.value = ''; redraw();
        status.textContent = `Saved (${opts.saved?.() ?? ''} for this state). Draw another or close.`;
      } catch (error) { status.textContent = `Could not save: ${(error as Error).message}`; }
    }, 30);
  }, 'bench-primary');
  bar.append(...toolButtons, btn('Undo', () => { strokes.pop(); redraw(); }), btn('Clear', () => { strokes.length = 0; redraw(); }), note, save, btn('Close', () => closeLayer()), status);
  layer.append(canvas, bar);
  document.body.append(layer);
  sync();

  const norm = (e: PointerEvent): Point => ({ x: Math.min(1, Math.max(0, e.clientX / innerWidth)), y: Math.min(1, Math.max(0, e.clientY / innerHeight)) });
  let live: Stroke | null = null;
  canvas.onpointerdown = e => {
    if (e.button !== 0) return;
    const p = norm(e);
    if (tool === 'text') {
      const input = document.createElement('input');
      input.type = 'text'; input.className = 'redline-text'; input.setAttribute('aria-label', 'Label text');
      input.style.left = `${e.clientX}px`; input.style.top = `${e.clientY}px`;
      const commit = () => { const text = input.value.trim(); input.remove(); if (text) { strokes.push({ kind: 'text', at: p, text }); redraw(); } };
      input.onkeydown = k => { if (k.key === 'Enter') commit(); else if (k.key === 'Escape') input.remove(); k.stopPropagation(); };
      input.onblur = commit;
      layer.append(input); setTimeout(() => input.focus(), 0);
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    live = tool === 'pen' ? { kind: 'pen', points: [p] } : { kind: 'arrow', from: p, to: p };
    redraw(live);
  };
  canvas.onpointermove = e => {
    if (!live) return;
    const p = norm(e);
    if (live.kind === 'pen') live.points.push(p); else if (live.kind === 'arrow') live.to = p;
    redraw(live);
  };
  canvas.onpointerup = () => {
    if (!live) return;
    const done = live; live = null;
    if (done.kind === 'arrow' && Math.hypot(done.to.x - done.from.x, (done.to.y - done.from.y) * innerHeight / innerWidth) < .01) { redraw(); return; }
    strokes.push(done); redraw();
  };
  const onResize = () => { canvas.width = innerWidth; canvas.height = innerHeight; redraw(); };
  addEventListener('resize', onResize);
  function closeLayer() { removeEventListener('resize', onResize); layer.remove(); opts.onClose(); }
  return { close: closeLayer, strokes: () => strokes };
}
