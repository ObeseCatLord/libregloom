// The flight page: bench.html#flight=<id>. The state runs in a frame (the real play page) with a dock under it
// that holds the question, the bookmark button and the vote prompt.
import { findBenchState } from './runtime';
import { download } from './moment';
import { startRedline, type Redline } from './redline';
import { FlightRecorder, TAGS, VOTES, findFlight, missingStates, unfinishedRun, type Flight, type Tag, type Vote } from './flight';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const { class: className, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  if (className) node.className = String(className);
  node.append(...kids);
  return node;
};
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function runFlightPage(root: HTMLElement, id: string) {
  const flight = findFlight(id);
  document.body.classList.add('flight-page');
  if (!flight) { root.replaceChildren(el('h1', { textContent: 'No such flight' }), el('p', {}, `There is no flight named ${id}. `, el('a', { href: './bench.html', textContent: 'Back to the bench' }))); return; }
  intro(root, flight);
}

function intro(root: HTMLElement, flight: Flight) {
  const missing = missingStates(flight, s => Boolean(findBenchState(s)));
  const player = el('input', { placeholder: 'Your name or handle (optional)', ariaLabel: 'Name for the results' });
  const resume = unfinishedRun(flight.id, localStorage);
  const start = (from?: ReturnType<typeof unfinishedRun>) => run(root, new FlightRecorder(flight, { store: localStorage, player: player.value.trim(), ...(from ? { resume: from } : {}) }));
  root.replaceChildren(
    el('h1', { textContent: flight.title }),
    el('p', { class: 'bench-intro', textContent: flight.intro ?? '' }),
    el('p', { class: 'bench-intro', textContent: `${flight.entries.length} states. Your votes are saved in this browser as you go, and a results file downloads at the end for you to send back.` }),
    ...(missing.length ? [el('p', { class: 'bench-message', textContent: `This flight uses states this browser does not have: ${missing.join(', ')}. Load their files on the bench page first.` })] : []),
    el('div', { class: 'bench-actions' }, player,
      el('button', { type: 'button', class: 'bench-primary', textContent: 'Begin', disabled: missing.length > 0, onclick: () => start() }),
      ...(resume ? [el('button', { type: 'button', textContent: `Resume (${resume.entries.filter(e => e.vote).length} of ${resume.entries.length} done)`, onclick: () => start(resume) })] : []),
      el('a', { href: './bench.html', textContent: 'Back to the bench' })));
}

