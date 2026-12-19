// The trail: a short rolling record of what a player did and what went wrong, kept in memory (and a little of it in
// this browser across a reload). It is the context a mark carries: actions, clicks on the interface and on the board,
// errors, revisions. No mouse movement, no typed text. It has no DOM: the page feeds it (capture.ts), tests read it.

/** One thing that happened. `ms` is milliseconds since the page loaded (monotonic), `at` the wall clock. */
export interface TrailEvent { kind: string; detail: Record<string, unknown>; ms: number; at: number; rev?: number }

/** The kinds the table records. */
export const TRAIL_KINDS = ['load', 'click', 'board', 'key', 'action', 'refused', 'view', 'error', 'net', 'visibility', 'resize', 'perf', 'mark'] as const;

export const TRAIL_MAX = 600;
/** Most events a mark carries. */
export const MARK_TRAIL = 250;
const clip = (s: unknown, n: number) => (typeof s === 'string' ? s : String(s)).slice(0, n);

/** Detail values are small and plain: strings are clipped, anything deep is cut, nothing runs longer than a few hundred characters. */
export function plain(detail: Record<string, unknown>, depth = 0): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(detail)) {
    if (v === undefined || typeof v === 'function') continue;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[k] = typeof v === 'number' && !Number.isFinite(v) ? null : v;
    else if (typeof v === 'string') out[k] = clip(v, 240);
    else if (Array.isArray(v)) out[k] = depth > 1 ? `[${v.length}]` : v.slice(0, 12).map(x => (x && typeof x === 'object' ? plain(x as Record<string, unknown>, depth + 1) : typeof x === 'string' ? clip(x, 120) : x));
    else if (typeof v === 'object') out[k] = depth > 1 ? '{…}' : plain(v as Record<string, unknown>, depth + 1);
    else out[k] = clip(v, 80);
  }
  return out;
}

export class Trail {
  private events: TrailEvent[] = [];
  /** The revision the table is at, stamped on each event. */
  revision: number | undefined;
  constructor(private readonly clock: { ms(): number; at(): number } = { ms: () => (typeof performance !== 'undefined' ? Math.round(performance.now()) : 0), at: () => Date.now() }) {}

  push(kind: string, detail: Record<string, unknown> = {}) {
    const e: TrailEvent = { kind, detail: plain(detail), ms: this.clock.ms(), at: this.clock.at(), ...(this.revision !== undefined ? { rev: this.revision } : {}) };
    this.events.push(e);
    if (this.events.length > TRAIL_MAX) this.events.splice(0, this.events.length - TRAIL_MAX);
    return e;
  }
  /** The last `n` events, oldest first (copies, so a mark does not change as the trail moves on). */
  recent(n = MARK_TRAIL): TrailEvent[] { return this.events.slice(-n).map(e => ({ ...e, detail: { ...e.detail } })); }
  get length() { return this.events.length; }
  /** Puts back events kept across a reload (they come before anything recorded since). */
  restore(before: TrailEvent[]) {
    const ok = before.filter(e => e && typeof e.kind === 'string' && typeof e.ms === 'number' && typeof e.at === 'number');
    this.events = [...ok.slice(-TRAIL_MAX), ...this.events].slice(-TRAIL_MAX);
  }
}

/** The short form of a game action for the trail: its type and the ids it names, never the whole payload. */
export function actionSummary(action: unknown): Record<string, unknown> {
  if (!action || typeof action !== 'object') return { type: 'unknown' };
  const a = action as Record<string, unknown>;
  const out: Record<string, unknown> = { type: a.type };
  for (const k of ['figure', 'attacker', 'target', 'hero', 'card', 'half', 'prop', 'seat', 'id', 'value', 'mode', 'classId', 'element', 'reason', 'scope']) {
    if (a[k] !== undefined && typeof a[k] !== 'object') out[k] = a[k];
  }
  const hex = a.hex as { q?: number; r?: number } | undefined;
  if (hex && typeof hex.q === 'number') out.hex = `${hex.q},${hex.r}`;
  const step = a.step as { kind?: string } | undefined;
  if (step?.kind) out.step = step.kind;
  const edit = a.edit as { kind?: string } | undefined;
  if (edit?.kind) out.edit = edit.kind;
  if (Array.isArray(a.actions)) out.count = a.actions.length;
  return out;
}

/** A short stable name for an element: its test id, id, label or its own words, with the path up to something named. */
export function elementName(el: Element | null): string {
  if (!el) return 'none';
  const parts: string[] = [];
  for (let node: Element | null = el, i = 0; node && i < 4; node = node.parentElement, i++) {
    const h = node as HTMLElement;
    const tag = node.tagName.toLowerCase();
    if (tag === 'body' || tag === 'html') break;
    const id = h.id ? `#${h.id}` : '';
    const test = h.dataset?.testid ? `[${h.dataset.testid}]` : '';
    const own = i === 0 && /^(button|a|summary|label|option)$/.test(tag) || h.getAttribute?.('role') === 'button' ? (h.getAttribute('aria-label') || h.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 32) : '';
    const cls = !id && !test && typeof h.className === 'string' ? h.className.split(/\s+/).filter(c => c && !/^(hud-panel|on|open|active|is-)/.test(c)).slice(0, 2).map(c => `.${c}`).join('') : '';
    parts.push(`${tag}${id}${test}${cls}${own ? `"${own}"` : ''}`);
    if (id || test) break;
  }
  return parts.reverse().join(' > ');
}
