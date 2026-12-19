// The replay player: given the entries to play, it shows the state before each one, plays the commit (the same animation the live table
// ran, from src/play/animate.ts), holds on the result, and moves on or stops. It touches nothing but what `deps` let it, so the page,
// the tests and a guest (whose views arrive over the link) all drive the same code.
import { stepPlan, type StepPlan } from './animate';
import type { PlayView } from './rules';

/** One entry to play: the revision, the revision whose state it starts from, and its log line. */
export interface ReplayStep { revision: number; from: number; text: string }
export interface ReplayState {
  steps: ReplayStep[];
  index: number;
  /** True while a step is on screen or on its way; false once paused after a step. */
  playing: boolean;
  /** Whether it moves on to the next step by itself. */
  auto: boolean;
}
export interface ReplayDeps {
  /** The views at both ends of a step (the host computes them; a guest asks), or null when they are not to be had. */
  fetch(from: number, to: number): Promise<{ before: PlayView; after: PlayView } | null>;
  /** Paints a view on the table. `plan.snap`: jump, no tween. */
  show(view: PlayView, plan: StepPlan): void;
  /** Resolves once the board has finished drawing and moving. */
  settled(): Promise<void>;
  sleep(ms: number): Promise<void>;
  /** The replay began, moved to another step, paused or ended (null). */
  changed(state: ReplayState | null): void;
  /** The replay is over: show the live table again. */
  finish(): void;
}
export const REPLAY_TIMING = { /** A beat on the state before the commit plays. */ lead: 800, /** A beat on the result before the next step or the end. */ hold: 1600 };

export function createReplay(deps: ReplayDeps, timing = REPLAY_TIMING) {
  let run = 0;
  let state: ReplayState | null = null;
  /** The revision the board is showing, so a step that starts where the last one ended does not jump back first. */
  let shown: number | null = null;
  const emit = () => deps.changed(state ? { ...state, steps: state.steps } : null);

  async function playStep(token: number, step: ReplayStep) {
    const pair = await deps.fetch(step.from, step.revision);
    if (token !== run || !pair) return;
    const { before, after } = pair;
    if (shown !== before.revision) {
      deps.show(before, { snap: true, pop: null, hints: [] });
      await deps.settled();
      if (token !== run) return;
      await deps.sleep(timing.lead);
    } else await deps.sleep(timing.lead / 2);
    if (token !== run) return;
    deps.show(after, stepPlan(before, after, after.log.at(-1)?.batchFrom !== undefined));
    shown = after.revision;
    await deps.settled();
    if (token !== run) return;
    await deps.sleep(timing.hold);
  }

  async function loop(token: number) {
    while (token === run && state) {
      state.playing = true;
      emit();
      await playStep(token, state.steps[state.index]);
      if (token !== run || !state) return;
      if (state.auto && state.index < state.steps.length - 1) { state.index++; continue; }
      if (state.auto) { stop(); return; }
      state.playing = false;
      emit();
      return;
    }
  }

  function stop() {
    run++;
    const was = state;
    state = null;
    shown = null;
    if (was) { deps.changed(null); deps.finish(); }
  }

  return {
    /** Plays the entries in order, then ends. A single entry is a replay of that entry. */
    start(steps: ReplayStep[], auto = true) {
      if (!steps.length) return;
      run++;
      shown = null;
      state = { steps, index: 0, playing: true, auto };
      void loop(run);
    },
    /** Jumps to a step of the running replay and plays it, then waits there. */
    goto(index: number) {
      if (!state) return;
      const to = Math.max(0, Math.min(state.steps.length - 1, index));
      run++;
      state.index = to;
      state.auto = false;
      void loop(run);
    },
    pause() { if (state) state.auto = false; },
    /** Plays on from the paused step. */
    resume() {
      if (!state) return;
      state.auto = true;
      if (state.playing) { emit(); return; }
      if (state.index >= state.steps.length - 1) { run++; void (async () => { const token = run; state!.playing = true; emit(); await playStep(token, state!.steps[state!.index]); if (token === run) stop(); })(); return; }
      run++;
      state.index++;
      void loop(run);
    },
    stop,
    active: () => state !== null,
    state: () => state,
  };
}
export type Replay = ReturnType<typeof createReplay>;
