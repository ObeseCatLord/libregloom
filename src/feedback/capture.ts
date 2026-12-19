// What the page tells the trail by itself: clicks on the interface (named by the button or panel, not by position
// alone), the few keys that act (never typing), errors, a lost connection, a hidden tab, a resize, and the frame
// rate when it sags. No mouse movement. The board's own clicks and the game's actions come from the table's code.
import { elementName, type Trail } from './trail';
import type { ErrorRecord } from './store';

const ACTING_KEYS = new Set(['Escape', 'Enter', 'Tab', 'Delete', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ']);

export interface CaptureOptions {
  trail: Trail;
  /** Errors are kept even when nobody drops a mark. */
  onError(e: ErrorRecord): void;
  /** Whether an element belongs to the feedback interface itself (its own clicks are not recorded). */
  own(el: Element): boolean;
  /** The revision the table is at now. */
  revision(): number | undefined;
}

/** Installs the listeners; returns a function that removes them (for tests). */
export function installCapture(o: CaptureOptions): () => void {
  const { trail } = o;
  const off: (() => void)[] = [];
  const on = (target: Window | Document, type: string, fn: (e: Event) => void, capture = true) => {
    target.addEventListener(type, fn, capture);
    off.push(() => target.removeEventListener(type, fn, capture));
  };

  on(document, 'click', e => {
    const el = e.target as Element | null;
    if (!el || o.own(el)) return;
    // Clicks on the 3D table are recorded by the table itself with what they picked.
    if (el.tagName === 'CANVAS') return;
    const me = e as MouseEvent;
    trail.push('click', { el: elementName(el), x: Math.round(me.clientX), y: Math.round(me.clientY), button: me.button });
  });
  on(document, 'keydown', e => {
    const k = e as KeyboardEvent;
    const a = document.activeElement as HTMLElement | null;
    const typing = !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
    if (typing && !(k.key === 'Escape' || k.key === 'Enter')) return;
    if (!ACTING_KEYS.has(k.key) || k.repeat) return;
    trail.push('key', { key: k.key === ' ' ? 'Space' : k.key, mods: [k.shiftKey && 'shift', k.ctrlKey && 'ctrl', k.altKey && 'alt', k.metaKey && 'meta'].filter(Boolean), in: typing ? elementName(a) : 'page' });
  });
  on(window, 'error', e => {
    const ev = e as ErrorEvent;
    const message = ev.message || String(ev.error ?? 'error');
    const where = ev.filename ? `${ev.filename.split('/').slice(-2).join('/')}:${ev.lineno}:${ev.colno}` : undefined;
    const stack = typeof ev.error?.stack === 'string' ? (ev.error.stack as string).split('\n').slice(0, 6).join('\n') : undefined;
    trail.push('error', { message, ...(where ? { where } : {}) });
    o.onError({ at: new Date().toISOString(), ms: Math.round(performance.now()), message: message.slice(0, 400), ...(where ? { where } : {}), ...(stack ? { stack } : {}), ...(o.revision() !== undefined ? { revision: o.revision() } : {}) });
  });
  on(window, 'unhandledrejection', e => {
    const r = (e as PromiseRejectionEvent).reason;
    const message = r instanceof Error ? r.message : String(r);
    const stack = r instanceof Error && r.stack ? r.stack.split('\n').slice(0, 6).join('\n') : undefined;
    trail.push('error', { message, rejected: true });
    o.onError({ at: new Date().toISOString(), ms: Math.round(performance.now()), message: message.slice(0, 400), where: 'unhandled rejection', ...(stack ? { stack } : {}), ...(o.revision() !== undefined ? { revision: o.revision() } : {}) });
  });
  // console.error is where the table reports what it could survive (a replay that failed, a model that did not load).
  const consoleError = console.error;
  console.error = (...args: unknown[]) => {
    try {
      const message = args.map(a => (a instanceof Error ? a.message : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' ').slice(0, 300);
      trail.push('error', { message, console: true });
    } catch { /* never let the recorder break logging */ }
    consoleError.apply(console, args);
  };
  off.push(() => { console.error = consoleError; });
  on(document, 'visibilitychange', () => trail.push('visibility', { state: document.visibilityState }), false);
  on(window, 'online', () => trail.push('net', { browser: 'online' }), false);
  on(window, 'offline', () => trail.push('net', { browser: 'offline' }), false);
  let resizeT: ReturnType<typeof setTimeout> | undefined;
  on(window, 'resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => trail.push('resize', { w: innerWidth, h: innerHeight }), 400); }, false);

  // Frame rate: one note every 15 seconds while the tab is visible, kept only when it sags (or the first one).
  let frames = 0, since = performance.now(), first = true;
  let raf = 0;
  const tick = () => {
    frames++;
    const now = performance.now();
    if (now - since >= 15_000) {
      const fps = Math.round(frames * 1000 / (now - since));
      if (document.visibilityState === 'visible' && (first || fps < 40)) trail.push('perf', { fps });
      first = false; frames = 0; since = now;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  off.push(() => cancelAnimationFrame(raf));
  trail.push('load', {
    w: innerWidth, h: innerHeight, dpr: devicePixelRatio, reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    cores: navigator.hardwareConcurrency, path: location.pathname.split('/').pop() || '/',
  });
  return () => { for (const f of off.reverse()) f(); };
}
