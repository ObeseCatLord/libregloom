// The one decision bar. Everything the table asks a person to confirm, cancel, skip or finish (a move, an attack, a tie, a long
// rest, Done on a hand-resolved line, End turn) is a button in this bar, at the bottom centre, under a line saying what is being
// decided. Nothing else on the page carries a confirm: a test walks the table and fails if one turns up elsewhere (tests/ui3.spec.ts).
import { h, type Child } from './dom';

export interface DecisionButton {
  label: string;
  run: () => void;
  primary?: boolean;
  disabled?: boolean;
  /** Accessible name when it differs from the label. */
  aria?: string;
  title?: string;
  /** A choice that also shows on the board: told when the pointer is on the button, so the board can ring the hex. */
  hover?: (on: boolean) => void;
  /** Identifies the option so the board can light the matching button when the pointer is on its hex. */
  option?: string;
  className?: string;
  /** A test hook. */
  testid?: string;
}
export interface Decision {
  /** What is being decided, in a line. */
  prompt: string;
  /** Smaller print under the prompt. */
  detail?: string;
  /** Inputs and options that go with the buttons (a reason for skipping, "consume elements"). */
  extras?: Child[];
  buttons: DecisionButton[];
  /** Reading material shown in a panel above the bar (a hand-resolved line with its card, the steps of the half in play). */
  notes?: Child[];
  /** A tie: both the buttons and the board show the options. */
  tie?: boolean;
  /** Further decisions waiting behind the first (a seat's proposal to go back; an attack staged on the board). */
  also?: Decision[];
}

const classOf = (b: DecisionButton) => `decide${b.primary ? ' primary' : ''}${b.className ? ` ${b.className}` : ''}`;

function buttonsOf(list: DecisionButton[]) {
  return list.map(b => {
    const el = h('button', { type: 'button', className: classOf(b), textContent: b.label, disabled: Boolean(b.disabled), title: b.title ?? '', onclick: b.run,
      ...(b.aria ? { aria: { label: b.aria } } : {}), ...(b.option ? { data: { option: b.option } } : {}), ...(b.testid ? { data: { testid: b.testid } } : {}) } as Partial<HTMLButtonElement>);
    if (b.hover) {
      const hover = b.hover;
      el.onpointerenter = () => hover(true); el.onpointerleave = () => hover(false);
      el.onfocus = () => hover(true); el.onblur = () => hover(false);
    }
    return el;
  });
}

function section(d: Decision, root = true): HTMLElement {
  return h('div', { className: `d-main${d.tie ? ' monster-choice' : ''}`, role: 'group', aria: { label: 'The table chooses' } },
    h('p', { className: 'd-prompt hero-prompt', textContent: d.prompt }),
    d.detail ? h('p', { className: 'd-detail help', textContent: d.detail }) : null,
    d.extras?.length ? h('div', { className: 'd-extras' }, ...d.extras) : null,
    d.buttons.length ? h('div', { className: 'd-buttons' }, ...buttonsOf(d.buttons)) : null,
    root && d.also?.length ? h('div', { className: 'd-also' }, ...d.also.map(a => section(a, false))) : null);
}

/** Draws the decision into the bar and its reading panel. An empty decision (nothing to ask) hides the bar. */
export function paintDecision(bar: HTMLElement, notes: HTMLElement, d: Decision | null) {
  const wrap = bar.parentElement;
  const has = d !== null && (d.prompt !== '' || d.buttons.length > 0);
  bar.hidden = !has;
  if (wrap) wrap.dataset.open = String(has || Boolean(d?.notes?.length));
  bar.replaceChildren(...(has && d ? [section(d)] : []));
  const read = d?.notes?.filter(Boolean) ?? [];
  notes.hidden = read.length === 0;
  notes.replaceChildren(...(read as (Node | string)[]));
}
