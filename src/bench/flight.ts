// Flights: a manifest strings bench states into an ordered run, each with a short question. The player votes
// after each state (good / meh / bad), may add a tag and a note, and may bookmark a moment at any time. The
// results file is one JSON per run: kept in localStorage while the run goes on, downloaded at the end.
// This module has no DOM; the page (flight-ui.ts) drives it. tools/flight-summary.ts merges result files.
import { benchState } from './states';
import { ENGINE_VERSION } from '../version';
import firstFlight from '../../flights/first-flight.json' with { type: 'json' };
import secondFlight from '../../flights/second-flight.json' with { type: 'json' };
import campFlight from '../../flights/camp-flight.json' with { type: 'json' };
import campFlight2 from '../../flights/camp-flight-2.json' with { type: 'json' };
import thirdFlight from '../../flights/third-flight.json' with { type: 'json' };
import fourthFlight from '../../flights/fourth-flight.json' with { type: 'json' };
import gh2eFlight from '../../flights/gh2e-flight.json' with { type: 'json' };
import round8Flight from '../../flights/round8-flight.json' with { type: 'json' };

/** The manifest format. */
export const FLIGHT_SCHEMA = 1;
/** The results format: 2 adds resets and annotations to each entry. Version 1 files still read (they gain empty lists). */
export const RESULTS_SCHEMA = 2;
export const VOTES = ['good', 'meh', 'bad'] as const;
export const TAGS = ['confusing', 'slow', 'ugly', 'great'] as const;
export type Vote = typeof VOTES[number];
export type Tag = typeof TAGS[number];

export interface FlightEntry {
  /** A bench state id (bundled, or one saved on the player's machine). */
  state: string;
  /** The one thing to judge in this state. */
  question: string;
}
export interface Flight { schema: typeof FLIGHT_SCHEMA; id: string; title: string; intro?: string; entries: FlightEntry[] }

export interface Bookmark { /** Seconds after the state opened. */ at: number; note?: string }
/** A point on the page as a fraction of the viewport (0..1 each way), so a mark means the same thing at any window size. */
export interface Point { x: number; y: number }
export type Stroke =
  | { kind: 'pen'; points: Point[] }
  | { kind: 'arrow'; from: Point; to: Point }
  | { kind: 'text'; at: Point; text: string };
