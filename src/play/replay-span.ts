// Replay arithmetic, with no DOM and no engine: which state a revision's replay starts from, which entries a reset would undo,
// and which entries make up a round. Pure functions of the log, so the page, the host and the tests agree.

/** The parts of a state that say where it came from. */
export interface SpanState { parentRevision?: number; batchFrom?: number; branchStart?: number }

/**
 * The revision a replay of revision `i` starts from: the state before the commit it played. Normally the revision it was applied
 * to; a GM ruling (a batch) starts at its checkpoint, so the replay plays all its changes at once. A restore starts from the table
 * it threw away (the revision just before), not from the one it went back to. Revision 0 has nothing before it.
 */
export function replayFrom(state: SpanState, i: number): number | null {
  if (i <= 0) return null;
  if (state.branchStart === i) return i - 1;
  const from = state.batchFrom ?? state.parentRevision ?? i - 1;
  return Number.isSafeInteger(from) && from >= 0 && from < i ? from : i - 1;
}

export interface LogLike { revision: number; active: boolean; grouped?: boolean; text?: string; round?: number; from?: number | null; pending?: boolean }

/** What resetting to `to` would undo: the live entries after it (a committed ruling counts once). */
export function undoneBy<T extends LogLike>(log: readonly T[], to: number): T[] {
  return log.filter(e => e.active && !e.grouped && !e.pending && e.revision > to);
}

/** An entry in a line: its first two lines (a ruling's heading and its first change), trimmed. */
export function headline(text: string, max = 90): string {
  const line = text.split('\n').map(l => l.replace(/^·\s*/, '').trim()).filter(Boolean).slice(0, 2).join(' ');
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** The live entries of round `round`, oldest first: the steps of "replay the round". Only entries that can be replayed. */
export function roundSteps<T extends LogLike>(log: readonly T[], round: number): T[] {
  return log.filter(e => e.active && !e.grouped && !e.pending && e.round === round && typeof e.from === 'number');
}
