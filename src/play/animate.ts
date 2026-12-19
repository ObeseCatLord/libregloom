// What a commit looks like on the board, as a function of the two states around it. The live table, a GM ruling (gm-commit) and a replay
// all animate from these, so they cannot drift apart: the scene itself only ever diffs the view it is shown against the one before.
import type { Hex } from '../hex';
import type { Draw, PlayView } from './rules';

/** The log line a restore leaves: the table jumps to the older state, nothing walks or falls. */
export const isRestoreText = (text: string | undefined) => /^Host restored revision/.test(text ?? '');
/** A view that is the result of a restore (the board snaps instead of animating). */
export const isRestoreView = (v: { log: readonly { text: string }[] }) => isRestoreText(v.log.at(-1)?.text);

type Placed = { id: string; hex: Hex; alive?: boolean };

/** The modifier draw to pop above the attacker for this view: only when the newest log entry is the attack that drew it. */
export function drawToPop(v: { lastDraw: Draw | null; log: readonly { text: string }[] }): Draw | null {
  const d = v.lastDraw;
  return d && v.log.at(-1)?.text.startsWith(d.text) ? d : null;
}

/** A stable key for the draw that pops with a view ('' when none): the page pops once per key. */
export const drawKey = (v: { revision: number; lastDraw: Draw | null; log: readonly { text: string }[] }) => {
  const d = drawToPop(v);
  return d ? `${v.revision}|${d.text}` : '';
};

/** Figures that stand somewhere else after the commit: the path each one walks, drawn straight from where it was (a GM move has no route of its own). */
export function moveHints(before: { figures: readonly Placed[] }, after: { figures: readonly Placed[] }): { figure: string; path: Hex[] }[] {
  const out: { figure: string; path: Hex[] }[] = [];
  for (const f of after.figures) {
    const was = before.figures.find(x => x.id === f.id);
    if (was && was.alive !== false && f.alive !== false && (was.hex.q !== f.hex.q || was.hex.r !== f.hex.r)) out.push({ figure: f.id, path: [was.hex, f.hex] });
  }
  return out;
}

export interface StepPlan {
  /** Jump to the new state with no tween (a restore). */
  snap: boolean;
  /** The draw popped above the attacker. */
  pop: Draw | null;
  /** Paths to walk, for rulings that moved figures by hand; ordinary commits let the scene find the route. */
  hints: { figure: string; path: Hex[] }[];
}

/** The animation of the commit that turned `before` into `after`. `ruling`: a GM batch, whose moves are hinted. */
export function stepPlan(before: PlayView, after: PlayView, ruling: boolean): StepPlan {
  return { snap: isRestoreView(after), pop: drawToPop(after), hints: ruling ? moveHints(before, after) : [] };
}