function run(root: HTMLElement, rec: FlightRecorder) {
  if (rec.done) { finish(root, rec); return; }
  const i = rec.index;
  const total = rec.results.entries.length;
  const entry = rec.entry;
  rec.begin();
  const frame = el('iframe', { class: 'flight-frame', src: `./play.html#bench=${encodeURIComponent(entry.state)}&flight=1`, title: entry.state });
  const timer = el('span', { class: 'flight-timer', textContent: '0:00' });
  const marks = el('span', { class: 'flight-marks' });
  const counts = () => {
    const parts = [entry.bookmarks.length ? `${entry.bookmarks.length} bookmarked` : '', entry.annotations.length ? `${entry.annotations.length} annotated` : '', entry.resets.length ? `${entry.resets.length} reset` : ''].filter(Boolean);
    marks.textContent = parts.join(' · ');
  };
  counts();
  let tick = setInterval(() => { timer.textContent = clock(rec.elapsed()); }, 500);
  let redline: Redline | null = null;
  const bookmark = el('button', { type: 'button', textContent: 'Bookmark this moment', accessKey: 'b', onclick: () => { rec.bookmark(); counts(); } });
  // Reload the state from scratch, as if it had just been opened. The clock keeps running; the reset is noted in the results.
  const reset = el('button', { type: 'button', class: 'flight-reset', textContent: 'Reset this moment', title: 'Reload this state from the start', onclick: () => {
    rec.reset(); counts();
    // Back to the state's own page, even when the frame has since gone elsewhere (a dialog's "Host your own game" opens the camp).
    const w = frame.contentWindow;
    if (!w) return;
    const start = new URL(frame.getAttribute('src') ?? '', location.href).href;
    const samePage = new URL(w.location.href).pathname === new URL(start).pathname;
    w.location.replace(start);
    if (samePage) w.location.reload();
  } });
  const annotate = el('button', { type: 'button', class: 'flight-annotate', textContent: 'Annotate', ariaPressed: 'false', onclick: () => {
    if (redline) { redline.close(); return; }
    annotate.setAttribute('aria-pressed', 'true');
    redline = startRedline({
      frame,
      saved: () => entry.annotations.length,
      onSave: a => { rec.annotate(a); counts(); },
      onClose: () => { redline = null; annotate.setAttribute('aria-pressed', 'false'); },
    });
  } });
  const done = el('button', { type: 'button', class: 'bench-primary', textContent: 'Done: how did it feel?', onclick: () => ask() });
  const dock = el('div', { class: 'flight-dock' },
    el('div', { class: 'flight-main' },
      el('div', { class: 'flight-step', textContent: `${i + 1} / ${total}` }),
      el('p', { class: 'flight-question', textContent: entry.question }),
      timer, marks, reset, annotate, bookmark, done));
  const vote = el('div', { class: 'flight-vote', role: 'dialog', ariaLabel: 'Vote', hidden: true });
  dock.append(vote);
  root.replaceChildren(frame, dock);

  function ask() {
    rec.stop();
    clearInterval(tick);
    done.hidden = true;
    let pick: Vote | null = null;
    let tag: Tag | null = null;
    const note = el('input', { type: 'text', class: 'flight-note', placeholder: 'Anything to add? (optional)', ariaLabel: 'Note' });
    const next = el('button', { type: 'button', class: 'bench-primary', textContent: i + 1 === total ? 'Finish' : 'Next state', disabled: true, onclick: () => {
      redline?.close();
      rec.vote(pick!, tag, note.value);
      run(root, rec);
    } });
    // Back to the live state: the question and the table stay as they were, and the clock goes on.
    const back = el('button', { type: 'button', class: 'flight-back', textContent: 'Back to the table', onclick: () => {
      rec.resume();
      tick = setInterval(() => { timer.textContent = clock(rec.elapsed()); }, 500);
      vote.hidden = true; done.hidden = false;
      done.focus();
    } });
    const voteButtons = VOTES.map(v => el('button', { type: 'button', class: `vote vote-${v}`, textContent: v === 'good' ? 'Good' : v === 'meh' ? 'Meh' : 'Bad', accessKey: String(VOTES.indexOf(v) + 1),
      onclick: () => { pick = v; for (const b of voteButtons) b.setAttribute('aria-pressed', String(b === voteButtons[VOTES.indexOf(v)])); next.disabled = false; } }));
    const tagButtons = TAGS.map(t => el('button', { type: 'button', class: 'tag', textContent: t,
      onclick: () => { tag = tag === t ? null : t; for (const b of tagButtons) b.setAttribute('aria-pressed', String(b.textContent === tag)); } }));
    for (const b of [...voteButtons, ...tagButtons]) b.setAttribute('aria-pressed', 'false');
    vote.replaceChildren(
      el('div', { class: 'flight-row' }, ...voteButtons, el('span', { class: 'flight-sep' }), ...tagButtons),
      el('div', { class: 'flight-row' }, note, el('span', { class: 'flight-timer', textContent: `${clock(entry.seconds)} here` }), back, next));
    vote.hidden = false;
    voteButtons[0].focus();
  }
}

function finish(root: HTMLElement, rec: FlightRecorder) {
  const text = rec.file();
  const again = el('button', { type: 'button', class: 'bench-primary', textContent: 'Download results again', onclick: () => download(rec.fileName(), text) });
  const tally = (v: Vote) => rec.results.entries.filter(e => e.vote === v).length;
  root.replaceChildren(
    el('h1', { textContent: 'That is the flight' }),
    el('p', { class: 'bench-intro', textContent: `${tally('good')} good, ${tally('meh')} meh, ${tally('bad')} bad. The results file (${rec.fileName()}) was downloaded; send it back to whoever sent you the flight.` }),
    el('ul', { class: 'flight-list' }, ...rec.results.entries.map(e => el('li', {}, el('b', { textContent: `${e.vote} `, class: `vote-${e.vote}` }), `${e.state}${e.tag ? ` · ${e.tag}` : ''}${e.note ? ` · ${e.note}` : ''}`))),
    el('div', { class: 'bench-actions' }, again, el('a', { href: './bench.html', textContent: 'Back to the bench' })));
  download(rec.fileName(), text);
  rec.discard();
}