/** A redline drawn over the page: the vector strokes, and a small picture of what was on screen with them burned in. */
export interface Annotation {
  /** Seconds after the state opened. */ at: number;
  note?: string;
  viewport: { w: number; h: number };
  strokes: Stroke[];
  image?: {
    type: 'image/webp' | 'image/jpeg' | 'image/png'; w: number; h: number; /** Base64, without the data: prefix. */ data: string;
    /** `page`: the 3D canvas and the page's panels; `canvas`: only the 3D canvas (the panels could not be drawn). */
    layers: 'page' | 'canvas';
  };
}
export interface EntryResult {
  state: string; question: string; engine: string;
  vote: Vote | null; tag: Tag | null; note: string;
  /** Seconds from opening the state to asking for the vote. */
  seconds: number; bookmarks: Bookmark[];
  /** Each time the player reset the moment (seconds after it opened). */
  resets: { at: number }[];
  annotations: Annotation[];
}
export interface FlightResults {
  schema: typeof RESULTS_SCHEMA; flight: string; run: string; engine: string; player: string;
  startedAt: string; finishedAt: string | null; entries: EntryResult[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validateFlight(raw: unknown): Flight {
  if (!isObject(raw) || raw.schema !== FLIGHT_SCHEMA) throw Error('Not a flight (schema 1).');
  if (typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(raw.id)) throw Error('A flight needs an id (lowercase, digits, dashes).');
  if (typeof raw.title !== 'string' || !raw.title.trim()) throw Error('A flight needs a title.');
  if (!Array.isArray(raw.entries) || !raw.entries.length || raw.entries.length > 40) throw Error('A flight needs between 1 and 40 entries.');
  for (const e of raw.entries) {
    if (!isObject(e) || typeof e.state !== 'string' || typeof e.question !== 'string' || !e.question.trim()) throw Error('Each entry needs a state and a question.');
  }
  return raw as unknown as Flight;
}

const unit = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= -0.01 && n <= 1.01;
const isPoint = (p: unknown): p is Point => isObject(p) && unit(p.x) && unit(p.y);

function validateAnnotation(a: unknown): Annotation {
  if (!isObject(a) || typeof a.at !== 'number') throw Error('An annotation has a time.');
  const vp = a.viewport;
  if (!isObject(vp) || !(typeof vp.w === 'number' && vp.w > 0 && typeof vp.h === 'number' && vp.h > 0)) throw Error('An annotation records the viewport size.');
  if (!Array.isArray(a.strokes)) throw Error('An annotation lists its strokes.');
  for (const k of a.strokes as unknown[]) {
    const ok = isObject(k) && (k.kind === 'pen' ? Array.isArray(k.points) && k.points.every(isPoint)
      : k.kind === 'arrow' ? isPoint(k.from) && isPoint(k.to)
      : k.kind === 'text' ? isPoint(k.at) && typeof k.text === 'string' : false);
    if (!ok) throw Error('A stroke is a pen path, an arrow or a text label in viewport fractions.');
  }
  if (a.image !== undefined && !(isObject(a.image) && typeof a.image.data === 'string' && /^image\/(webp|jpeg|png)$/.test(String(a.image.type))
    && typeof a.image.w === 'number' && typeof a.image.h === 'number' && (a.image.layers === 'page' || a.image.layers === 'canvas'))) throw Error('An annotation picture is { type, w, h, data, layers }.');
  return a as unknown as Annotation;
}

/** Checks a results file (version 1 or 2); throws with the first problem. A version 1 file comes back as version 2 with empty resets and annotations. */
export function validateResults(raw: unknown): FlightResults {
  if (!isObject(raw) || (raw.schema !== 1 && raw.schema !== RESULTS_SCHEMA)) throw Error('Not a flight result (schema 1 or 2).');
  for (const k of ['flight', 'run', 'engine', 'startedAt'] as const) if (typeof raw[k] !== 'string' || !raw[k]) throw Error(`A result needs a ${k}.`);
  if (typeof raw.player !== 'string') throw Error('A result needs a player (it may be empty).');
  if (raw.finishedAt !== null && typeof raw.finishedAt !== 'string') throw Error('finishedAt is a time or null.');
  if (!Array.isArray(raw.entries)) throw Error('A result lists its entries.');
  const entries = (raw.entries as unknown[]).map(e => {
    if (!isObject(e) || typeof e.state !== 'string' || typeof e.engine !== 'string' || typeof e.question !== 'string') throw Error('An entry names its state, engine and question.');
    if (e.vote !== null && !VOTES.includes(e.vote as Vote)) throw Error(`Unknown vote ${String(e.vote)}.`);
    if (e.tag !== null && !TAGS.includes(e.tag as Tag)) throw Error(`Unknown tag ${String(e.tag)}.`);
    if (typeof e.note !== 'string' || typeof e.seconds !== 'number' || !Number.isFinite(e.seconds) || e.seconds < 0) throw Error('An entry has a note and the seconds spent.');
    if (!Array.isArray(e.bookmarks) || (e.bookmarks as unknown[]).some(b => !isObject(b) || typeof b.at !== 'number')) throw Error('Bookmarks are { at, note? }.');
    const resets = raw.schema === 1 ? [] : e.resets;
    if (!Array.isArray(resets) || resets.some(r => !isObject(r) || typeof r.at !== 'number')) throw Error('Resets are { at }.');
    const annotations = raw.schema === 1 ? [] : e.annotations;
    if (!Array.isArray(annotations)) throw Error('An entry lists its annotations.');
    return { ...e, resets, annotations: annotations.map(validateAnnotation) };
  });
  return { ...raw, schema: RESULTS_SCHEMA, entries } as unknown as FlightResults;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
const RUN_PREFIX = 'libregloom-flight-run:';
const FLIGHT_PREFIX = 'libregloom-flight:';

/** Records one run. The clock and store are injected so the whole thing runs headless. */
export class FlightRecorder {
  readonly results: FlightResults;
  private opened = 0;
  private frozen: number | null = null;
  constructor(readonly flight: Flight, private readonly opts: { clock?: () => number; store?: Store; player?: string; run?: string; resume?: FlightResults } = {}) {
    const clock = opts.clock ?? Date.now;
    this.results = opts.resume ?? {
      schema: RESULTS_SCHEMA, flight: flight.id, run: opts.run ?? crypto.randomUUID(), engine: ENGINE_VERSION, player: opts.player ?? '',
      startedAt: new Date(clock()).toISOString(), finishedAt: null,
      entries: flight.entries.map(e => ({ state: e.state, question: e.question, engine: ENGINE_VERSION, vote: null, tag: null, note: '', seconds: 0, bookmarks: [], resets: [], annotations: [] })),
    };
    this.save();
  }
  private now() { return (this.opts.clock ?? Date.now)(); }
  private save() {
    // A run with several pictures can outgrow the browser's storage; the run goes on in memory and the download at the end still has everything.
    try { this.opts.store?.setItem(RUN_PREFIX + this.results.run, JSON.stringify(this.results)); } catch { /* quota */ }
  }

  /** The first entry still without a vote (the end when all have one). */
  get index() { const i = this.results.entries.findIndex(e => e.vote === null); return i < 0 ? this.results.entries.length : i; }
  get done() { return this.index >= this.results.entries.length; }
  /** The entry being judged, or undefined at the end. */
  get entry() { return this.results.entries[this.index]; }

  /** The player opens the current state: the clock starts. */
  begin() { this.opened = this.now(); this.frozen = null; this.entry.engine = ENGINE_VERSION; this.save(); }
  /** Seconds since the state opened (frozen once the vote prompt is up). */
  elapsed() { return this.frozen ?? Math.max(0, (this.now() - this.opened) / 1000); }
  bookmark(note?: string) {
    this.entry.bookmarks.push({ at: Math.round(this.elapsed() * 10) / 10, ...(note?.trim() ? { note: note.trim() } : {}) });
    this.save();
  }
  /** The player reset the moment (it reloaded from scratch). */
  reset() { this.entry.resets.push({ at: Math.round(this.elapsed() * 10) / 10 }); this.save(); }
  /** Keeps a redline drawn over the page. */
  annotate(annotation: Omit<Annotation, 'at'>) {
    const a = validateAnnotation({ ...annotation, at: Math.round(this.elapsed() * 10) / 10 });
    this.entry.annotations.push(a);
    this.save();
    return a;
  }
  /** The player went back to the live state before voting: the clock runs on from where it stopped. */
  resume() {
    if (this.frozen === null) return;
    this.opened = this.now() - this.frozen * 1000;
    this.frozen = null;
  }
  /** The player is done looking: time stops and the vote is asked for. */
  stop() { this.frozen = this.elapsed(); this.entry.seconds = Math.round(this.frozen * 10) / 10; this.save(); }
  vote(vote: Vote, tag: Tag | null = null, note = '') {
    if (!VOTES.includes(vote) || (tag !== null && !TAGS.includes(tag))) throw Error('Unknown vote or tag.');
    if (this.frozen === null) this.stop();
    Object.assign(this.entry, { vote, tag, note: note.trim() });
    // The entry now has its vote, so `index` already points at the next one.
    if (this.done) this.results.finishedAt = new Date(this.now()).toISOString();
    this.save();
    this.frozen = null;
  }
  discard() { this.opts.store?.removeItem(RUN_PREFIX + this.results.run); }
  /** The file the player sends back. */
  file() { return JSON.stringify(this.results, null, 2); }
  fileName() { return `flight-${this.flight.id}-${this.results.run.slice(0, 8)}.json`; }
}

/** An unfinished run of this flight kept in the store, if any. */
export function unfinishedRun(flightId: string, store: Store): FlightResults | null {
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(RUN_PREFIX)) continue;
    try {
      const r = validateResults(JSON.parse(store.getItem(key)!));
      if (r.flight === flightId && r.finishedAt === null) return r;
    } catch { /* a damaged run is ignored */ }
  }
  return null;
}

export const bundledFlights: Flight[] = [validateFlight(firstFlight), validateFlight(secondFlight), validateFlight(thirdFlight), validateFlight(fourthFlight), validateFlight(gh2eFlight), validateFlight(campFlight), validateFlight(campFlight2), validateFlight(round8Flight)];
export const flightHref = (id: string) => `./bench.html#flight=${encodeURIComponent(id)}`;

export function savedFlights(store: Store = localStorage): Flight[] {
  const out: Flight[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(FLIGHT_PREFIX)) continue;
    try { out.push(validateFlight(JSON.parse(store.getItem(key)!))); } catch { /* ignored */ }
  }
  return out;
}

/** Reads a flight file and keeps it in this browser. */
export function flightFromFile(text: string, store: Store = localStorage): Flight {
  const flight = validateFlight(JSON.parse(text));
  store.setItem(FLIGHT_PREFIX + flight.id, JSON.stringify(flight));
  return flight;
}

export const findFlight = (id: string) => [...bundledFlights, ...savedFlights()].find(f => f.id === id);

/** Entries whose state is neither bundled nor saved on this machine (a friend's flight over a state you do not have). */
export function missingStates(flight: Flight, known: (id: string) => boolean) {
  return flight.entries.filter(e => !known(e.state)).map(e => e.state);
}
