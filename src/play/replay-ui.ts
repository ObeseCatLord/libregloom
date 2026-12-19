// The replay's own interface: the banner that says whose past is on screen (with step and stop), the confirm that names what a reset
// undoes, and the guard that keeps the live table out of reach while a replay plays. Plain DOM, no table logic.
import { button, h } from './dom';
import './replay.css';
import { headline } from './replay-span';
import type { ReplayState } from './replay';

export interface BarHandlers { stop(): void; pause(): void; resume(): void; prev(): void; next(): void }

/** Where a click still works while a replay plays: the banner, the replay buttons, dialogs, chat, and the tabs that open drawers. */
const ALLOWED = '#replay-bar, [data-replay], dialog, .chat, [data-drawer], [data-close-drawer], #top-view, #figure-tip, .insp-close';
let guard: ((e: Event) => void) | null = null;

/** Keeps clicks and keys from reaching the live table while a replay plays (the replayer's own screen only). */
export function guardInput(on: boolean) {
  document.body.classList.toggle('replaying', on);
  if (on && !guard) {
    guard = e => {
      const t = e.target as Element | null;
      if (e.type === 'keydown') {
        const k = (e as KeyboardEvent).key;
        if (k === 'Escape' || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || t?.closest(ALLOWED)) return;
        e.stopPropagation(); e.preventDefault();
        return;
      }
      if (t?.closest(ALLOWED)) return;
      e.stopPropagation(); e.preventDefault();
    };
    for (const type of ['click', 'dblclick', 'contextmenu', 'keydown', 'submit']) document.addEventListener(type, guard, true);
  } else if (!on && guard) {
    for (const type of ['click', 'dblclick', 'contextmenu', 'keydown', 'submit']) document.removeEventListener(type, guard, true);
    guard = null;
  }
}

/** The "Replaying revision N" banner, with the step controls when it plays several entries. Null state removes it. */
export function paintBar(state: ReplayState | null, handlers: BarHandlers) {
  const old = document.querySelector('#replay-bar');
  if (!state) { old?.remove(); return; }
  const step = state.steps[state.index];
  const many = state.steps.length > 1;
  const bar = h('div', { id: 'replay-bar', className: 'hud-panel replay-bar', role: 'status', aria: { live: 'polite' } },
    h('span', { className: 'replay-mark', textContent: '↺', aria: { hidden: 'true' } }),
    h('div', { className: 'replay-words' },
      h('strong', { textContent: `Replaying revision ${step.revision}` }),
      h('span', { className: 'replay-text', textContent: headline(step.text, 110) }),
      many ? h('span', { className: 'replay-step', textContent: `Step ${state.index + 1} of ${state.steps.length}` }) : null),
    h('div', { className: 'replay-controls' },
      many ? button('◀', handlers.prev, { title: 'Previous step', disabled: state.index === 0, aria: { label: 'Previous step' } }) : null,
      many ? (state.auto ? button('Pause', handlers.pause) : button('Play', handlers.resume)) : null,
      many ? button('▶', handlers.next, { title: 'Next step', disabled: state.index >= state.steps.length - 1, aria: { label: 'Next step' } }) : null,
      button('Stop', handlers.stop, { className: 'primary', title: 'Back to the live table' })),
    h('span', { className: 'replay-note', textContent: 'Only you see this. The table is paused for you; it catches up when you stop.' }));
  if (old) old.replaceWith(bar); else (document.querySelector('.table') ?? document.body).append(bar);
}

/** The confirm before the host resets the table to an earlier revision: names what goes back and what is undone. */
export function confirmReset(o: { to: number; text: string; undone: { revision: number; text: string }[]; run(): void }) {
  document.querySelector('#reset-confirm')?.remove();
  const max = 7;
  const shown = o.undone.slice(0, max);
  const dialog = h('dialog', { id: 'reset-confirm', className: 'flow-end reset-confirm', aria: { labelledby: 'reset-title' } },
    h('h2', { id: 'reset-title', textContent: `Reset the table to revision ${o.to}?` }),
    h('p', { className: 'help', textContent: `Everyone's table goes back to: ${headline(o.text, 120)}` }),
    o.undone.length
      ? h('div', { className: 'reset-undone' },
        h('div', { className: 'section-micro-label', textContent: `${o.undone.length} ${o.undone.length === 1 ? 'entry' : 'entries'} will be undone` }),
        h('ol', {}, ...shown.map(e => h('li', {}, h('span', { className: 'log-revision', textContent: String(e.revision) }), h('span', { textContent: headline(e.text, 100) }))),
          o.undone.length > max ? h('li', { className: 'more', textContent: `and ${o.undone.length - max} more` }) : null))
      : h('p', { textContent: 'Nothing is undone.' }),
    h('p', { className: 'help', textContent: 'They stay in the log, struck through, and can still be replayed.' }),
    h('div', { className: 'row' },
      button('Cancel', () => dialog.close()),
      button(`Reset to revision ${o.to}`, () => { dialog.close(); o.run(); }, { className: 'primary' })));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector<HTMLButtonElement>('button')?.focus();
}
