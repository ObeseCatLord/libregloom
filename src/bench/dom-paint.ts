// A small, dependency-free picture of a page's panels: walks the DOM and paints background boxes, borders and
// text onto a 2D canvas. It is not a browser screenshot (no gradients, shadows, images or fonts that failed to
// load), but it is enough to show where a panel was and what it said when a redline was drawn on top of it.
const rgba = (css: string) => {
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return { r, g, b, a: Number.isFinite(a) ? a : 1 };
};

export interface PaintOptions {
  /** Elements to leave out (the redline layer itself, an iframe painted separately). */
  skip?: (el: Element) => boolean;
  /** Elements whose own background is not painted (the page body, when something is drawn underneath it). */
  noBackground?: (el: Element) => boolean;
  /** Where the document's top-left sits on the canvas, in CSS pixels. */
  offset?: { x: number; y: number };
  /** The most characters to draw (a guard against enormous pages). */
  budget?: number;
}

export function paintDom(ctx: CanvasRenderingContext2D, root: Element, options: PaintOptions = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView!;
  const { x: ox, y: oy } = options.offset ?? { x: 0, y: 0 };
  let budget = options.budget ?? 20000;

  const text = (node: Text, cs: CSSStyleDeclaration) => {
    const value = node.data;
    if (!value.trim()) return;
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.fillStyle = cs.color;
    ctx.textBaseline = 'middle';
    const upper = cs.textTransform === 'uppercase';
    const range = doc.createRange();
    let run: { x: number; top: number; mid: number; chars: string } | null = null;
    const flush = () => { if (run) ctx.fillText(upper ? run.chars.toUpperCase() : run.chars, run.x + ox, run.mid + oy); run = null; };
    for (let i = 0; i < value.length && budget > 0; i++) {
      const ch = value[i];
      range.setStart(node, i); range.setEnd(node, i + 1);
      const rect = range.getClientRects()[0];
      if (!rect || rect.width === 0) continue;
      budget--;
      if (run && Math.abs(rect.top - run.top) > 3) flush();
      if (!run) run = { x: rect.left, top: rect.top, mid: rect.top + rect.height / 2, chars: '' };
      run.chars += ch;
    }
    flush();
  };

  const walk = (el: Element, alpha: number) => {
    if (options.skip?.(el)) return;
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || (el as HTMLElement).hidden) return;
    const own = Number(cs.opacity);
    if (own === 0) return;
    alpha *= Number.isFinite(own) ? own : 1;
    const r = el.getBoundingClientRect();
    const x = r.left + ox, y = r.top + oy;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (r.width > 0 && r.height > 0) {
      const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
      const bg = rgba(cs.backgroundColor);
      if (bg && bg.a > 0 && el !== doc.documentElement && !options.noBackground?.(el)) {
        ctx.fillStyle = cs.backgroundColor;
        ctx.beginPath(); ctx.roundRect(x, y, r.width, r.height, radius); ctx.fill();
      }
      const bw = parseFloat(cs.borderTopWidth) || 0;
      const bc = rgba(cs.borderTopColor);
      if (bw > 0 && cs.borderTopStyle !== 'none' && bc && bc.a > 0) {
        ctx.strokeStyle = cs.borderTopColor; ctx.lineWidth = bw;
        ctx.beginPath(); ctx.roundRect(x + bw / 2, y + bw / 2, r.width - bw, r.height - bw, radius); ctx.stroke();
      }
      if (cs.overflow !== 'visible' && el !== doc.body && el !== doc.documentElement) { ctx.beginPath(); ctx.rect(x, y, r.width, r.height); ctx.clip(); }
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const value = el.value || el.placeholder;
      if (value && r.width > 0) {
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        ctx.fillStyle = el.value ? cs.color : 'rgba(150,160,175,.8)';
        ctx.textBaseline = 'middle';
        ctx.fillText(value, x + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0), y + r.height / 2);
      }
    } else if (el instanceof HTMLSelectElement) {
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ctx.fillStyle = cs.color; ctx.textBaseline = 'middle';
      ctx.fillText(el.selectedOptions[0]?.text ?? '', x + (parseFloat(cs.paddingLeft) || 0) + 2, y + r.height / 2);
    } else {
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) text(child as Text, cs);
        else if (child.nodeType === Node.ELEMENT_NODE) walk(child as Element, alpha);
      }
    }
    ctx.restore();
  };
  walk(root, 1);
}
